"""Safely order and verify full routed Mesh profile deletion."""
from __future__ import annotations

from collections.abc import Callable, Iterable
import re


_VERSION_PHASES = (
    "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
    "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi", "rho",
    "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
)


def supports_orphan_route_cleanup(version: object) -> bool:
    """Return whether a remote manager can safely delete orphaned Mesh routes."""
    value = str(version or "")
    phase = re.fullmatch(r"([a-z]+)\.(\d{2})", value)
    if phase and phase.group(1) in _VERSION_PHASES:
        return (_VERSION_PHASES.index(phase.group(1)), int(phase.group(2))) >= (1, 6)
    stable = re.fullmatch(r"\d+(?:\.\d+){2,3}", value)
    return bool(stable)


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
    progress: Callable[[str], None] | None = None,
) -> dict:
    """Delete Mesh profiles in global phases and verify no profile remains.

    Callback boundaries keep SSH, systemd, and profile storage outside this
    module. Failures are collected while cleanup continues on every node.
    """
    nodes = tuple(dict.fromkeys(server_ids))
    def report(phase: str) -> None:
        if progress is not None:
            progress(phase)

    initial = {}
    for node in nodes:
        report(f"mesh.delete.phase.list_profiles:{node}")
        initial[node] = _mesh_profile_ids(list_profiles(node))
    deleted: list[dict[str, str]] = []
    errors: list[dict[str, str]] = []
    phases = cleanup_phases(profile for rows in initial.values() for profile in rows)
    for phase in phases:
        for node in nodes:
            for profile in phase:
                if profile not in initial[node]:
                    continue
                report(f"mesh.delete.phase.delete_profile:{node}:{profile}")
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
            report(f"mesh.delete.phase.verify_server:{node}")
            remaining.extend({"server": node, "id": profile}
                             for profile in _mesh_profile_ids(list_profiles(node)))
        except Exception as error:
            verify_errors.append({"server": node, "error": str(error)[-400:]})
    errors.extend(verify_errors)
    return {"ok": not errors and not remaining, "deleted_profiles": deleted,
            "remaining_profiles": remaining, "errors": errors}
