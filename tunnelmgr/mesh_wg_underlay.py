"""Experimental, side-effect-free WireGuard underlay compiler.

An overlay datagram may leave only via a verified existing base device. It
gets a separate routing table with a terminal prohibit route. No tool here
creates, restarts or changes a base tunnel or calls strongSwan.
"""
from __future__ import annotations

from dataclasses import dataclass
import ipaddress
import re


_DEV = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}\Z")
_PRIVATE = tuple(ipaddress.IPv4Network(x) for x in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
# Restrict the first revision to L3 devices where a host route can be bound
# to a dedicated kernel tunnel interface. In particular, policy-only IPsec
# on lo is NOT equivalent to an isolated IKEv2 XFRM device.
_BASE_KIND = frozenset({"xfrm", "wireguard", "tun", "ipip", "gre", "sit", "vti"})
_L2TP_FIELDS = ("tunnel_id", "peer_tunnel_id", "session_id", "peer_session_id")
_OVERHEAD_V4 = 60


def _ip(value: str) -> str:
    ip = ipaddress.IPv4Address(value)
    if not any(ip in pool for pool in _PRIVATE):
        raise ValueError("Mesh UDP endpoints must be private base tunnel addresses")
    return str(ip)


@dataclass(frozen=True)
class Underlay:
    device: str
    local: str
    peer: str
    mtu: int


def l2tp_link_candidate(link):
    """Linux l2tp_eth can omit IFLA_INFO_KIND entirely."""
    kind=(link.get("linkinfo") or {}).get("info_kind")
    return kind in ("l2tp","l2tpeth") or (kind is None and link.get("link_type")=="ether")


def kernel_l2tp_session(rows, device, profile=None):
    """Accept only a unique live kernel pseudowire bound to the exact device."""
    if not isinstance(rows,list):
        return False
    matches=[row for row in rows if isinstance(row,dict) and row.get("interface")==device]
    if len(matches)!=1:
        return False
    row=matches[0]
    return all(type(row.get(field)) is int and 1<=row[field]<=4294967295 and
               (profile is None or row[field]==int(profile[field])) for field in _L2TP_FIELDS)


def verify_underlay(device: str, local: str, peer: str, *, link: dict,
                    address: dict, route: dict, l2tp_attested: bool = False) -> Underlay:
    """Validate fresh kernel link, address and route evidence before planning.

    The caller must additionally prove that the configured base tunnel owns
    the device and that both endpoints see each other through their device.
    No unbound fallback, route via a gateway or policy-only IPsec is accepted.
    """
    if not isinstance(device, str) or not _DEV.fullmatch(device) or device == "lo":
        raise ValueError("Mesh requires an explicit base tunnel device")
    local, peer = _ip(local), _ip(peer)
    info = link.get("linkinfo") or {}
    if (local == peer or link.get("ifname") != device
            or not (info.get("info_kind") in _BASE_KIND or
                    (l2tp_attested is True and l2tp_link_candidate(link)))
            or "UP" not in link.get("flags", [])):
        raise ValueError("Base tunnel is not an eligible live L3 device")
    if (address.get("ifname") != device
            or not any(a.get("local") == local and a.get("family") == "inet"
                       for a in address.get("addr_info", []))):
        raise ValueError("Base source address was not observed on its device")
    if (route.get("dev") != device or route.get("dst") not in (peer, peer + "/32")
            or route.get("type", "unicast") != "unicast"
            or route.get("gateway") or route.get("via") or route.get("nexthops")
            or (route.get("prefsrc") or route.get("src") or route.get("from")) != local):
        raise ValueError("Base peer route does not use the exact expected device and source")
    mtu = link.get("mtu")
    if type(mtu) is not int or not 640 <= mtu <= 65535:
        raise ValueError("Base link MTU is unavailable or too small")
    return Underlay(device, local, peer, mtu)


def overlay_mtu(local: Underlay, remote: Underlay) -> int:
    if (local.local, local.peer) != (remote.peer, remote.local):
        raise ValueError("Base tunnel endpoint addresses do not reverse-match")
    return min(1380, local.mtu - _OVERHEAD_V4, remote.mtu - _OVERHEAD_V4)


@dataclass(frozen=True)
class Policy:
    fwmark: int
    table: int
    priority: int
    install: tuple[tuple[str, ...], ...]
    remove: tuple[tuple[str, ...], ...]


def compile_policy(underlay: Underlay, slot: int) -> Policy:
    """Produce commands for a caller-reserved slot, without running any.

    The coordinator must serialize reservations and ensure no earlier rule
    can route this mark; it must verify the effective marked lookup before
    enabling WireGuard. Tear down the overlay device before removing policy.
    """
    if type(slot) is not int or not 1 <= slot <= 2048:
        raise ValueError("Mesh overlay policy slot must be in 1..2048")
    mark, table, priority = 0xA6A00000 + slot, 51000 + slot, 1000 + slot
    selector = ("pref", str(priority), "fwmark", f"{mark:#x}/0xffffffff",
                "lookup", str(table))
    deny = ("prohibit", "default", "table", str(table))
    peer = (underlay.peer + "/32", "table", str(table),
            "dev", underlay.device, "src", underlay.local, "scope", "link")
    return Policy(mark, table, priority, (
        ("route", "add", *deny),
        ("route", "add", *peer),
        ("rule", "add", *selector),
    ), (
        ("rule", "del", *selector),
        ("route", "del", *peer),
        ("route", "del", *deny),
    ))
