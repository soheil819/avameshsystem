"""Build desired IPsec/BGP Mesh profiles from an explicit routed-mesh plan.

This module is a pure planning boundary: it creates profile dictionaries but
does not make SSH calls or alter services. The caller can stage, verify, and
roll back those profiles independently from topology discovery.
"""
from __future__ import annotations

import hashlib
import ipaddress
from collections.abc import Mapping

from mesh_bgp import render_bird_config
from mesh_ipsec import generate_mesh_psk, render_mesh_ipsec_profile
from mesh_underlay import IPSEC_TUNNEL_TRANSPORTS


def _node_asn(node_id: str) -> int:
    """Return a stable private 32-bit ASN for a node ID."""
    value = int.from_bytes(hashlib.sha256(node_id.encode("utf-8")).digest()[:4], "big")
    return 4_200_000_000 + (value % 94_967_295)


def _link_profile_id(link_id: str) -> str:
    readable = "".join(char for char in link_id.lower() if char.isalnum() or char in "-_")[:20]
    suffix = hashlib.sha256(link_id.encode("utf-8")).hexdigest()[:8]
    return f"rmesh-ipsec-{readable}-{suffix}"


def desired_mesh_profiles(plan: Mapping[str, object], existing: Mapping[str, Mapping[str, object]] | None = None) -> dict[str, dict[str, dict]]:
    """Compile IPsec XFRM and BIRD profiles for every node in a ready plan.

    Existing link PSKs are reused only when both endpoint profiles agree;
    otherwise a new cryptographic PSK is generated. Down links remain
    provisioned but are marked inactive so an unavailable underlay cannot
    prevent deployment of the connected portion of the mesh.
    """
    if not isinstance(plan, Mapping) or not isinstance(plan.get("nodes"), list) or not isinstance(plan.get("links"), list):
        raise ValueError("a routed-mesh plan with nodes and links is required")
    nodes = {row["id"]: row for row in plan["nodes"]}
    if not 2 <= len(nodes) <= 128 or len(nodes) != len(plan["nodes"]):
        raise ValueError("the mesh plan must contain 2..128 uniquely identified nodes")
    pool = str(ipaddress.IPv4Network(str(plan.get("address_pools", {}).get("mesh_pool")), strict=True))
    asns = {node_id: _node_asn(node_id) for node_id in nodes}
    if len(set(asns.values())) != len(asns):
        raise ValueError("deterministic private BGP ASN collision; rename one of the nodes")
    previous = existing or {}
    desired: dict[str, dict[str, dict]] = {node_id: {} for node_id in nodes}
    peers: dict[str, list[dict[str, object]]] = {node_id: [] for node_id in nodes}
    allocated_psks: set[str] = set()

    for link in plan["links"]:
        if not isinstance(link, Mapping):
            raise ValueError("invalid link in routed-mesh plan")
        a, b, ident = link.get("a"), link.get("b"), link.get("id")
        if a not in nodes or b not in nodes or not isinstance(ident, str):
            raise ValueError("mesh link references an unknown node")
        if_id = link.get("if_id")
        if type(if_id) is not int or not 1 <= if_id <= 0xffffffff:
            raise ValueError(f"mesh link {ident} has no valid XFRM interface ID")
        underlay = link.get("underlay")
        if not isinstance(underlay, Mapping) or not isinstance(underlay.get(a), Mapping) or not isinstance(underlay.get(b), Mapping):
            raise ValueError(f"mesh link {ident} has no tunnel underlay endpoints")
        profile_id = _link_profile_id(ident)
        old_a = previous.get(a, {}).get(profile_id, {})
        old_b = previous.get(b, {}).get(profile_id, {})
        old_psk_a = old_a.get("psk") if isinstance(old_a, Mapping) else None
        old_psk_b = old_b.get("psk") if isinstance(old_b, Mapping) else None
        if old_psk_a and old_psk_a == old_psk_b and old_psk_a not in allocated_psks:
            psk = old_psk_a
        else:
            psk = generate_mesh_psk(allocated_psks)
        allocated_psks.add(psk)
        pair = ipaddress.IPv4Network((int(ipaddress.IPv4Address(link["locals"][a])) & ~1, 31))
        if ipaddress.IPv4Address(link["locals"][a]) not in pair or ipaddress.IPv4Address(link["locals"][b]) not in pair:
            raise ValueError(f"mesh link {ident} inner addresses do not form a /31")
        active = bool(link.get("up"))
        for local_id, remote_id in ((a, b), (b, a)):
            local_underlay = underlay[local_id]
            # IKE packets from strongSwan bypass XFRM by design. Starting a
            # Mesh IKE_SA at the inner selectors of an IKEv2 underlay would
            # therefore send its control traffic outside that tunnel and leave
            # the Mesh link stuck in CONNECTING. Use the configured outer
            # endpoints for this independent Mesh IKE_SA; the Mesh CHILD_SA
            # still carries routed traffic over its dedicated XFRM interface.
            if local_underlay.get("transport") in IPSEC_TUNNEL_TRANSPORTS:
                mesh_local_underlay = local_underlay.get("ike_source")
                mesh_remote_underlay = local_underlay.get("ike_endpoint")
                if not mesh_local_underlay or not mesh_remote_underlay:
                    raise ValueError(f"IPsec underlay link {ident} has no safe outer endpoints for Mesh IKE")
            else:
                mesh_local_underlay = local_underlay["source"]
                mesh_remote_underlay = local_underlay["endpoint"]
            rendered = render_mesh_ipsec_profile(
                local_node=local_id,
                remote_node=remote_id,
                local_underlay=str(mesh_local_underlay),
                remote_underlay=str(mesh_remote_underlay),
                local_inner=str(link["locals"][local_id]) + "/31",
                remote_inner=str(link["locals"][remote_id]) + "/31",
                if_id=if_id,
                psk=psk,
                force_udp_encapsulation=local_underlay.get("transport") not in IPSEC_TUNNEL_TRANSPORTS,
                existing_psks=(),
            )
            profile = {
                "kind": "ipsec-xfrm",
                "local_node": rendered.local_node,
                "remote_node": rendered.remote_node,
                "connection_name": rendered.connection_name,
                "child_name": rendered.child_name,
                "interface": rendered.interface_name,
                "if_id": if_id,
                "local_underlay": rendered.local_underlay,
                "remote_underlay": rendered.remote_underlay,
                "inner_local": rendered.local_inner,
                "inner_peer": rendered.remote_inner,
                "psk": psk,
                "swanctl_conf": rendered.swanctl_conf,
                "active": active,
            }
            if local_underlay.get("transport") in IPSEC_TUNNEL_TRANSPORTS:
                profile["force_udp_encapsulation"] = False
            desired[local_id][profile_id] = profile
            # When the Mesh IKE_SA itself uses the public endpoints of an
            # IKEv2 underlay, avoid both peers initiating the same SA at once.
            # The sorted first node is the sole initiator; the other endpoint
            # loads the responder config and waits for that negotiation.
            if (local_underlay.get("transport") in IPSEC_TUNNEL_TRANSPORTS
                    or underlay[remote_id].get("transport") in IPSEC_TUNNEL_TRANSPORTS):
                desired[local_id][profile_id]["initiator"] = local_id < remote_id
        if active:
            peers[a].append({"asn": asns[b], "local_ip": str(link["locals"][a]),
                             "peer_ip": str(link["locals"][b]), "interface": link["interfaces"][a]})
            peers[b].append({"asn": asns[a], "local_ip": str(link["locals"][b]),
                             "peer_ip": str(link["locals"][a]), "interface": link["interfaces"][b]})

    for node_id, node in nodes.items():
        mesh_ip = str(ipaddress.IPv4Address(node["mesh_ip"]))
        route_rows = [
            {
                "prefix": route["prefix"],
                "nexthops": [
                    {"via": hop["via"], "interface": hop["interface"]}
                    for hop in route["nexthops"]
                ],
            }
            for route in node.get("routes", [])
        ]
        peers[node_id].sort(key=lambda row: (int(ipaddress.IPv4Address(row["peer_ip"])),
                                             int(ipaddress.IPv4Address(row["local_ip"])),
                                             str(row["interface"])))
        bird = render_bird_config(asns[node_id], mesh_ip, [pool], peers[node_id])
        desired[node_id]["rmesh-bgp"] = {
            "kind": "mesh-bgp",
            "mesh_ip": mesh_ip,
            "mesh_pool": pool,
            "asn": asns[node_id],
            "router_id": mesh_ip,
            "peers": peers[node_id],
            "bird_conf": bird,
        }
        required = sorted(
            _link_profile_id(str(link["id"]))
            for link in plan["links"]
            if link.get("up") and node_id in (link.get("a"), link.get("b"))
        )
        desired[node_id]["rmesh-routes"] = {
            "kind": "routes",
            "mesh_ip": mesh_ip,
            "mesh_pool": pool,
            "fallback_metric": 256,
            "routes": route_rows,
            "requires": required,
        }
    return desired
