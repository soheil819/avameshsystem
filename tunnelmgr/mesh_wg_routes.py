"""Pure route compiler for the BGP-free WireGuard Mesh.

This module does not read host state or change routes. Callers must verify
each supplied adjacency and map the returned edge identities to owned links.
"""
from __future__ import annotations

import heapq
import ipaddress
import re

_ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}")
_MAX_NODES = 128
_MAX_EDGES = 4096


def _identifier(value):
    return isinstance(value, str) and _ID.fullmatch(value) is not None


def compile_next_hops(nodes, healthy_edges):
    """Return per-node, per-destination next hops on confirmed healthy edges.

    Each edge is (edge_id, left_node, right_node, positive_integer_cost).
    Unreachable destinations are omitted; the route writer must withdraw
    their owned routes, never fall back to normal/public routing.
    """
    nodes = tuple(nodes)
    if (not 2 <= len(nodes) <= _MAX_NODES
            or not all(_identifier(node) for node in nodes)
            or len(set(nodes)) != len(nodes)):
        raise ValueError("Invalid Mesh node inventory")
    nodes = tuple(sorted(nodes))
    adjacency = {node: [] for node in nodes}
    used = set()
    for pos, edge in enumerate(healthy_edges):
        if pos >= _MAX_EDGES or not isinstance(edge, (tuple, list)) or len(edge) != 4:
            raise ValueError("Invalid Mesh adjacency inventory")
        ident, left, right, cost = edge
        if (not all(_identifier(value) for value in (ident, left, right))
                or ident in used or left == right or left not in adjacency
                or right not in adjacency or type(cost) is not int
                or not 1 <= cost <= 1_000_000):
            raise ValueError("Invalid Mesh adjacency")
        used.add(ident)
        adjacency[left].append((cost, right, ident))
        adjacency[right].append((cost, left, ident))

    paths = {node: {} for node in nodes}
    for target in nodes:
        distance = {target: 0}
        queue = [(0, target)]
        while queue:
            rank, current = heapq.heappop(queue)
            if distance[current] != rank:
                continue
            for cost, peer, _ in adjacency[current]:
                candidate = rank + cost
                if peer not in distance or candidate < distance[peer]:
                    distance[peer] = candidate
                    heapq.heappush(queue, (candidate, peer))
        for node in nodes:
            if node == target or node not in distance:
                continue
            rank = distance[node]
            _, peer, edge = min((distance[neighbor], neighbor, ident)
                                for cost, neighbor, ident in adjacency[node]
                                if neighbor in distance and distance[neighbor] + cost == rank)
            paths[node][target] = {"next_node": peer, "edge": edge, "rank": rank}
    return paths


def transition_order(destination, old, new):
    """Return a loop-free order for replacing one destination's routes.

    Both dictionaries map origin node to next node; missing means withdraw.
    This planner proves loop freedom only, not uninterrupted forwarding.
    A controller must wait for each confirmed write before advancing. On an
    ambiguous acknowledgement it must re-read installed routes and replan.
    """
    if not _identifier(destination) or not isinstance(old, dict) or not isinstance(new, dict):
        raise ValueError("Invalid Mesh transition")
    nodes = {destination, *old, *new}
    for state in (old, new):
        if destination in state or not all(_identifier(n) for n in state.values()):
            raise ValueError("Invalid Mesh next hop")
        nodes.update(state.values())
    if len(nodes) > _MAX_NODES or not all(_identifier(n) for n in nodes):
        raise ValueError("Invalid Mesh transition node inventory")

    def loops(state, node):
        seen = set()
        while node in state:
            if node in seen:
                return True
            seen.add(node)
            node = state[node]
        return False

    if any(loops(state, node) for state in (old, new) for node in state):
        raise ValueError("Mesh transition inventory already contains a loop")
    current = dict(old)
    pending = {node for node in nodes if old.get(node) != new.get(node)}
    writes = []
    while pending:
        for node in sorted(pending):
            candidate = dict(current)
            if node in new:
                candidate[node] = new[node]
            else:
                candidate.pop(node, None)
            if not loops(candidate, node):
                current = candidate
                pending.remove(node)
                writes.append((node, new.get(node)))
                break
        else:
            raise ValueError("No loop-free Mesh route transition order")
    return writes


def route_manifest(local, node_ips, mesh_pool, routes, owned_links):
    """Bind the plan to verified, owned WireGuard endpoints on one node.

    `owned_links[edge_id]` supplies the exact remote node, interface and
    inside peer IP from the guarded link plan. The manifest contains no
    route writes; the installer must safely reserve its table and selector.
    """
    if (not _identifier(local) or not isinstance(node_ips, dict)
            or not 2 <= len(node_ips) <= _MAX_NODES
            or not all(_identifier(n) for n in node_ips) or local not in node_ips
            or not isinstance(routes, dict) or not isinstance(owned_links, dict)):
        raise ValueError("Invalid local Mesh route inventory")
    pool = ipaddress.IPv4Network(mesh_pool, strict=True)
    private_pools = tuple(ipaddress.IPv4Network(x) for x in
                          ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
    if not any(pool.subnet_of(p) for p in private_pools):
        raise ValueError("Mesh routes require a private address pool")
    addresses = {sid: ipaddress.IPv4Address(address) for sid, address in node_ips.items()}
    if (len(set(addresses.values())) != len(addresses)
            or any(a not in pool for a in addresses.values())):
        raise ValueError("Mesh addresses must be unique and inside the pool")

    rows = []
    for destination in sorted(routes):
        if destination not in addresses or destination == local:
            raise ValueError("Only remote Mesh host addresses are routable")
        row = routes[destination]
        if (not isinstance(row, dict) or set(row) != {"next_node","edge","rank"}
                or not _identifier(row["edge"]) or row["next_node"] not in addresses
                or row["next_node"] == local or type(row["rank"]) is not int or row["rank"] <= 0):
            raise ValueError("Invalid Mesh next hop")
        link = owned_links.get(row["edge"])
        if (not isinstance(link, dict) or set(link) != {"node","interface","peer_ip"}
                or link["node"] != row["next_node"] or not isinstance(link["interface"],str)
                or not re.fullmatch(r"amw[a-f0-9]{8}",link["interface"])):
            raise ValueError("Mesh route does not use a verified owned link")
        via = ipaddress.IPv4Address(link["peer_ip"])
        if via in pool or not any(via in p for p in private_pools):
            raise ValueError("Invalid inside WireGuard next-hop address")
        rows.append({"prefix":str(addresses[destination])+"/32","via":str(via),
                     "device":link["interface"],"edge":row["edge"]})
    return {"source":str(addresses[local]),"pool":str(pool),
            "terminal":"unreachable","routes":rows}
