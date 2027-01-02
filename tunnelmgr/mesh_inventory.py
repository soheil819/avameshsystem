"""Pure inventory helpers for routed Mesh pool selection.

Legacy WireGuard Mesh addresses remain occupied while a replacement backend is
previewed. New XFRM/BIRD resources are excluded from collision checks so an
already configured plan stays stable across previews.
"""
from __future__ import annotations

import ipaddress
from collections.abc import Iterable, Mapping


LINK_POOL_CANDIDATES = tuple(
    [f"172.{octet}.0.0/16" for octet in range(31, 15, -1)]
    + [f"10.{octet}.0.0/16" for octet in range(255, 239, -1)]
    + [f"192.168.{octet}.0/24" for octet in range(254, 239, -1)]
)
MESH_POOL_CANDIDATES = tuple(
    [f"10.{octet}.0.0/16" for octet in range(253, 239, -1)]
    + [f"172.{octet}.0.0/16" for octet in range(31, 15, -1)]
    + [f"192.168.{octet}.0/24" for octet in range(254, 239, -1)]
)


def _network(value: object) -> ipaddress.IPv4Network | None:
    try:
        result = ipaddress.IPv4Network(str(value), strict=False)
    except (TypeError, ValueError):
        return None
    return result


def managed_mesh_resources(profiles: Mapping[str, Mapping[str, object]], *,
                           wireguard_only: bool = False) -> dict[str, set]:
    """Separate replaceable Mesh resources from legacy Mesh allocations."""
    result: dict[str, set] = {
        "interfaces": set(), "udp_ports": set(),
        "owned_networks": set(), "legacy_networks": set(),
        "link_pools": set(), "mesh_pools": set(), "static_networks": set(),
        "static_mesh_pools": set(), "static_link_pools": set(),
    }
    if wireguard_only:
        from mesh_wg_profile import validate as validate_link
        from mesh_wg_route_profile import validate as validate_lease

        address = profiles.get("rmesh-wg-route-address")
        selector = profiles.get("rmesh-wg-route-select")
        if address is not None and selector is not None:
            validate_lease(address, "rmesh-wg-route-address")
            validate_lease(selector, "rmesh-wg-route-select")
            if address != {**selector, "kind": "mesh-wg-route-address"}:
                raise ValueError("Installed Mesh address and selector do not match")
            if not address.get("borrowed"):
                manifest = address["manifest"]
                pool = _network(manifest["pool"])
                result["static_mesh_pools"].add(str(pool))
                result["static_networks"].update({
                    pool, _network(manifest["source"]),
                    *(_network(row["prefix"]) for row in manifest["routes"]),
                })
        for ident, config in profiles.items():
            if not ident.startswith("rmesh-wg-") or config.get("kind") != "mesh-wireguard":
                continue
            validate_link(config, ident)
            left = ipaddress.IPv4Interface(config["inner_local"])
            right = ipaddress.IPv4Interface(config["inner_peer"])
            result["static_networks"].update({left.network, _network(left.ip), _network(right.ip)})
            result["static_link_pools"].update(candidate for candidate in LINK_POOL_CANDIDATES
                if left.network.subnet_of(ipaddress.IPv4Network(candidate)))
            result["udp_ports"].add(config["listen_port"])
    for profile_id, config in profiles.items():
        if not profile_id.startswith("rmesh-") or not isinstance(config, Mapping):
            continue
        kind = config.get("kind")
        interface = config.get("interface")
        if isinstance(interface, str) and interface:
            result["interfaces"].add(interface)

        if kind == "wireguard":
            try:
                local = ipaddress.IPv4Interface(str(config["inner_local"]))
                peer = ipaddress.IPv4Interface(str(config["inner_peer"]))
                result["legacy_networks"].update({
                    local.network,
                    ipaddress.IPv4Network(f"{local.ip}/32"),
                    ipaddress.IPv4Network(f"{peer.ip}/32"),
                })
                result["udp_ports"].add(int(config["listen_port"]))
            except (KeyError, TypeError, ValueError):
                raise ValueError(f"Legacy Mesh WireGuard profile {profile_id} has invalid addresses")
            continue

        if kind == "ipsec-xfrm":
            try:
                local = ipaddress.IPv4Interface(str(config["inner_local"]))
                peer = ipaddress.IPv4Interface(str(config["inner_peer"]))
                if local.network.prefixlen != 31 or peer.network != local.network:
                    raise ValueError
                result["owned_networks"].update({
                    local.network,
                    ipaddress.IPv4Network(f"{local.ip}/32"),
                    ipaddress.IPv4Network(f"{peer.ip}/32"),
                })
                result["link_pools"].add(str(ipaddress.IPv4Network(f"{local.ip}/16", strict=False)))
            except (KeyError, TypeError, ValueError):
                raise ValueError(f"Mesh XFRM profile {profile_id} has invalid addresses")
            continue

        if kind == "mesh-bgp":
            pool = _network(config.get("mesh_pool"))
            if pool is None:
                raise ValueError(f"Mesh BGP profile {profile_id} has an invalid address pool")
            result["owned_networks"].add(pool)
            result["mesh_pools"].add(str(pool))
            continue

        if kind == "routes":
            raw_routes = config.get("routes", [])
            if not isinstance(raw_routes, list):
                raise ValueError(f"Mesh route profile {profile_id} has invalid routes")
            # New BGP-backed profiles have no static routes and require the
            # dedicated rmesh-ipsec-* links. Legacy route profiles keep their
            # assigned prefixes occupied until the user removes the old Mesh.
            is_new_backend = (not raw_routes and isinstance(config.get("requires"), list)
                             and bool(config.get("requires"))
                             and all(str(item).startswith("rmesh-ipsec-")
                                     for item in config.get("requires", [])))
            target = result["owned_networks"] if is_new_backend else result["legacy_networks"]
            mesh_ip = _network(f"{config.get('mesh_ip', '')}/32")
            mesh_pool = _network(config.get("mesh_pool"))
            if mesh_ip is not None:
                target.add(mesh_ip)
            if mesh_pool is not None:
                target.add(mesh_pool)
                if is_new_backend:
                    result["mesh_pools"].add(str(mesh_pool))
            for route in raw_routes:
                prefix = _network(route.get("prefix")) if isinstance(route, Mapping) else None
                if prefix is not None:
                    target.add(prefix)

    return result


