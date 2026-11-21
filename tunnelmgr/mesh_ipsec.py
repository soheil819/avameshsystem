"""Pure helpers for generating route-based strongSwan Mesh profiles.

This module only validates values and renders ``swanctl.conf`` text.  It does
not write files, create XFRM interfaces, install routes, or control services.

The CHILD_SA uses IPv4 0/0 traffic selectors and a non-zero XFRM interface ID.
Per strongSwan's route-based VPN documentation, the matching XFRM interface
must exist and traffic must be routed through it by a separate controller.
Because ``if_id_out`` is set, strongSwan does not install the route itself.

Supported Linux deployments need XFRM interface support (Linux >= 4.19 and
iproute2 >= 5.1).  The caller must allocate ``if_id`` uniquely on each host,
assign the returned ``interface_name`` and ``local_inner`` address, install
routes for Mesh prefixes through that interface, and preserve an underlay
route for ``remote_underlay``.

Config syntax follows the official references:
- https://docs.strongswan.org/docs/latest/features/routeBasedVpn.html
- https://docs.strongswan.org/docs/latest/swanctl/swanctlConf.html
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import ipaddress
import re
import secrets
from collections.abc import Iterable


_NODE_ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}\Z")
_PSK = re.compile(r"0x[0-9a-fA-F]{64}\Z")
_MAX_IF_ID = (1 << 32) - 1


class MeshIpsecConfigError(ValueError):
    """Raised when an input cannot safely form a Mesh IPsec profile."""


@dataclass(frozen=True)
class MeshIpsecProfile:
    """Rendered local endpoint profile and its local XFRM metadata.

    ``swanctl_conf`` contains the IKE PSK and must be handled as a secret.
    Its matching peer profile must be generated with the same PSK and with
    local/remote node, underlay, and inner values reversed.
    """

    connection_name: str
    child_name: str
    secret_name: str
    interface_name: str
    if_id: int
    local_node: str
    remote_node: str
    local_underlay: str
    remote_underlay: str
    local_inner: str
    remote_inner: str
    swanctl_conf: str


def _node_id(value: object, field: str) -> str:
    if not isinstance(value, str) or not _NODE_ID.fullmatch(value):
        raise MeshIpsecConfigError(
            f"{field} must match {_NODE_ID.pattern!r}"
        )
    return value


def _ipv4_unicast(value: object, field: str) -> ipaddress.IPv4Address:
    try:
        address = ipaddress.IPv4Address(value)
    except (ipaddress.AddressValueError, TypeError) as exc:
        raise MeshIpsecConfigError(f"{field} must be an IPv4 address") from exc
    if address.is_unspecified or address.is_multicast or address.is_loopback or address.is_link_local:
        raise MeshIpsecConfigError(f"{field} must be a usable unicast IPv4 address")
    return address


def _inner_host(value: object, field: str) -> ipaddress.IPv4Interface:
    try:
        interface = ipaddress.IPv4Interface(value)
    except (ipaddress.AddressValueError, TypeError) as exc:
        raise MeshIpsecConfigError(f"{field} must be an IPv4 interface address") from exc
    if interface.network.prefixlen != 31:
        raise MeshIpsecConfigError(f"{field} must use a /31 prefix")
    return interface


def _normalize_psk(value: object, field: str = "psk") -> str:
    if not isinstance(value, str) or not _PSK.fullmatch(value):
        raise MeshIpsecConfigError(
            f"{field} must be a 256-bit key written as 0x followed by 64 hex digits"
        )
    return "0x" + value[2:].lower()


def _psk_collection(values: Iterable[str], field: str) -> set[str]:
    if isinstance(values, (str, bytes)):
        raise MeshIpsecConfigError(f"{field} must be an iterable of PSK strings")
    try:
        rows = list(values)
    except TypeError as exc:
        raise MeshIpsecConfigError(f"{field} must be an iterable of PSK strings") from exc
    return {_normalize_psk(value, field) for value in rows}


def generate_mesh_psk(existing_psks: Iterable[str] = ()) -> str:
    """Return a fresh random 256-bit PSK in swanctl's hex-secret format.

    Pass previously allocated PSKs to prevent reuse within the caller's Mesh.
    PSK generation uses the OS cryptographic random source; no state is saved.
    """
    existing = _psk_collection(existing_psks, "existing_psks")
    while True:
        candidate = "0x" + secrets.token_hex(32)
        if candidate not in existing:
            return candidate


def _safe_names(local_node: str, remote_node: str, if_id: int) -> tuple[str, str, str, str]:
    left, right = sorted((local_node, remote_node))
    identity = f"{left}\0{right}\0{if_id}".encode("ascii")
    suffix = hashlib.sha256(identity).hexdigest()[:12]
    # Bound names while keeping them symmetric on both ends of the same link.
    connection_name = f"mesh_{left[:16]}_{right[:16]}_{if_id:08x}_{suffix}"
    child_name = f"child_{if_id:08x}_{suffix}"
    secret_name = f"ike_{suffix}_{if_id:08x}"
    interface_name = f"ipsec{if_id:x}"
    # Linux IFNAMSIZ includes the terminating NUL byte.
    if len(interface_name.encode("ascii")) > 15:
        raise MeshIpsecConfigError("generated XFRM interface name exceeds Linux's 15-byte limit")
    return connection_name, child_name, secret_name, interface_name


def render_mesh_ipsec_profile(
    *,
    local_node: str,
    remote_node: str,
    local_underlay: str,
    remote_underlay: str,
    local_inner: str,
    remote_inner: str,
    if_id: int,
    psk: str,
    force_udp_encapsulation: bool = True,
    existing_psks: Iterable[str] = (),
) -> MeshIpsecProfile:
    """Validate one endpoint of an IKEv2/XFRM Mesh link and render config.

    Inputs are the underlay addresses reachable through the existing network,
    one address from each end of the same point-to-point /31, a nonzero local
    XFRM interface ID, and a unique random PSK.  The caller should generate a
    PSK with :func:`generate_mesh_psk` and pass other allocated Mesh PSKs as
    ``existing_psks``.  Peer-endpoint interface IDs may differ; each must be
    unique among XFRM interfaces on that endpoint.
    """
    local_node = _node_id(local_node, "local_node")
    remote_node = _node_id(remote_node, "remote_node")
    if local_node == remote_node:
        raise MeshIpsecConfigError("local_node and remote_node must be different")

    local_outer = _ipv4_unicast(local_underlay, "local_underlay")
    remote_outer = _ipv4_unicast(remote_underlay, "remote_underlay")
    if local_outer == remote_outer:
        raise MeshIpsecConfigError("local_underlay and remote_underlay must differ")

    local_host = _inner_host(local_inner, "local_inner")
    remote_host = _inner_host(remote_inner, "remote_inner")
    if local_host.network != remote_host.network:
        raise MeshIpsecConfigError("local_inner and remote_inner must belong to the same /31")
    if local_host.ip == remote_host.ip:
        raise MeshIpsecConfigError("local_inner and remote_inner must be different hosts")
    if local_outer in local_host.network or remote_outer in local_host.network:
        raise MeshIpsecConfigError("the inner /31 must not overlap either underlay address")

    if type(if_id) is not int or not 1 <= if_id <= _MAX_IF_ID:
        raise MeshIpsecConfigError("if_id must be a nonzero unsigned 32-bit integer")
    if type(force_udp_encapsulation) is not bool:
        raise MeshIpsecConfigError("force_udp_encapsulation must be a boolean")

    psk = _normalize_psk(psk)
    used = _psk_collection(existing_psks, "existing_psks")
    if psk in used:
        raise MeshIpsecConfigError("psk is already assigned to another Mesh link")

    connection_name, child_name, secret_name, interface_name = _safe_names(
        local_node, remote_node, if_id
    )
    local_id = f"mesh-{local_node}.internal"
    remote_id = f"mesh-{remote_node}.internal"
    encap = "        encap = yes\n" if force_udp_encapsulation else ""

    # 0/0 selectors are safe here because the CHILD_SA is bound to a nonzero
    # XFRM if_id. Only traffic routed through the matching XFRM interface uses
    # this SA; the caller installs only the intended Mesh routes there.
    swanctl_conf = f"""connections {{
    {connection_name} {{
        version = 2
        local_addrs = {local_outer}
        remote_addrs = {remote_outer}
{encap.rstrip()}
        proposals = aes256-sha256-modp2048
        mobike = no
        dpd_delay = 30s
        local {{
            auth = psk
            id = {local_id}
        }}
        remote {{
            auth = psk
            id = {remote_id}
        }}
        children {{
            {child_name} {{
                mode = tunnel
                local_ts = 0.0.0.0/0
                remote_ts = 0.0.0.0/0
                esp_proposals = aes256-sha256
                if_id_in = {if_id}
                if_id_out = {if_id}
                start_action = none
                dpd_action = restart
            }}
        }}
    }}
}}

secrets {{
    {secret_name} {{
        id-local = {local_id}
        id-remote = {remote_id}
        secret = {psk}
    }}
}}
"""

    return MeshIpsecProfile(
        connection_name=connection_name,
        child_name=child_name,
        secret_name=secret_name,
        interface_name=interface_name,
        if_id=if_id,
        local_node=local_node,
        remote_node=remote_node,
        local_underlay=str(local_outer),
        remote_underlay=str(remote_outer),
        local_inner=str(local_host),
        remote_inner=str(remote_host),
        swanctl_conf=swanctl_conf,
    )
