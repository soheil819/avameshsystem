"""Small response builders for routed Mesh status views."""
from __future__ import annotations


def empty_routed_mesh_status(plan: dict) -> dict:
    """Represent a fully removed Mesh as empty instead of showing a desired plan as routes."""
    return {
        "ok": True,
        "installed": False,
        "applied": False,
        "ready": bool(plan.get("ready")),
        "nodes": [],
        "links": [],
        "node_count": 0,
        "link_count": 0,
        "active_link_count": 0,
        "route_count": 0,
        "address_pools": plan.get("address_pools", {}),
        "stale_profiles": [],
        "warnings": plan.get("warnings", []),
        "notices": plan.get("notices", []),
    }
