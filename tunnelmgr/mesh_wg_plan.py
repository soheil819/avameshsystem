"""Plan isolated Mesh generations without mutating hosts."""
from dataclasses import asdict
import hashlib
import ipaddress

from mesh_backend import _node_asn
from mesh_bgp import render_bird_config
from mesh_failover import mesh_graph_connected
from mesh_wg_profile import validate
from mesh_wg_routes import compile_next_hops, route_manifest
from mesh_wg_underlay import Underlay


def profiles_for_mesh(plan, *, evidence, keys, reservations, existing, static_routes=False):
    """Compile fresh lab profiles from bidirectional, explicitly verified paths.

    `evidence[(link_id,node)]` is live Underlay evidence; `keys` contains
    independently generated pairs per link endpoint; `reservations` supplies
    verified UDP ports and policy slots already in use for each node.
    This planner deliberately refuses migration over any old routed Mesh
    profile. The migration needs independent cutover and recovery logic.
    """
    if not isinstance(plan,dict) or not plan.get("ready"):
        raise ValueError("A connected Mesh inventory is required")
    nodes={row["id"]:row for row in plan["nodes"]}
    if not 2 <= len(nodes) <= 128 or len(nodes)!=len(plan["nodes"]):
        raise ValueError("Mesh requires distinct nodes")
    if set(existing)!=set(nodes) or any(existing.values()):
        raise ValueError("Existing Mesh profiles require a separate migration")
    if set(reservations)!=set(nodes):
        raise ValueError("Resource inventory is missing for a Mesh node")
    pool=str(ipaddress.IPv4Network(plan["address_pools"]["mesh_pool"],strict=True))
    node_asns={} if static_routes else {node:_node_asn(node) for node in nodes}
    if not static_routes and len(set(node_asns.values()))!=len(nodes):
        raise ValueError("Mesh node ASN collision")
    if len({ipaddress.IPv4Address(node["mesh_ip"]) for node in nodes.values()})!=len(nodes):
        raise ValueError("Mesh node address collision")

    links=[edge for edge in plan["links"] if edge.get("up") is True]
    link_ids={edge["id"] for edge in links}
    if len(link_ids)!=len(links) or not mesh_graph_connected(set(nodes),links,link_ids):
        raise ValueError("Verified links must connect every Mesh node")
    ports,slots,interfaces=({} for _ in range(3))
    for sid, state in reservations.items():
        if (state.get("ready") is not True
                or not all(isinstance(state.get(field),list) for field in ("udp_ports","slots","interfaces"))):
            raise ValueError("Host resource inventory is incomplete")
        ports[sid]=set(state["udp_ports"])
        slots[sid]=set(state["slots"])
        interfaces[sid]=set(state["interfaces"])

    result={sid:{} for sid in nodes}
    peers={sid:[] for sid in nodes}
    owned={sid:{} for sid in nodes}
    def reserve(used,low,high):
        free=next((x for x in range(low,high+1) if x not in used),None)
        if free is None:
            raise ValueError("No Mesh WireGuard resource is available")
        used.add(free)
        return free

    used_inner=set()
    used_public_keys=set()
    for edge in sorted(links,key=lambda row:row["id"]):
        name=edge["id"]
        a,b=edge["a"],edge["b"]
        endpoints={}
        for sid in (a,b):
            seen=evidence.get((name,sid))
            saved=edge["underlay"][sid]
            if (not isinstance(seen,Underlay)
                    or (seen.local,seen.peer)!=(saved["source"],saved["endpoint"])):
                raise ValueError("A Mesh link lacks matching live base-route evidence")
            endpoints[sid]=seen
            keypair=keys[(name,sid)]
            if keypair["public_key"] in used_public_keys:
                raise ValueError("Each Mesh endpoint must have a unique WireGuard key")
            used_public_keys.add(keypair["public_key"])
            inner=str(ipaddress.IPv4Address(edge["locals"][sid]))
            if inner in used_inner:
                raise ValueError("Duplicate Mesh overlay address")
            used_inner.add(inner)
        # Separate resource identities from the existing deterministic XFRM names.
        digest=hashlib.sha256(name.encode()).hexdigest()[:8]
        ident="rmesh-wg-"+digest
        interface="amw"+digest
        local_ports={sid:reserve(ports[sid],52000,53999) for sid in (a,b)}
        for sid,remote in ((a,b),(b,a)):
            if interface in interfaces[sid]:
                raise ValueError("Mesh WireGuard interface already exists")
            interfaces[sid].add(interface)
            here=keys[(name,sid)]
            there=keys[(name,remote)]
            config=dict(kind="mesh-wireguard",interface=interface,
                        base_local=asdict(endpoints[sid]),base_peer=asdict(endpoints[remote]),
                        inner_local=edge["locals"][sid]+"/31",inner_peer=edge["locals"][remote]+"/31",
                        mesh_pool=pool,slot=reserve(slots[sid],1,2048),
                        listen_port=local_ports[sid],peer_port=local_ports[remote],
                        private_key=here["private_key"],peer_key=there["public_key"])
            validate(config,ident)
            result[sid][ident]=config
            if static_routes:
                owned[sid][name]=dict(node=remote,interface=interface,peer_ip=edge["locals"][remote])
            else:
                peers[sid].append(dict(asn=node_asns[remote],local_ip=edge["locals"][sid],
                                       peer_ip=edge["locals"][remote],interface=interface))
    if static_routes:
        # Construct only a candidate, using all configured edges at unit cost.
        # Apply must prove each of these links forwards before staging routes.
        paths=compile_next_hops(nodes,[(e["id"],e["a"],e["b"],1) for e in links])
        addresses={sid:row["mesh_ip"] for sid,row in nodes.items()}
        return {
            sid: {"links": result[sid],
                  "routes": route_manifest(sid,addresses,pool,paths[sid],owned[sid])}
            for sid in sorted(nodes)
        }
    for sid in sorted(nodes):
        node=nodes[sid]
        address=str(ipaddress.IPv4Address(node["mesh_ip"]))
        if ipaddress.IPv4Address(address) not in ipaddress.IPv4Network(pool):
            raise ValueError("Mesh host address is outside the reserved pool")
        required=sorted(result[sid])
        result[sid]["rmesh-bgp"] = dict(
            kind="mesh-bgp",mesh_ip=address,mesh_pool=pool,asn=node_asns[sid],router_id=address,
            peers=peers[sid],bird_conf=render_bird_config(node_asns[sid],address,[pool],peers[sid]))
        result[sid]["rmesh-routes"] = dict(kind="routes",mesh_ip=address,mesh_pool=pool,
                                          routes=[],requires=required)
    return result
