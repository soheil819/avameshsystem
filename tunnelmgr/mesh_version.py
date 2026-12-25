"""Version comparison for deciding whether a remote Mesh manager needs sync."""
from __future__ import annotations

import re
import os

_PHASES = (
    "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
    "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi", "rho",
    "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
)


def _key(value: object) -> tuple[int, ...] | None:
    text = str(value or "")
    phase = re.fullmatch(r"([a-z]+)\.(\d{2})", text)
    if phase and phase.group(1) in _PHASES:
        return (1, _PHASES.index(phase.group(1)), int(phase.group(2)))
    stable = re.fullmatch(r"\d+(?:\.\d+){2,3}", text)
    if stable:
        return (0, *(int(part) for part in text.split(".")))
    return None


def needs_update(installed: object, target: object) -> bool:
    """Return true for a missing/older remote version, never for a newer one."""
    installed_key, target_key = _key(installed), _key(target)
    if target_key is None:
        raise ValueError("target Mesh manager version is invalid")
    reference = installed_key is None or installed_key < target_key
    if os.environ.get("AVAMESH_GO_READONLY_SHADOW") == "1":
        from native_readonly import compare
        # The comparison cannot authorize an upgrade on its own. Preserve
        # reference semantics for unusual Python objects and version strings.
        values = (installed or "", target or "")
        if all(isinstance(value, str) and value.isascii() and len(value) <= 256
               and "\x00" not in value for value in values):
            return compare(reference, "version-compare", arguments=values)
    return reference
