"""Fast validation helpers for HAProxy destinations on the routed Mesh."""
from __future__ import annotations

import time


def usable_mesh_nodes(status: dict, checked_at: float, *, now: float | None = None,
                      max_age: int = 120) -> dict[str, dict]:
    """Return Mesh targets from a recent successful status snapshot."""
    current = time.time() if now is None else now
    if not checked_at or current - checked_at > max_age:
        raise ValueError('وضعیت Mesh تازه نیست؛ ابتدا وضعیت Mesh را بازخوانی کن و دوباره تلاش کن')
    if not isinstance(status, dict) or not status.get('ready') or not status.get('applied'):
        raise ValueError('Mesh آماده یا متصل نیست؛ وضعیت Mesh را بررسی کن')
    nodes = status.get('nodes')
    if not isinstance(nodes, list) or not nodes:
        raise ValueError('فهرست گره‌های Mesh معتبر نیست؛ وضعیت Mesh را بازخوانی کن')
    result = {}
    for node in nodes:
        if not isinstance(node, dict):
            continue
        ident, address = node.get('id'), node.get('mesh_ip')
        try:
            routes = int(node.get('routes') or 0)
        except (TypeError, ValueError):
            routes = 0
        if (isinstance(ident, str) and isinstance(address, str) and routes > 0
                and node.get('active') is True and node.get('configured') is True):
            result[ident] = node
    if not result:
        raise ValueError('هیچ گرهٔ فعال و قابل‌دسترسی در Mesh پیدا نشد')
    return result
