"""Underlay selection rules for routed Mesh IKE connections."""
from __future__ import annotations

import ipaddress
from collections.abc import Mapping


IPSEC_TUNNEL_TRANSPORTS = frozenset({"ipsec-ikev2", "ipsec-esp-udp", "esp"})


def mesh_ike_outer_endpoints(transport: object, metadata: Mapping[str, object]) -> tuple[str, str] | None:
    """Return the direct outer IPs for Mesh IKE over an existing IPsec tunnel.

    IKE sockets are excluded from the existing tunnel's XFRM policies, so a
    second IKE_SA cannot use that tunnel's inner selector addresses as its
    underlay. Use the original peer endpoints instead.
    """
    if transport not in IPSEC_TUNNEL_TRANSPORTS:
        return None
    try:
        local = ipaddress.IPv4Address(str(metadata.get("outer_local", "")))
        peer = ipaddress.IPv4Address(str(metadata.get("outer_peer", "")))
    except (ipaddress.AddressValueError, TypeError):
        return None
    if (local.is_unspecified or local.is_multicast or peer.is_unspecified
            or peer.is_multicast or local == peer):
        return None
    return str(local), str(peer)
