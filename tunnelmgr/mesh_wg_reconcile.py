"""Plan and apply routes for an already provisioned static Mesh generation.

The installed topology and host addresses are authoritative. Reconcile never
creates/deletes tunnel profiles, reallocates IPs or adopts unprovisioned links.
"""
from collections import defaultdict
from ipaddress import IPv4Address
from mesh_wg_profile import validate as validate_link
from mesh_wg_route_profile import validate as validate_address_profile
from mesh_wg_route_stage import destination_route_manifest
from mesh_wg_routes import compile_next_hops, route_manifest, transition_order


def installed_generation(snapshots):
    """Return exact leases and hypotheses to probe, refusing mixed state."""
    configs, members = {}, defaultdict(dict)
    for node, rows in snapshots.items():
        address=rows.get("rmesh-wg-route-address")
        selector=rows.get("rmesh-wg-route-select")
        if address is None and selector is None:
            continue
        validate_address_profile(address,"rmesh-wg-route-address")
        validate_address_profile(selector,"rmesh-wg-route-select")
        if address!={**selector,"kind":"mesh-wg-route-address"}:
            raise ValueError("A Mesh selector does not match the saved address lease")
        configs[node]=address
        for ident,row in rows.items():
            if row.get("kind")=="mesh-wireguard":
                validate_link(row,ident)
                members[ident][node]=row
            elif ident in {"rmesh-wg-route-address","rmesh-wg-route-select"}:
                continue
            else:
                raise ValueError("An existing non-WireGuard Mesh profile requires a separate migration")
    if not configs:
        return {},{}
    if set(configs)!=set(snapshots) or not 2<=len(configs)<=8 or not members:
        raise ValueError("The installed Mesh generation is incomplete or membership changed")
    for endpoints in members.values():
        if len(endpoints)!=2:
            raise ValueError("An installed WireGuard link has no verified reverse peer")
        first,second=endpoints.values()
        if (first["inner_local"]!=second["inner_peer"] or first["inner_peer"]!=second["inner_local"]
                or first["base_local"]!=second["base_peer"] or first["base_peer"]!=second["base_local"]
                or first["listen_port"]!=second["peer_port"] or first["peer_port"]!=second["listen_port"]):
            raise ValueError("An installed WireGuard link disagrees with its reverse peer")
    return configs,dict(members)


def compute_updates(configs,members,healthy):
    if not isinstance(healthy,set) or not healthy<=members.keys():
        raise ValueError("Incomplete Mesh route health evidence")
    nodes=sorted(configs)
    node_ips={node:configs[node]["manifest"]["source"] for node in nodes}
    reverse={ip:node for node,ip in node_ips.items()}
    pools={row["manifest"]["pool"] for row in configs.values()}
    if len(reverse)!=len(nodes) or len(pools)!=1:
        raise ValueError("Installed Mesh IPs or pools are inconsistent")
    pool=next(iter(pools))
    inventory={node:{} for node in nodes}
    for ident,pair in members.items():
        left,right=sorted(pair)
        for node,peer in ((left,right),(right,left)):
            row=pair[node]
            inventory[node][ident]=dict(node=peer,interface=row["interface"],
                                        peer_ip=row["inner_peer"].split("/")[0])
    graph=compile_next_hops(nodes,[(ident,*sorted(members[ident]),1) for ident in sorted(healthy)])
    desired={}
    old={}
    for node in nodes:
        links_by_device={row["interface"]:row for row in inventory[node].values()}
        before=configs[node]["manifest"]["routes"]
        old[node]={}
        for entry in before:
            peer=links_by_device.get(entry["device"])
            target=reverse.get(entry["prefix"].split("/")[0])
            if peer is None or peer["peer_ip"]!=entry["via"] or target is None or target==node:
                raise ValueError("An installed route is not tied to the saved mesh")
            old[node][target]=(peer["node"],entry)
        want=route_manifest(node,node_ips,pool,graph[node],inventory[node])["routes"]
        desired[node]={}
        for entry in want:
            target=reverse[entry["prefix"].split("/")[0]]
            prev=old[node].get(target)
            if prev is not None and (prev[1]["via"],prev[1]["device"])==(entry["via"],entry["device"]):
                # Do not rewrite an unchanged path solely because its label differs.
                entry=prev[1]
            desired[node][target]=(graph[node][target]["next_node"],entry)

    updates=[]
    for target in nodes:
        before={node:rows[target][0] for node,rows in old.items() if target in rows}
        after={node:rows[target][0] for node,rows in desired.items() if target in rows}
        ordered=[node for node,_ in transition_order(target,before,after)]
        # A parallel link swap can retain the same node rank and still need a /32 write.
        ordered.extend(node for node in nodes if node not in ordered and
                       old[node].get(target)!=desired[node].get(target))
        prefix=str(IPv4Address(node_ips[target]))+"/32"
        for node in ordered:
            route=desired[node].get(target)
            updates.append((node,prefix,route[1] if route else None))
    return updates


def apply_updates(configs,updates,write):
    current=dict(configs)
    for node,prefix,replacement in updates:
        before=current[node]
        expected={**before,"manifest":destination_route_manifest(
            before["manifest"],before["table"],prefix,replacement)}
        try:
            actual=write(node,before,prefix,replacement)
        except Exception:
            # Retry exactly the same journalled write once, not a guessed inverse.
            actual=write(node,before,prefix,replacement)
        if actual!=expected:
            raise RuntimeError("The node did not confirm the requested Mesh route")
        current[node]=actual
    return current
