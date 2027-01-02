"""Reconcile the topology of an installed static WireGuard Mesh."""
from collections import defaultdict
import hashlib
import zlib
from ipaddress import IPv4Address, IPv4Interface, IPv4Network
from mesh_apply_job import ApplyCancelled
from mesh_wg_profile import validate as validate_link
from mesh_wg_plan import profiles_for_mesh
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
            if rows:
                raise ValueError("A node has Mesh profiles without a complete address lease")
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
    if not 2<=len(configs)<=8:
        raise ValueError("The installed Mesh generation is incomplete or membership changed")
    if (len({cfg["manifest"]["pool"] for cfg in configs.values()})!=1
            or len({cfg["manifest"]["source"] for cfg in configs.values()})!=len(configs)):
        raise ValueError("Mesh membership requires one pool and unique addresses")
    for endpoints in members.values():
        if len(endpoints)!=2:
            raise ValueError("An installed WireGuard link has no verified reverse peer")
        first,second=endpoints.values()
        if (first["inner_local"]!=second["inner_peer"] or first["inner_peer"]!=second["inner_local"]
                or first["base_local"]!=second["base_peer"] or first["base_peer"]!=second["base_local"]
                or first["listen_port"]!=second["peer_port"] or first["peer_port"]!=second["listen_port"]):
            raise ValueError("An installed WireGuard link disagrees with its reverse peer")
    return configs,dict(members)



def profile_id(link_id):
    return "rmesh-wg-"+hashlib.sha256(link_id.encode()).hexdigest()[:8]


def base_profile_id(tunnel_id):
    return profile_id("link-"+format(zlib.crc32(tunnel_id.encode()) & 0xffffff,"06x"))


def join_candidates(plan, configs, members):
    """Only attach a new leaf to a verified existing generation."""
    if not plan or any(cfg.get("borrowed") for cfg in configs.values()):
        return []
    return sorted(((edge["a"] if edge["b"] in configs else edge["b"],edge)
                   for edge in topology_additions(plan,members)
                   if (edge["a"] in configs)!=(edge["b"] in configs)),
                  key=lambda row:(row[0],row[1]["id"]))


def leave_candidates(plan, configs, members, registry, snapshots):
    """Link health is not removal; require fresh evidence of last-carrier absence."""
    if not plan:
        return []
    attached={sid for pair in members.values() for sid in pair}
    inventoried={edge[end] for edge in plan["links"] for end in ("a","b")}
    leaves=[]
    for sid,cfg in sorted(configs.items()):
        if len(configs)-len(leaves)<=2 or sid in attached|inventoried:
            continue
        if cfg.get("borrowed") or cfg["manifest"]["routes"]:
            continue
        if set(snapshots[sid])!={"rmesh-wg-route-address","rmesh-wg-route-select"}:
            continue
        # The inventory must be complete. An already-cleaned route-only node
        # can retry on the next pass if it has no registered base tunnels.
        if (registry and set(registry)==set(snapshots)
                and isinstance(registry[sid].get("base_tunnels"),list)
                and isinstance(registry[sid].get("interfaces"),list)
                and not registry[sid]["base_tunnels"]):
            leaves.append(sid)
    return leaves


def leaf_updates(configs,members,healthy,joining):
    """Do not reroute any existing pair as a side effect of admitting a leaf."""
    updates=compute_updates(configs,members,healthy)
    prefix=configs[joining]["manifest"]["source"]+"/32"
    updates=[row for row in updates if row[0]==joining or row[1]==prefix]
    if (len(updates)!=2*(len(configs)-1) or any(row[2] is None for row in updates)):
        raise ValueError("The joining node cannot reach every installed Mesh member")
    return updates


def topology_additions(plan, members):
    """Nominate only healthy, fully paired base tunnels not already provisioned."""
    return [edge for edge in plan["links"]
            if edge.get("up") is True and profile_id(edge["id"]) not in members]


