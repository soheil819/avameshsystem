"""Pure BIRD 2 BGP/BFD configuration renderer for an explicit Mesh plan.

This module validates input and returns text only. It does not inspect the
host, choose links or routes, write files, start services, or require root.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
import ipaddress
import hashlib
import re


PRIVATE_ASN_RANGES = (
    (64_512, 65_534),
    (4_200_000_000, 4_294_967_294),
)
RFC1918_NETWORKS = tuple(ipaddress.IPv4Network(value) for value in (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16",
))
IFNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{1,15}$")


class MeshBGPError(ValueError):
    """Invalid or unsafe explicit BIRD Mesh configuration input."""


def validate_private_asn(value: object, label: str = "ASN") -> int:
    """Validate an RFC 6996 private 16-bit or 32-bit ASN."""
    if not isinstance(value, int) or isinstance(value, bool):
        raise MeshBGPError(f"{label} must be an integer private ASN")
    if not any(low <= value <= high for low, high in PRIVATE_ASN_RANGES):
        raise MeshBGPError(f"{label} must be in 64512..65534 or 4200000000..4294967294")
    return value


def validate_router_id(value: object, label: str = "router_id") -> str:
    """Validate an IPv4 RFC1918 router ID and return its canonical form."""
    if not isinstance(value, str):
        raise MeshBGPError(f"{label} must be a private IPv4 address")
    try:
        address = ipaddress.ip_address(value)
    except ValueError as exc:
        raise MeshBGPError(f"invalid {label}: {value!r}") from exc
    if (not isinstance(address, ipaddress.IPv4Address)
            or address.is_unspecified or address.is_multicast
            or not any(address in network for network in RFC1918_NETWORKS)):
        raise MeshBGPError(f"{label} must be an RFC1918 unicast IPv4 address")
    return str(address)


def _parse_ipv4(value: object, label: str) -> ipaddress.IPv4Address:
    if not isinstance(value, str):
        raise MeshBGPError(f"{label} must be an IPv4 address")
    try:
        address = ipaddress.ip_address(value)
    except ValueError as exc:
        raise MeshBGPError(f"invalid {label}: {value!r}") from exc
    if (not isinstance(address, ipaddress.IPv4Address)
            or address.is_unspecified or address.is_multicast
            or address.is_loopback or address.is_link_local):
        raise MeshBGPError(f"{label} must be a usable unicast IPv4 address")
    return address


def _parse_mesh_prefixes(values: Sequence[str]) -> tuple[ipaddress.IPv4Network, ...]:
    if isinstance(values, (str, bytes)) or not isinstance(values, Sequence):
        raise MeshBGPError("mesh_prefixes must be a sequence of IPv4 prefixes")
    networks: set[ipaddress.IPv4Network] = set()
    for value in values:
        if not isinstance(value, str):
            raise MeshBGPError("mesh_prefixes entries must be strings")
        try:
            network = ipaddress.ip_network(value, strict=True)
        except ValueError as exc:
            raise MeshBGPError(f"invalid mesh prefix: {value!r}") from exc
        if (not isinstance(network, ipaddress.IPv4Network)
                or not any(network.subnet_of(private) for private in RFC1918_NETWORKS)):
            raise MeshBGPError(f"mesh prefix must be an RFC1918 IPv4 network: {value!r}")
        networks.add(network)
    if not networks:
        raise MeshBGPError("mesh_prefixes must not be empty")
    # Redundant entries (for example a pool and one host route inside it) are
    # valid. Collapse only when the resulting address union is identical.
    ordered = ipaddress.collapse_addresses(networks)
    return tuple(sorted(ordered, key=lambda item: (int(item.network_address), item.prefixlen)))


def _safe_interface(value: object, label: str) -> str:
    if not isinstance(value, str) or not IFNAME_RE.fullmatch(value):
        raise MeshBGPError(f"{label} must be a safe Linux interface name (1..15 characters)")
    return value


def _prefix_pattern(network: ipaddress.IPv4Network) -> str:
    # BIRD's '+' prefix-pattern suffix matches this prefix and its more-specifics.
    # /32 has no more-specific prefixes, so keep it exact.
    suffix = "+" if network.prefixlen < 32 else ""
    return f"{network}{suffix}"


def peer_protocol_name(peer: Mapping[str, object]) -> str:
    identity = f"{peer.get('peer_ip')}|{peer.get('interface')}".encode("ascii")
    return "ava_mesh_peer_" + hashlib.sha256(identity).hexdigest()[:12]


def _peer_rows(peers: Sequence[Mapping[str, object]], local_asn: int) -> list[dict[str, object]]:
    if isinstance(peers, (str, bytes)) or not isinstance(peers, Sequence):
        raise MeshBGPError("peers must be a sequence of peer mappings")
    rows = []
    seen_peer_ips: set[ipaddress.IPv4Address] = set()
    seen_links: set[tuple[ipaddress.IPv4Address, ipaddress.IPv4Address, str]] = set()
    for index, peer in enumerate(peers):
        if not isinstance(peer, Mapping):
            raise MeshBGPError(f"peers[{index}] must be a mapping")
        peer_asn = validate_private_asn(peer.get("asn"), f"peers[{index}].asn")
        local_ip = _parse_ipv4(peer.get("local_ip"), f"peers[{index}].local_ip")
        peer_ip = _parse_ipv4(peer.get("peer_ip"), f"peers[{index}].peer_ip")
        interface = _safe_interface(peer.get("interface"), f"peers[{index}].interface")
        if local_ip == peer_ip:
            raise MeshBGPError(f"peers[{index}] local_ip and peer_ip must differ")
        if peer_ip in seen_peer_ips:
            raise MeshBGPError(f"duplicate BGP peer address: {peer_ip}")
        if peer_asn == local_asn:
            raise MeshBGPError("Mesh eBGP peers must use a different ASN from the local node")
        link = (local_ip, peer_ip, interface)
        if link in seen_links:
            raise MeshBGPError(f"duplicate peer link: {peer_ip} on {interface}")
        seen_peer_ips.add(peer_ip)
        seen_links.add(link)
        rows.append({"asn": peer_asn, "local_ip": local_ip, "peer_ip": peer_ip,
                     "interface": interface})
    return sorted(rows, key=lambda item: (int(item["peer_ip"]), int(item["local_ip"]), str(item["interface"])))


def render_bird_config(
    node_asn: int,
    router_id: str,
    mesh_prefixes: Sequence[str],
    peers: Sequence[Mapping[str, object]],
    *,
    bfd_min_rx_ms: int = 300,
    bfd_min_tx_ms: int = 300,
    bfd_idle_tx_ms: int = 900,
    bfd_multiplier: int = 3,
) -> str:
    """Render BIRD 2 configuration for BGP/BFD using only explicit input.

    ``mesh_prefixes`` is the strict RFC1918 allowlist. Its entries and their
    more-specific prefixes are accepted for both BGP import and export; a
    /32 entry is exact. The caller remains responsible for supplying legitimate
    local routes to BIRD's routing table and for validating the config on-host.

    Each peer mapping must include ``asn``, ``local_ip``, ``peer_ip`` and
    ``interface``. These are not inferred or selected by this function.
    """
    node_asn = validate_private_asn(node_asn, "node_asn")
    router_id = validate_router_id(router_id)
    prefixes = _parse_mesh_prefixes(mesh_prefixes)
    peer_rows = _peer_rows(peers, node_asn)
    for label, value in (("bfd_min_rx_ms", bfd_min_rx_ms), ("bfd_min_tx_ms", bfd_min_tx_ms),
                         ("bfd_idle_tx_ms", bfd_idle_tx_ms)):
        if not isinstance(value, int) or isinstance(value, bool) or not 10 <= value <= 4_294_967:
            raise MeshBGPError(f"{label} must be between 10 and 4294967")
    if (not isinstance(bfd_multiplier, int) or isinstance(bfd_multiplier, bool)
            or not 1 <= bfd_multiplier <= 255):
        raise MeshBGPError("bfd_multiplier must be between 1 and 255")

    patterns = ", ".join(_prefix_pattern(network) for network in prefixes)
    lines = [
        "# Generated BIRD 2 BGP/BFD config; do not edit by hand.",
        f"router id {router_id};",
        "",
        "filter ava_mesh_import {",
        f"  if net ~ [ {patterns} ] then accept;",
        "  reject;",
        "}",
        "",
        "filter ava_mesh_export {",
        f"  if net ~ [ {patterns} ] then accept;",
        "  reject;",
        "}",
        "",
        "filter ava_mesh_kernel_import {",
        "  if krt_source = 186 then reject;",
        f"  if net ~ [ {patterns} ] then accept;",
        "  reject;",
        "}",
        "",
        "filter ava_mesh_kernel_export {",
        f"  if net ~ [ {patterns} ] then {{ krt_prefsrc = {router_id}; accept; }}",
        "  reject;",
        "}",
        "",
    ]
    interfaces = sorted({str(peer["interface"]) for peer in peer_rows})
    if peer_rows:
        lines.append("protocol bfd ava_mesh_bfd {")
        for interface in interfaces:
            lines.extend((
                f'  interface "{interface}" {{',
                f"    min rx interval {bfd_min_rx_ms} ms;",
                f"    min tx interval {bfd_min_tx_ms} ms;",
                f"    idle tx interval {bfd_idle_tx_ms} ms;",
                f"    multiplier {bfd_multiplier};",
                "  };",
            ))
        for peer in peer_rows:
            lines.append(f'  neighbor {peer["peer_ip"]} dev "{peer["interface"]}" local {peer["local_ip"]};')
        lines.extend(("}", ""))
    lines.extend((
        "protocol device ava_mesh_devices {",
        "  scan time 5;",
        "}",
        "",
        "protocol kernel ava_mesh_kernel {",
        "  learn;",
        "  merge paths on limit 16;",
        "  scan time 1;",
        "  ipv4 {",
        "    import filter ava_mesh_kernel_import;",
        "    export filter ava_mesh_kernel_export;",
        "  };",
        "}",
        "",
    ))
    for peer in peer_rows:
        protocol_name = peer_protocol_name(peer)
        lines.extend((
            f"protocol bgp {protocol_name} {{",
            f'  local {peer["local_ip"]} as {node_asn};',
            f'  neighbor {peer["peer_ip"]} as {peer["asn"]};',
            f'  interface "{peer["interface"]}";',
            "  direct;",
            "  bfd yes;",
            "  ipv4 {",
            "    import filter ava_mesh_import;",
            "    export filter ava_mesh_export;",
            "  };",
            "}",
            "",
        ))
    return "\n".join(lines)