def filter_owned_mesh_resources(snapshot: Mapping[str, object], resources: Mapping[str, set]) -> dict:
    """Return a snapshot without new-backend Mesh resources.

    Legacy WireGuard and static-route networks deliberately remain in the
    collision set, even though their interfaces/ports are owned by Mesh.
    """
    result = dict(snapshot)
    interfaces = set(resources.get("interfaces", set()))
    networks = []
    owned = [net for raw in resources.get("owned_networks", set())
             if (net := _network(raw)) is not None]
    static_owned = set(resources.get("static_networks", set()))
    legacy = resources.get("legacy_networks", set())
    for raw in snapshot.get("networks", []) if isinstance(snapshot.get("networks"), list) else []:
        network = _network(raw)
        # A flat inventory cannot prove ownership of every subnet contained
        # by a pool. Only subtract exact installed static resources; a foreign
        # overlapping network or a matching legacy reservation still blocks.
        if network is not None and network in static_owned and not any(
                network.overlaps(item) for item in legacy):
            continue
        if network is None or not any(network.overlaps(item) for item in owned):
            networks.append(raw)
    result["networks"] = networks
    if isinstance(snapshot.get("interfaces"), list):
        result["interfaces"] = [name for name in snapshot["interfaces"] if name not in interfaces]
    if isinstance(snapshot.get("udp_ports"), list):
        result["udp_ports"] = [port for port in snapshot["udp_ports"]
                                if port not in resources.get("udp_ports", set())]
    return result


def choose_private_pool(snapshots: Mapping[str, Mapping[str, object]], *,
                        preferred: Iterable[str] = (), candidates: Iterable[str],
                        unavailable: Iterable[str] = ()) -> str:
    """Choose the first RFC1918 candidate that overlaps no inventoried network."""
    occupied: list[ipaddress.IPv4Network] = []
    for snapshot in snapshots.values():
        rows = snapshot.get("networks", [])
        if not isinstance(rows, list):
            continue
        occupied.extend(network for raw in rows if (network := _network(raw)) is not None)
    blocked = {_network(value) for value in unavailable}
    blocked.discard(None)
    ordered = list(dict.fromkeys([*preferred, *candidates]))
    for raw in ordered:
        candidate = _network(raw)
        if candidate is None or candidate.prefixlen > 24:
            continue
        if not any(candidate.subnet_of(private) for private in (
            ipaddress.IPv4Network("10.0.0.0/8"),
            ipaddress.IPv4Network("172.16.0.0/12"),
            ipaddress.IPv4Network("192.168.0.0/16"),
        )):
            continue
        if any(candidate.overlaps(network) for network in occupied) or any(
                candidate.overlaps(network) for network in blocked):
            continue
        return str(candidate)
    raise ValueError("No unused private address pool is available for routed Mesh; specify an unused pool explicitly")
