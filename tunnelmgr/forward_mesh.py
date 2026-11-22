"""Resolve Mesh target identities without gating forwarding on Mesh health."""
from __future__ import annotations

import ipaddress


def mesh_address_nodes(status: dict) -> dict[str, dict]:
    """Map known node IDs to Mesh IPs; listener routing is checked separately."""
    if not isinstance(status, dict):
        raise ValueError('فهرست IPهای Mesh هنوز در دسترس نیست؛ وضعیت Mesh را یک بار بازخوانی کن')
    nodes = status.get('nodes')
    if not isinstance(nodes, list) or not nodes:
        raise ValueError('فهرست IPهای Mesh هنوز در دسترس نیست؛ وضعیت Mesh را یک بار بازخوانی کن')
    result = {}
    for node in nodes:
        if not isinstance(node, dict):
            continue
        ident, address = node.get('id'), node.get('mesh_ip')
        try:
            mesh_ip = ipaddress.ip_address(address)
        except (TypeError, ValueError):
            continue
        if isinstance(ident, str) and mesh_ip.is_private:
            result[ident] = {**node, 'mesh_ip': str(mesh_ip)}
    if not result:
        raise ValueError('فهرست IPهای خصوصی Mesh خالی است؛ وضعیت Mesh را یک بار بازخوانی کن')
    return result
