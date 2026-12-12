"""Prepare and cut over a fresh, BGP-free Mesh under a controller lease.

This is the lab transaction, not a legacy migration or a production entry
point. The host adapters must journal ownership and verify each operation.
"""
from collections.abc import Mapping
from ipaddress import IPv4Address
import re

from mesh_wg_apply import MeshWireGuardApplyError
from mesh_wg_profile import validate as validate_link
from mesh_wg_route_stage import route_specs

_NODE = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}")
_LINK = re.compile(r"rmesh-wg-[a-f0-9]{8}")


def apply_static_generation(generation, *, inventory, validate, create, start,
                            read, delete, verify_links, stage, activate,
                            verify_forwarding, deactivate, unstage,
                            progress=lambda phase: None,confirm=lambda:None,
                            enroll_boot=None,disarm_boot=None):
    """Apply a fresh generation only; no legacy/base profile writes.

    Link callbacks use guarded create/read/compare-delete. Before attempting
    them, stage and activate callbacks must hold and persist a per-node lease.
    Their inverse callbacks must handle a lost reply and only revert proven
    owned state. Stage reserves the local address as well as the route table;
    activate installs its policy selector. A failed inverse stops that node's
    subsequent destructive cleanup so a verified fail-closed table is retained.
    """
    if ((enroll_boot is None)!=(disarm_boot is None)
            or (enroll_boot is not None and not all(callable(fn) for fn in (enroll_boot,disarm_boot)))):
        raise ValueError("Boot enrollment requires an exact inverse")
    if not isinstance(generation, Mapping) or not 2 <= len(generation) <= 128:
        raise ValueError("Invalid static Mesh generation")
    if any(not isinstance(node,str) or not _NODE.fullmatch(node) for node in generation):
        raise ValueError("Invalid static Mesh node")
    nodes = sorted(generation)
    peers = []
    addresses = set()
    pools = set()
    destinations = {}
    for node in nodes:
        row = generation[node]
        if not isinstance(row,dict) or set(row)!={"links","routes"}:
            raise ValueError("Only WireGuard links and static routes are allowed")
        links, manifest = row["links"], row["routes"]
        route_specs(manifest,54000)
        if not isinstance(links,dict) or not links:
            raise ValueError("Missing Mesh link inventory")
        devices = {}
        for ident, config in sorted(links.items()):
            if not isinstance(ident,str) or not _LINK.fullmatch(ident):
                raise ValueError("Only owned WireGuard profiles are allowed")
            validate_link(config,ident)
            device = config["interface"]
            if device in devices or config["mesh_pool"]!=manifest["pool"]:
                raise ValueError("Invalid Mesh device or pool allocation")
            devices[device] = config["inner_peer"].split("/",1)[0]
            peers.append((node,ident,config))
        if any(devices.get(r["device"])!=r["via"] for r in manifest["routes"]):
            raise ValueError("A Mesh route has no matching owned next hop")
        source = str(IPv4Address(manifest["source"]))
        if source in addresses:
            raise ValueError("Duplicate Mesh source")
        addresses.add(source)
        pools.add(manifest["pool"])
        destinations[node] = (source,{r["prefix"].split("/",1)[0] for r in manifest["routes"]})
    if len(pools)!=1 or any(targets!=addresses-{source}
                            for source,targets in destinations.values()):
        raise ValueError("A fresh Mesh must route every peer in one pool")

    phase = "preflight"
    attempted_links, attempted_stage, attempted_selector, attempted_boot = [], [], [], []
    try:
        progress(phase)
        for node in nodes:
            if inventory(node)!=[]:
                raise RuntimeError("The host already has Mesh state or its inventory is unknown")
        for peer in peers:
            validate(*peer)
        phase = "stage_links"
        progress(phase)
        for peer in peers:
            attempted_links.append(peer)
            create(*peer)
        for node,ident,_ in peers:
            start(node,ident)
        phase = "verify_links"
        progress(phase)
        if verify_links(generation) is not True:
            raise RuntimeError("Link forwarding was not verified")
        phase = "stage_static_routes"
        progress(phase)
        for node in nodes:
            manifest = generation[node]["routes"]
            attempted_stage.append((node,manifest))
            stage(node,manifest)
        phase = "activate_static_routes"
        progress(phase)
        for node,manifest in attempted_stage:
            attempted_selector.append((node,manifest))
            activate(node,manifest)
        phase = "verify_forwarding"
        progress(phase)
        if verify_forwarding(generation) is not True:
            raise RuntimeError("Static forwarding was not verified")
        if enroll_boot is not None:
            phase = "enroll_boot"
            for node in nodes:
                progress(phase+":"+node)
                attempted_boot.append(node)
                if enroll_boot(node) is not True:
                    raise RuntimeError("The node did not verify Mesh boot enrollment")
        phase = "confirm_generation"
        confirm()
        return {"ok":True,"nodes":len(nodes),"link_endpoints":len(peers)}
    except Exception:
        incomplete = []
        for node in reversed(attempted_boot):
            try:
                if disarm_boot(node) is not True:
                    raise RuntimeError("Mesh boot disarm was not verified")
            except Exception:
                incomplete.append((node,"boot"))
        if incomplete:
            # One node may still try to boot this generation. Keep all peers',
            # route leases and persistent profiles intact for explicit recovery.
            raise MeshWireGuardApplyError(phase,incomplete) from None
        blocked = set()
        for rollback,attempts,resource in (
            (deactivate,attempted_selector,"selector"), (unstage,attempted_stage,"routes")
        ):
            for node,manifest in reversed(attempts):
                if node in blocked:
                    continue
                try:
                    rollback(node,manifest)
                except Exception:
                    blocked.add(node)
                    incomplete.append((node,resource))
        # If any selector/table could not be reverted, pending traffic on that
        # node may require peers on other nodes. Keep the generation intact.
        for node,ident,config in reversed(attempted_links if not blocked else []):
            try:
                current = read(node,ident)
                if current is None:
                    continue
                if current!=config:
                    incomplete.append((node,ident))
                    continue
                delete(node,ident,config)
            except Exception:
                incomplete.append((node,ident))
        raise MeshWireGuardApplyError(phase,incomplete) from None
