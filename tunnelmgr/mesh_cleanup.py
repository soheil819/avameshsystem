"""Safely order and verify full routed Mesh profile deletion."""
from __future__ import annotations

from collections.abc import Callable, Iterable


def _mesh_profile_ids(profile_ids: Iterable[str]) -> list[str]:
    return sorted({item for item in profile_ids
                   if isinstance(item, str) and item.startswith("rmesh-")})


def cleanup_phases(profile_ids: Iterable[str]) -> tuple[tuple[str, ...], ...]:
    """Withdraw BGP first, remove overlay routes next, then remove all links."""
    ids = _mesh_profile_ids(profile_ids)
    bgp = tuple(item for item in ids if item == "rmesh-bgp")
    routes = tuple(item for item in ids if item == "rmesh-routes")
    links = tuple(item for item in ids if item not in {"rmesh-bgp", "rmesh-routes"})
    return tuple(phase for phase in (bgp, routes, links) if phase)


def delete_mesh_profiles(
    server_ids: Iterable[str],
    list_profiles: Callable[[str], Iterable[str]],
    delete_profile: Callable[[str, str], object],
) -> dict:
    """Delete Mesh profiles in global phases and verify no profile remains.

    Callback boundaries keep SSH, systemd, and profile storage outside this
    module. Failures are collected while cleanup continues on every node.
    """
    nodes = tuple(dict.fromkeys(server_ids))
    initial = {node: _mesh_profile_ids(list_profiles(node)) for node in nodes}
    deleted: list[dict[str, str]] = []
    errors: list[dict[str, str]] = []
    phases = cleanup_phases(profile for rows in initial.values() for profile in rows)
    for phase in phases:
        for node in nodes:
            for profile in phase:
                if profile not in initial[node]:
                    continue
                try:
                    delete_profile(node, profile)
                    deleted.append({"server": node, "id": profile})
                except Exception as error:
                    errors.append({"server": node, "id": profile,
                                   "error": str(error)[-400:]})

    remaining: list[dict[str, str]] = []
    verify_errors: list[dict[str, str]] = []
    for node in nodes:
        try:
            remaining.extend({"server": node, "id": profile}
                             for profile in _mesh_profile_ids(list_profiles(node)))
        except Exception as error:
            verify_errors.append({"server": node, "error": str(error)[-400:]})
    errors.extend(verify_errors)
    return {"ok": not errors and not remaining, "deleted_profiles": deleted,
            "remaining_profiles": remaining, "errors": errors}