def compiled_addition(edge, *, pool, link_pool, configs, members, evidence, keys, reservations):
    """Allocate only the new link, keeping the installed address book and all resources."""
    nodes=(edge["a"],edge["b"])
    occupied={IPv4Interface(cfg["inner_local"]).network
              for pair in members.values() for cfg in pair.values()}
    network=IPv4Network(link_pool,strict=True)
    first=IPv4Interface(edge["locals"][nodes[0]]+"/31").network
    if not first.subnet_of(network) or network.overlaps(IPv4Network(pool)):
        raise ValueError("New Mesh link is outside the reserved link pool")
    pair=first
    if pair in occupied:
        start=int(network.network_address)
        slots=network.num_addresses//2
        offset=(int(first.network_address)-start)//2
        for step in range(1,min(slots,len(occupied)+1)):
            pair=IPv4Network((start+2*((offset+step)%slots),31))
            if pair not in occupied:
                break
        else:
            raise ValueError("No unused Mesh link address pair")
    state={}
    for sid in nodes:
        saved=[p[sid] for p in members.values() if sid in p]
        live=reservations[sid]
        state[sid]={**live,
            "slots":sorted(set(live["slots"])|{row["slot"] for row in saved}),
            "interfaces":sorted(set(live["interfaces"])|{row["interface"] for row in saved}),
            "udp_ports":sorted(set(live["udp_ports"])|{row["listen_port"] for row in saved})}
    plan={"ready":True,"nodes":[{"id":s,"mesh_ip":configs[s]["manifest"]["source"]} for s in nodes],
          "address_pools":{"mesh_pool":pool},
          "links":[{**edge,"locals":dict(zip(nodes,map(str,pair)))}]}
    result=profiles_for_mesh(plan,evidence=evidence,keys=keys,reservations=state,
                             existing={s:{} for s in nodes},static_routes=True)
    ident=profile_id(edge["id"])
    return {s:result[s]["links"][ident] for s in nodes}


def proven_removed(ident, pair, registry):
    """Unknown inventories, registered-but-down and renamed devices are not deletion."""
    if not registry or len(pair) not in (1,2):
        return False
    if any(not isinstance(state,dict) or not isinstance(state.get("base_tunnels"),list)
           or not isinstance(state.get("interfaces"),list)
           or not all(isinstance(item,dict) and isinstance(item.get("id"),str)
                      for item in state["base_tunnels"]) for state in registry.values()):
        return False
    if any(base_profile_id(row["id"])==ident for state in registry.values()
           for row in state["base_tunnels"]):
        return False
    return all(sid in registry
               and cfg["base_local"]["device"] not in registry[sid]["interfaces"]
               and not any(row.get("device")==cfg["base_local"]["device"]
                           for row in registry[sid]["base_tunnels"])
               for sid,cfg in pair.items())


def route_references(configs, pair):
    names={cfg["interface"] for cfg in pair.values()}
    return any(route["device"] in names for cfg in configs.values()
               for route in cfg["manifest"]["routes"])


class MeshLinkStageRejected(RuntimeError):
    """An addition failed and left no profiles behind."""


def stage_pair(ident, pair, *, action, read, verify, progress):
    """Check both ends, roll back only the exact profiles created by this attempt."""
    attempted=[]
    try:
        for sid,cfg in sorted(pair.items()):
            if read(sid,ident) is not None:
                raise RuntimeError("New Mesh link already exists")
            action(sid,ident,"validate",config=cfg)
        for sid,cfg in sorted(pair.items()):
            progress("mesh.apply.phase.wireguard_stage_link:"+sid)
            attempted.append((sid,cfg))
            action(sid,ident,"create",config=cfg)
        for sid in sorted(pair):
            action(sid,ident,"start")
        if verify(pair) is not True:
            raise RuntimeError("New Mesh peer verification failed")
    except Exception as error:
        uncertain=[]
        for sid,cfg in reversed(attempted):
            try:
                current=read(sid,ident)
                if current is None:
                    continue
                if current!=cfg:
                    raise RuntimeError("Profile changed during staging")
                action(sid,ident,"delete",previous=cfg)
            except Exception:
                uncertain.append(sid)
        if uncertain:
            raise RuntimeError("New Mesh link cleanup needs review on: "+", ".join(uncertain)) from None
        if isinstance(error,ApplyCancelled):
            raise
        raise MeshLinkStageRejected("New Mesh link did not pass staging") from None

