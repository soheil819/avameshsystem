"""Routed mesh planning helpers.

The routed mesh is a separate L3 network. Tunnel links are transport edges;
their existing addresses and routes are not repurposed by this planner.
"""
from __future__ import annotations

import hashlib
import heapq
import ipaddress
import re
import zlib

from mesh_underlay import IPSEC_TUNNEL_TRANSPORTS, mesh_ike_outer_endpoints

NODE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")
IFACE = re.compile(r"^[A-Za-z0-9_]{1,15}$")


def _backpack_endpoint(meta):
    """Recognize only controller-managed IPv4 BackPack pairs.

    IPv6 SIT, kernel ip6gre and AmneziaWG need separate underlay attestation.
    Network and ping evidence are still required by the existing WireGuard
    host check before any candidate is applied.
    """
    from backpack_catalog import MODES
    mode=meta.get("backpack_carrier")
    peer=meta.get("backpack_peer_server")
    device=meta.get("tun_name")
    if (meta.get("manager")!="BackPack" or not isinstance(mode,str) or mode not in MODES
            or mode in {"sit","ip6gre","awg"} or not isinstance(peer,str) or not NODE_ID.fullmatch(peer)
            or not isinstance(device,str) or not re.fullmatch(r"bpt[a-z0-9][a-z0-9-]{0,10}",device)
            or meta.get("interface")!=device or meta.get("mode") not in {"client","server"}):
        return None
    try:
        local,remote=(ipaddress.IPv4Interface(meta.get(key)) for key in ("tun_local","tun_remote"))
    except (ValueError,TypeError):
        return None
    if (local.network.prefixlen!=30 or remote.network!=local.network or local.ip==remote.ip
            or {local.ip,remote.ip}!=set(local.network.hosts()) or not any(
                local.network.subnet_of(ipaddress.IPv4Network(pool))
                for pool in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"))):
        return None
    return {"carrier":mode,"peer_node":peer,"role":meta["mode"],"device":device,
            "local":str(local.ip),"peer":str(remote.ip)}


def router_id(node_id: str) -> str:
    """Return a stable unicast IPv4 OSPF router ID from a node identifier."""
    digest = hashlib.sha256(node_id.encode("utf-8")).digest()
    value = int.from_bytes(digest[:4], "big")
    # Keep the first octet out of multicast/reserved space and avoid 0.0.0.0.
    value = (value & 0x7fffffff) or 1
    return str(ipaddress.IPv4Address(value))


def _private_address(value: object, label: str) -> ipaddress.IPv4Address:
    try:
        address = ipaddress.IPv4Address(value)
    except (ipaddress.AddressValueError, TypeError) as exc:
        raise ValueError(f"{label} must be an IPv4 address") from exc
    private_ranges = (ipaddress.IPv4Network("10.0.0.0/8"),
                      ipaddress.IPv4Network("172.16.0.0/12"),
                      ipaddress.IPv4Network("192.168.0.0/16"))
    if not any(address in network for network in private_ranges):
        raise ValueError(f"{label} must be a private unicast IPv4 address")
    return address


def _node_map(nodes: object) -> dict[str, dict]:
    if not isinstance(nodes, list) or not 2 <= len(nodes) <= 128:
        raise ValueError("routed mesh requires 2..128 nodes")
    result: dict[str, dict] = {}
    addresses: dict[ipaddress.IPv4Address, str] = {}
    for row in nodes:
        if not isinstance(row, dict):
            raise ValueError("each node must be an object")
        ident = row.get("id")
        if not isinstance(ident, str) or not NODE_ID.fullmatch(ident):
            raise ValueError("invalid node ID")
        if ident in result:
            raise ValueError("node IDs must be unique")
        address = _private_address(row.get("mesh_ip"), f"mesh IP for {ident}")
        if address in addresses:
            raise ValueError(f"mesh IP {address} is shared by {ident} and {addresses[address]}")
        addresses[address] = ident
        raw_prefixes = row.get("advertise", [])
        if not isinstance(raw_prefixes, list) or len(raw_prefixes) > 64:
            raise ValueError(f"advertised prefixes for {ident} must be a list of at most 64 entries")
        prefixes = [ipaddress.IPv4Network(f"{address}/32")]
        for raw in raw_prefixes:
            try:
                prefix = ipaddress.IPv4Network(raw, strict=True)
            except (ipaddress.AddressValueError, ipaddress.NetmaskValueError, TypeError) as exc:
                raise ValueError(f"invalid advertised prefix for {ident}: {raw!r}") from exc
            if not any(prefix.subnet_of(network) for network in
                       (ipaddress.IPv4Network("10.0.0.0/8"),
                        ipaddress.IPv4Network("172.16.0.0/12"),
                        ipaddress.IPv4Network("192.168.0.0/16"))):
                raise ValueError(f"advertised prefix for {ident} must be RFC1918 private space")
            if prefix not in prefixes:
                prefixes.append(prefix)
        result[ident] = {"id": ident, "mesh_ip": str(address), "prefixes": prefixes}

    owners: list[tuple[str, ipaddress.IPv4Network]] = []
    for ident, node in result.items():
        for prefix in node["prefixes"]:
            for other, existing in owners:
                if prefix.overlaps(existing):
                    raise ValueError(f"advertised prefixes overlap: {ident} {prefix} and {other} {existing}")
            owners.append((ident, prefix))
    router_ids = [router_id(ident) for ident in result]
    if len(router_ids) != len(set(router_ids)):
        raise ValueError("generated OSPF router IDs collide; rename one of the nodes")
    return result


def _links(rows: object, nodes: dict[str, dict]) -> list[dict]:
    if not isinstance(rows, list) or len(rows) > 4096:
        raise ValueError("links must be a list of at most 4096 entries")
    seen: set[str] = set()
    result = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("each link must be an object")
        ident = row.get("id")
        if not isinstance(ident, str) or not NODE_ID.fullmatch(ident) or ident in seen:
            raise ValueError("link IDs must be valid and unique")
        seen.add(ident)
        a, b = row.get("a"), row.get("b")
        if a not in nodes or b not in nodes or a == b:
            raise ValueError(f"link {ident} must connect two different selected nodes")
        interfaces = {a: row.get("interface_a"), b: row.get("interface_b")}
        peers = {a: _private_address(row.get("peer_a"), f"peer address on {ident} ({a})"),
                 b: _private_address(row.get("peer_b"), f"peer address on {ident} ({b})")}
        locals_ = {a: _private_address(row.get("local_a"), f"local address on {ident} ({a})"),
                   b: _private_address(row.get("local_b"), f"local address on {ident} ({b})")}
        if peers[a] != locals_[b] or peers[b] != locals_[a]:
            raise ValueError(f"link {ident} peer/local addresses are not reversed at both ends")
        for node, name in interfaces.items():
            if not isinstance(name, str) or not IFACE.fullmatch(name):
                raise ValueError(f"link {ident} needs a valid interface name on {node}")
        cost = row.get("cost", 100)
        if type(cost) is not int or not 1 <= cost <= 65535:
            raise ValueError(f"link cost for {ident} must be an integer from 1 to 65535")
        # Down edges remain visible in the preview, but cannot carry routes.
        up = row.get("up", True)
        if type(up) is not bool:
            raise ValueError(f"link state for {ident} must be a boolean")
        if_id = row.get("if_id")
        if if_id is not None and (type(if_id) is not int or not 1 <= if_id <= 0xffffffff):
            raise ValueError(f"link {ident} needs a nonzero 32-bit XFRM interface ID")
        result.append({"id": ident, "a": a, "b": b, "interfaces": interfaces,
                       "locals": locals_, "peers": peers, "cost": cost, "up": up,
                       **({"if_id": if_id} if if_id is not None else {})})
    return result


def routed_mesh_plan(nodes: object, links: object, max_paths: int = 16) -> dict:
    """Plan shortest-path and equal-cost routes for an undirected tunnel graph."""
    node_map = _node_map(nodes)
    edge_list = _links(links, node_map)
    if type(max_paths) is not int or not 1 <= max_paths <= 64:
        raise ValueError("max_paths must be an integer from 1 to 64")
    graph: dict[str, list[tuple[str, dict]]] = {ident: [] for ident in node_map}
    for edge in edge_list:
        if not edge["up"]:
            continue
        graph[edge["a"]].append((edge["b"], edge))
        graph[edge["b"]].append((edge["a"], edge))
    for rows in graph.values():
        rows.sort(key=lambda item: (item[1]["cost"], item[0], item[1]["id"]))

    distances: dict[str, dict[str, int]] = {}
    for source in node_map:
        dist = {source: 0}
        pending = [(0, source)]
        while pending:
            current, here = heapq.heappop(pending)
            if current != dist[here]:
                continue
            for neighbor, edge in graph[here]:
                candidate = current + edge["cost"]
                if candidate < dist.get(neighbor, 2**63):
                    dist[neighbor] = candidate
                    heapq.heappush(pending, (candidate, neighbor))
        distances[source] = dist

    node_plans = []
    disconnected = []
    for source, node in node_map.items():
        routes = []
        for destination, target in node_map.items():
            if destination == source:
                continue
            distance = distances[source].get(destination)
            if distance is None:
                disconnected.append({"from": source, "to": destination})
                continue
            first_hops = []
            for neighbor, edge in graph[source]:
                remaining = distances[neighbor].get(destination)
                if remaining is None or edge["cost"] + remaining != distance:
                    continue
                first_hops.append({"via": str(edge["peers"][source]),
                                   "interface": edge["interfaces"][source],
                                   "link_id": edge["id"], "cost": edge["cost"]})
            first_hops.sort(key=lambda hop: (hop["cost"], hop["link_id"], hop["via"]))
            if len(first_hops) > max_paths:
                first_hops = first_hops[:max_paths]
            for prefix in target["prefixes"]:
                routes.append({"prefix": str(prefix), "destination": destination,
                               "metric": distance, "nexthops": first_hops})
        node_plans.append({"id": source, "router_id": router_id(source),
                           "mesh_ip": node["mesh_ip"], "forwarding": bool(graph[source]),
                           "max_paths": max_paths,
                           "routes": routes})

    planned_links = [{"id": edge["id"], "a": edge["a"], "b": edge["b"],
                     "cost": edge["cost"], "up": edge["up"],
                     "interfaces": edge["interfaces"],
                     "locals": {node: str(value) for node, value in edge["locals"].items()},
                     "peers": {node: str(value) for node, value in edge["peers"].items()},
                     **({"if_id": edge["if_id"]} if "if_id" in edge else {})}
                    for edge in edge_list]
    for node in node_plans:
        node["ospf_config"] = render_ospf_config(node, planned_links)
    return {"algorithm": "dijkstra-ecmp", "max_paths": max_paths,
            "nodes": node_plans, "links": planned_links,
            "disconnected": disconnected,
            "ready": not disconnected and all(graph.values())}


def render_ospf_config(node_plan: dict, links: list[dict], mesh_interface: str = "am0") -> str:
    """Render a tightly scoped FRR OSPF config for one planned router.

    This generator does not enable redistribution or originate a default route.
    Tunnel adjacencies are point-to-point and passive interfaces advertise only
    the explicitly assigned mesh loopback address.
    """
    if not isinstance(node_plan, dict) or not NODE_ID.fullmatch(str(node_plan.get("id", ""))):
        raise ValueError("invalid node plan")
    mesh_interface = str(mesh_interface)
    if not IFACE.fullmatch(mesh_interface):
        raise ValueError("invalid mesh interface")
    node_id = node_plan["id"]
    rid = str(ipaddress.IPv4Address(node_plan["router_id"]))
    active = [edge for edge in links if edge.get("up") and node_id in (edge.get("a"), edge.get("b"))]
    names = [edge["interfaces"][node_id] for edge in active]
    if len(names) != len(set(names)) or mesh_interface in names:
        raise ValueError("OSPF interface names must be unique")
    mesh_ip = str(_private_address(node_plan.get("mesh_ip"), "mesh IP"))
    lines = ["frr defaults traditional", f"hostname {node_id}", "service integrated-vtysh-config", "!",
             "router ospf", f" ospf router-id {rid}", " passive-interface default",
             f" maximum-paths {max(1, min(64, int(node_plan.get('max_paths', 16))))}"]
    for edge in active:
        neighbor = str(edge["peers"][node_id])
        lines.extend([f" neighbor {neighbor}", f" no passive-interface {edge['interfaces'][node_id]}"])
    lines.extend(["!", f"interface {mesh_interface}",
                  " ip ospf area 0.0.0.0", " ip ospf passive", "!"])
    for edge in active:
        interface = edge["interfaces"][node_id]
        lines.extend([f"interface {interface}", " ip ospf area 0.0.0.0",
                      " ip ospf network non-broadcast",
                      f" ip ospf cost {edge['cost']}", "!"])
    return "\n".join(lines) + "\n"


def routed_mesh_inventory_plan(statuses: object, snapshots: object,
                               link_pool: str = "172.29.0.0/16",
                               mesh_pool: str = "10.253.0.0/16",
                               max_paths: int = 16, *, mesh_address_book=None, wireguard_only=False,
                               skip_isolated=False) -> dict:
    """Build a plan from the panel's live server/tunnel inventory.

    This is deliberately a read-only planning step. Existing L3 tunnel peer
    addresses become Mesh IKE endpoints. For an IKEv2 underlay, the configured
    outer peer addresses are used for the separate Mesh IKE_SA because
    strongSwan bypasses XFRM for its own IKE sockets. XFRM interface addresses
    are allocated separately from the existing Mesh address pool.
    """
    if not isinstance(statuses, list) or not 2 <= len(statuses) <= 128:
        raise ValueError("inventory must contain 2..128 server status records")
    if not isinstance(snapshots, dict):
        raise ValueError("network snapshots are required for safe address allocation")
    pools = {}
    occupied = []
    for name, value in (("link_pool", link_pool), ("mesh_pool", mesh_pool)):
        try:
            pool = ipaddress.IPv4Network(value, strict=True)
        except (ipaddress.AddressValueError, ipaddress.NetmaskValueError, TypeError) as exc:
            raise ValueError(f"{name} must be an IPv4 network") from exc
        if not any(pool.subnet_of(private) for private in (
                ipaddress.IPv4Network("10.0.0.0/8"),
                ipaddress.IPv4Network("172.16.0.0/12"),
                ipaddress.IPv4Network("192.168.0.0/16"))):
            raise ValueError(f"{name} must be RFC1918 private space")
        pools[name] = pool
    if pools["link_pool"].overlaps(pools["mesh_pool"]):
        raise ValueError("link_pool and mesh_pool must not overlap")

    server_ids = set()
    nodes = []
    for status in statuses:
        if not isinstance(status, dict):
            raise ValueError("invalid server status record")
        ident = status.get("id")
        if not isinstance(ident, str) or not NODE_ID.fullmatch(ident) or ident in server_ids:
            raise ValueError("server IDs must be valid and unique")
        server_ids.add(ident)
        nodes.append({"id": ident})
        snapshot = snapshots.get(ident)
        if not isinstance(snapshot, dict) or not isinstance(snapshot.get("networks"), list):
            raise ValueError(f"missing network snapshot for server {ident}")
        for raw in snapshot["networks"]:
            try:
                network = ipaddress.IPv4Network(raw, strict=False)
            except (ipaddress.AddressValueError, ipaddress.NetmaskValueError, TypeError):
                continue
            occupied.append(network)

    for name, pool in pools.items():
        conflict = next((network for network in occupied if pool.overlaps(network)), None)
        if conflict:
            raise ValueError(f"{name} {pool} overlaps an existing route/address network {conflict}; choose an unused private pool")

    if mesh_address_book is not None:
        from mesh_wg_addresses import allocate_mesh_addresses
        candidate_book=allocate_mesh_addresses(server_ids,pools["mesh_pool"],mesh_address_book)
        for node in nodes:
            node["mesh_ip"]=candidate_book[node["id"]]
    else:
        mesh_ips = {}
        mesh_network = pools["mesh_pool"]
        mesh_host_count = max(0, mesh_network.num_addresses - 2)
        used_mesh_ips = set()
        for node in nodes:
            if mesh_host_count < len(nodes):raise ValueError("mesh_pool is too small for all servers")
            slot = zlib.crc32(node["id"].encode("utf-8")) % mesh_host_count
            for _ in range(mesh_host_count):
                address = str(mesh_network.network_address + 1 + slot)
                if address not in used_mesh_ips:break
                slot = (slot + 1) % mesh_host_count
            else:raise ValueError("mesh_pool is too small for all servers")
            used_mesh_ips.add(address);mesh_ips[node["id"]] = address
            node["mesh_ip"] = mesh_ips[node["id"]]

    endpoints = {}
    blockers = []
    included_transports = {"backhaul", "pango", "gre", "gre-fou", "ipip", "ipip-fou", "sit-6to4",
                           "sit-isatap", "sit-fou", "l2tpv3", "ipsec-ikev2",
                           "ipsec-esp-udp", "esp", "wireguard", "openvpn", "openconnect"}
    for status in statuses:
        sid = status["id"]
        tunnels = status.get("tunnels", [])
        if not isinstance(tunnels, list):
            blockers.append({"server": sid, "reason": "tunnel inventory is unavailable"})
            continue
        for item in tunnels:
            if not isinstance(item, dict):
                continue
            meta = item.get("metadata") or {}
            transport = meta.get("transport")
            if not transport and meta.get("manager") == "Backhaul" and meta.get("carrier") == "tun":
                transport = "backhaul"
            backpack=transport=="backpack" and wireguard_only
            if transport not in included_transports and not backpack:
                continue
            if meta.get('manager')=='Pango' and meta.get('pango_type')!='tun':
                continue
            ident = item.get("id")
            if not isinstance(ident, str) or not NODE_ID.fullmatch(ident):
                blockers.append({"server": sid, "tunnel": str(ident)[:64], "reason": "invalid or missing tunnel ID"})
                continue
            local = (item.get("health") or {}).get("tun_local_ip") or meta.get("tun_local")
            peer = (item.get("health") or {}).get("tun_peer_ip") or meta.get("tun_remote")
            bp=_backpack_endpoint(meta) if backpack else None
            if backpack:
                if not bp or bp["peer_node"]==sid:
                    blockers.append({"server":sid,"tunnel":ident,
                                     "reason":"BackPack requires a supported managed IPv4 underlay"})
                    continue
                # Pings certify health only. Never let a probe override the registered pair.
                local,peer=bp["local"],bp["peer"]
            # IPsec has selectors but no Linux tunnel interface; use the
            # configured inner selector addresses, never its public endpoint.
            try:
                local_ip = ipaddress.IPv4Address(str(local).split("/", 1)[0])
                peer_ip = ipaddress.IPv4Address(str(peer).split("/", 1)[0])
            except (ipaddress.AddressValueError, TypeError):
                blockers.append({"server": sid, "tunnel": ident,
                                 "reason": "no usable IPv4 inner local/peer addresses; excluded from routed mesh"})
                continue
            if local_ip == peer_ip or local_ip.is_unspecified or peer_ip.is_unspecified:
                blockers.append({"server": sid, "tunnel": ident, "reason": "invalid inner endpoint address pair"})
                continue
            health = item.get("health") or {}
            active = (item.get("live") or {}).get("active") is True
            reachable = health.get("reachable") is True
            endpoint = {"node": sid, "local": str(local_ip),
                "peer": str(peer_ip), "transport": transport,
                "up": active and reachable, "active": active, "reachable": reachable}
            if bp:
                endpoint["backpack"]=bp
            if not wireguard_only and transport in IPSEC_TUNNEL_TRANSPORTS:
                # strongSwan excludes its own IKE UDP sockets from XFRM policy
                # processing. A second IKE_SA addressed to the inner selectors
                # therefore cannot be carried by this same IKEv2 tunnel. Use
                # the base tunnel's already-working outer IKE endpoints for
                # the separate Mesh IKE_SA, while leaving all base profiles
                # and their selectors untouched.
                outer_endpoints = mesh_ike_outer_endpoints(transport, meta)
                if not outer_endpoints:
                    blockers.append({"server": sid, "tunnel": ident,
                                     "reason": "IPsec underlay has no usable outer endpoints for Mesh IKE"})
                    continue
                endpoint["ike_source"], endpoint["ike_endpoint"] = outer_endpoints
            endpoints.setdefault(ident, []).append(endpoint)

    links = []
    link_network = pools["link_pool"]
    if link_network.prefixlen > 31:raise ValueError("link_pool must have room for at least one /31 point-to-point subnet")
    link_count = 1 << (31 - link_network.prefixlen)
    used_link_slots = set()
    used_link_ids = set()
    used_if_ids = set()
    used_interfaces = {}
    for sid, snapshot in snapshots.items():
        if sid not in server_ids:continue
        interfaces=snapshot.get("interfaces")
        if not isinstance(interfaces,list):raise ValueError(f"interface inventory is unavailable for {sid}")
        used_interfaces[sid]=set(interfaces)
    for tunnel_id, pair in sorted(endpoints.items()):
        unique = {row["node"]: row for row in pair}
        if len(unique) != 2:
            blockers.append({"tunnel": tunnel_id, "reason": "expected exactly two registered endpoints",
                             "endpoints": sorted(unique)})
            continue
        a, b = sorted(unique)
        left, right = unique[a], unique[b]
        if "backpack" in left or "backpack" in right:
            bp_left,bp_right=left.get("backpack"),right.get("backpack")
            if (len(pair)!=2 or not bp_left or not bp_right or bp_left["carrier"]!=bp_right["carrier"]
                    or bp_left["peer_node"]!=b or bp_right["peer_node"]!=a
                    or bp_left["role"]==bp_right["role"]):
                blockers.append({"tunnel":tunnel_id,"reason":"BackPack endpoints do not match one managed pair"})
                continue
        if left["peer"] != right["local"] or right["peer"] != left["local"]:
            blockers.append({"tunnel": tunnel_id, "reason": "local/peer addresses do not reverse-match across endpoints"})
            continue
        if len(used_link_slots) >= link_count:raise ValueError("link_pool is too small for the tunnel inventory")
        slot = zlib.crc32(tunnel_id.encode("utf-8")) % link_count
        for _ in range(link_count):
            if slot not in used_link_slots:break
            slot = (slot + 1) % link_count
        else:raise ValueError("link_pool is too small for the tunnel inventory")
        used_link_slots.add(slot)
        subnet = ipaddress.IPv4Network((int(link_network.network_address) + slot * 2, 31))
        suffix = format(zlib.crc32(tunnel_id.encode("utf-8")) & 0xffffff, "06x")
        link_id = "link-" + suffix
        if wireguard_only:
            if_id = None
            iface_name = "amw" + hashlib.sha256(link_id.encode("utf-8")).hexdigest()[:8]
        else:
            if_id = int.from_bytes(hashlib.sha256(tunnel_id.encode("utf-8")).digest()[:4], "big") or 1
            if if_id in used_if_ids:
                raise ValueError("deterministic XFRM interface ID collision; rename a tunnel ID")
            used_if_ids.add(if_id)
            iface_name = "ipsec" + format(if_id, "x")
        backend = "WireGuard" if wireguard_only else "XFRM"
        if iface_name in used_link_ids:
            raise ValueError(f"deterministic {backend} interface name collision; rename a tunnel ID")
        if iface_name in used_interfaces[a] or iface_name in used_interfaces[b]:
            raise ValueError(f"planned {backend} interface {iface_name} already exists; choose another tunnel ID or remove the conflicting interface")
        used_link_ids.add(iface_name)
        addresses = list(subnet)
        link_underlay = {}
        for node, endpoint in ((a, left), (b, right)):
            link_underlay[node] = {"endpoint": endpoint["peer"], "source": endpoint["local"],
                                   "tunnel_id": tunnel_id, "transport": endpoint["transport"]}
            if not wireguard_only and endpoint["transport"] in IPSEC_TUNNEL_TRANSPORTS:
                link_underlay[node]["ike_source"] = endpoint["ike_source"]
                link_underlay[node]["ike_endpoint"] = endpoint["ike_endpoint"]
        is_up = bool(left["up"] and right["up"])
        if not is_up:
            blockers.append({"tunnel": tunnel_id, "reason": "tunnel is not both active and reachable; retained as a down edge"})
        links.append({"id": link_id, "a": a, "b": b,
            "interface_a": iface_name, "interface_b": iface_name,
            "local_a": str(addresses[0]), "peer_a": str(addresses[1]),
            "local_b": str(addresses[1]), "peer_b": str(addresses[0]),
            "if_id": if_id,
            "cost": 100, "up": is_up,
            "underlay": link_underlay})

    excluded_nodes = []
    if wireguard_only and skip_isolated:
        # Membership derives from paired, healthy underlays only. Do not
        # choose one non-trivial component over another behind the operator.
        participating = {edge[end] for edge in links if edge["up"] for end in ("a", "b")}
        excluded_nodes = sorted(server_ids - participating)
        if participating:
            nodes = [node for node in nodes if node["id"] in participating]
            links = [edge for edge in links if {edge["a"],edge["b"]} <= participating]
    plan = routed_mesh_plan(nodes, links, max_paths=max_paths)
    if mesh_address_book is not None:
        plan["mesh_address_book"] = candidate_book
    plan["source"] = "live-inventory"
    plan["address_pools"] = {name: str(pool) for name, pool in pools.items()}
    plan["warnings"] = blockers
    plan["eligible_tunnel_count"] = len(links)
    if wireguard_only and skip_isolated:
        plan["excluded_nodes"] = excluded_nodes
    underlay_by_id={link["id"]:link["underlay"] for link in links}
    for link in plan["links"]:link["underlay"]=underlay_by_id[link["id"]]
    return plan


def replan_mesh_routes(plan: dict) -> dict:
    """Recompute routes after a planned XFRM link fails activation."""
    inputs = []
    for edge in plan["links"]:
        a, b = edge["a"], edge["b"]
        inputs.append({**edge, "interface_a": edge["interfaces"][a],
                       "interface_b": edge["interfaces"][b],
                       "local_a": edge["locals"][a], "local_b": edge["locals"][b],
                       "peer_a": edge["peers"][a], "peer_b": edge["peers"][b]})
    by_id = {edge["id"]: edge for edge in plan["links"]}
    fresh = routed_mesh_plan([{"id": node["id"], "mesh_ip": node["mesh_ip"]}
                              for node in plan["nodes"]], inputs, plan.get("max_paths", 16))
    for edge in fresh["links"]:
        previous = by_id[edge["id"]]
        if "underlay" in previous:
            edge["underlay"] = previous["underlay"]
    return {**plan, **fresh}