def commit_leaf_join(node,ident,pair,configs,updates,*,action,read,write,verify,arm):
    """Add owned route leases only after the new private WireGuard pair passed."""
    address="rmesh-wg-route-address"
    selector="rmesh-wg-route-select"
    lease=configs[node]
    staged=[]
    def exact(actual,expected):
        if not isinstance(actual,dict) or not isinstance(expected,dict):
            return actual==expected
        def normalized(cfg):
            manifest=cfg["manifest"]
            return {**cfg,"manifest":{**manifest,"routes":sorted(manifest["routes"],key=lambda r:r["prefix"])}}
        return normalized(actual)==normalized(expected)

    try:
        for profile,config in ((address,lease),(selector,{**lease,"kind":"mesh-wg-route-select"})):
            if read(node,profile) is not None:
                raise RuntimeError("The new host already has a Mesh lease")
            action(node,profile,"validate",config=config)
            staged.append((profile,config))
            action(node,profile,"create",config=config)
            action(node,profile,"start")
        current=apply_verified_updates(configs,updates,write,verify)
    except Exception as error:
        # Never remove the new devices while even one existing table may
        # still reference them. Do not mask an uncertain route write.
        try:
            for sid,original in configs.items():
                if sid==node:
                    continue
                if not exact(read(sid,address),original) or not exact(
                        read(sid,selector),{**original,"kind":"mesh-wg-route-select"}):
                    raise RuntimeError("An existing lease was not restored")
            for profile,cfg in reversed(staged):
                found=read(node,profile)
                if found is not None:
                    if not exact(found,cfg):
                        raise RuntimeError("The new lease changed before cleanup")
                    action(node,profile,"delete",previous=found)
            for sid,cfg in sorted(pair.items()):
                if read(sid,ident)!=cfg:
                    raise RuntimeError("The staged link changed before cleanup")
                action(sid,ident,"delete",previous=cfg)
        except Exception:
            raise RuntimeError("Mesh membership join cleanup needs review: "+node) from None
        if isinstance(error,ApplyCancelled):
            raise
        raise MeshLinkStageRejected("New Mesh member did not pass routing verification") from None
    # Forwarding is confirmed. An ambiguous boot action must not tear down
    # the live member; keep its generation intact and report failure.
    arm()
    return current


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


def apply_verified_updates(configs,updates,write,verify):
    """Move routes first; retire carrier-less profiles only after checked forwarding."""
    if not updates:
        return configs
    current=apply_updates(configs,updates,write)
    try:
        if verify(updates) is True:
            return current
    except Exception:
        pass
    # Reverse the actual transition order and restore the exact previous rows.
    # This never touches a route outside the Mesh's own table/lease.
    original={sid:{entry["prefix"]:entry for entry in cfg["manifest"]["routes"]}
              for sid,cfg in configs.items()}
    rollback=[(sid,prefix,original[sid].get(prefix)) for sid,prefix,_ in reversed(updates)]
    try:
        restored=apply_updates(current,rollback,write)
        def normalized(rows):
            return {sid:{**cfg,"manifest":{**cfg["manifest"],"routes":
                       sorted(cfg["manifest"]["routes"],key=lambda row:row["prefix"])}}
                    for sid,cfg in rows.items()}
        if normalized(restored)!=normalized(configs):
            raise RuntimeError("The previous route leases did not match")
    except Exception:
        raise RuntimeError("Mesh forwarding was not verified; route rollback needs review") from None
    raise RuntimeError("Mesh forwarding was not verified; the previous routes were restored")
