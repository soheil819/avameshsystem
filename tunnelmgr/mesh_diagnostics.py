"""Secret-free diagnostics for routed Mesh snapshot reads and final verification."""
from __future__ import annotations

import errno
import hashlib
import json
import re
from typing import Any

from mesh_failover import mesh_graph_connected

MESH_SNAPSHOT_MAX_RETRIES_PER_READ = 1
MESH_SNAPSHOT_MAX_RETRIES_PER_SNAPSHOT = 2
MESH_SNAPSHOT_RETRY_DELAY = 0.2
REMOTE_SNAPSHOT_ERR_PREFIX = "MESH_SNAPSHOT_ERR|"

_SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")
_TRANSIENT_ERRNOS = frozenset({
    errno.EINTR,
    errno.EAGAIN,
    errno.EWOULDBLOCK,
    errno.ECONNRESET,
    errno.EPIPE,
    errno.ECONNREFUSED,
})
_TRANSIENT_EXC_TYPES = (
    InterruptedError,
    BlockingIOError,
    ConnectionResetError,
    BrokenPipeError,
    ConnectionRefusedError,
)
_TRANSIENT_DETAIL_MARKERS = (
    "resource temporarily unavailable",
    "connection reset by peer",
    "broken pipe",
    "interrupted system call",
)
_EXPLICIT_STRUCTURAL_CODES = frozenset({
    "missing_inventory",
    "malformed_inventory",
    "missing_config",
    "malformed_config",
    "missing_status_reply",
    "malformed_status_reply",
    "status_not_ok",
    "missing_status_output",
    "malformed_status_output",
    "missing_active_state",
    "missing_ipsec_status",
    "malformed_ipsec_status",
    "missing_bgp_status",
    "malformed_bgp_status",
    "invalid_snapshot_response",
    "invalid_snapshot_entry",
})


class MeshSnapshotError(RuntimeError):
    """Fail-closed diagnostic error raised when Mesh profile/status state cannot be safely read."""

    def __init__(
        self,
        message: str,
        *,
        phase: str,
        node: str,
        profile: str,
        step: str,
        code: str,
        detail: str,
        attempts: int = 1,
    ) -> None:
        super().__init__(message)
        self.phase = phase
        self.node = node
        self.profile = profile
        self.step = step
        self.code = code
        self.detail = detail
        self.attempts = attempts


def safe_node_label(node_id: object) -> str:
    """Return a safe panel node identifier or a deterministic pseudonymous peer ID."""
    if isinstance(node_id, str) and _SAFE_ID.fullmatch(node_id):
        return node_id
    digest = hashlib.sha256(str(node_id).encode("utf-8", "replace")).hexdigest()[:8]
    return f"peer-{digest}"


def safe_profile_label(profile_id: object) -> str:
    """Return a safe profile identifier or a deterministic pseudonymous token."""
    if profile_id is None or profile_id == "":
        return "unknown"
    if isinstance(profile_id, str) and _SAFE_ID.fullmatch(profile_id):
        return profile_id
    digest = hashlib.sha256(str(profile_id).encode("utf-8", "replace")).hexdigest()[:8]
    return f"profile-{digest}"


def safe_phase_label(phase: object) -> str:
    """Return a bounded, safe phase label."""
    if isinstance(phase, str) and re.fullmatch(r"[a-z0-9._-]{1,80}", phase):
        return phase
    return "snapshot"


def is_transient_snapshot_read_error(
    exc: BaseException | None = None, detail: str = ""
) -> bool:
    """Return True only for fast-failing transient IPC/socket interruptions, never blind retries."""
    if exc is not None:
        if isinstance(exc, _TRANSIENT_EXC_TYPES):
            return True
        if isinstance(exc, OSError) and getattr(exc, "errno", None) in _TRANSIENT_ERRNOS:
            return True
        return False
    lowered = str(detail or "").lower()
    return any(marker in lowered for marker in _TRANSIENT_DETAIL_MARKERS)


SNAPSHOT_CATEGORY_MARKERS = (
    ("profile_missing", ("unknown profile or action",)),
    ("profile_unsupported", ("reserved network profile",)),
    ("permission_denied", ("peer not authorized", "permission denied", "errno 13", "permissionerror")),
    ("readonly_fs", ("read-only file system", "errno 30")),
    ("timeout", ("timed out", "time limit", "timeoutexpired", "timeouterror")),
    ("legacy_ipsec_runtime_unavailable", ("legacy avamesh ipsec is unavailable",
                                           "/usr/sbin/swanctl: error while loading shared libraries")),
    ("vici_unavailable", ("charon.vici", "vici socket")),
    ("systemd_error", ("systemctl", "dbus", "system has not been booted")),
    ("privd_unavailable", ("privd.sock", "connectionrefusederror", "connection refused",
                            "connectionreseterror", "connection reset", "brokenpipeerror", "broken pipe")),
    ("transient_ipc_error", ("resource temporarily unavailable", "eagain", "eintr",
                             "interruptederror", "blockingioerror", "interrupted system call")),
    ("ssh_error", ("ssh direct and registered jump routes failed", "ssh request",
                    "invalid response from remote tunnel manager")),
)
SNAPSHOT_SAFE_CODES = _EXPLICIT_STRUCTURAL_CODES | frozenset(
    code for code, _ in SNAPSHOT_CATEGORY_MARKERS
) | {"privileged_error", "snapshot_error"}


def classify_mesh_snapshot_error(
    detail: str, *, explicit_code: str | None = None, step: str = "status"
) -> str:
    """Map private helper text to a fixed public error code; never relay raw output."""
    if explicit_code in SNAPSHOT_SAFE_CODES - {"privileged_error", "snapshot_error"}:
        return explicit_code
    lowered = str(detail or "").lower()
    for code, markers in SNAPSHOT_CATEGORY_MARKERS:
        if any(marker in lowered for marker in markers):
            return code
    return "privileged_error" if explicit_code == "privileged_error" else "snapshot_error"


def parse_remote_snapshot_error(raw_message: str) -> dict[str, Any] | None:
    """Parse structured error payload emitted by remote inline mesh-profile-snapshot."""
    text = str(raw_message or "").strip()
    if text.startswith(REMOTE_SNAPSHOT_ERR_PREFIX):
        parts = text.split("|", 5)
        if len(parts) == 6:
            _, step, profile, code, attempts_raw, detail = parts
            try:
                attempts = max(1, int(attempts_raw))
            except ValueError:
                attempts = 1
            return {
                "step": step if step in ("list", "read", "status", "snapshot") else "snapshot",
                "profile": profile or "unknown",
                "explicit_code": code or None,
                "attempts": attempts,
                "detail": detail,
            }
    # Graceful extraction if an older unpatched remote raised the legacy generic message.
    if text.startswith("Could not safely read routed Mesh status "):
        return {
            "step": "status",
            "profile": text[len("Could not safely read routed Mesh status "):].strip(),
            "explicit_code": "privileged_error",
            "attempts": 1,
            "detail": "remote node returned legacy status error without detail",
        }
    if text.startswith("Could not safely read routed Mesh profile "):
        return {
            "step": "read",
            "profile": text[len("Could not safely read routed Mesh profile "):].strip(),
            "explicit_code": "privileged_error",
            "attempts": 1,
            "detail": "remote node returned legacy profile read error without detail",
        }
    if text == "Could not safely inspect routed Mesh profile inventory":
        return {
            "step": "list",
            "profile": "inventory",
            "explicit_code": "privileged_error",
            "attempts": 1,
            "detail": "remote node returned legacy inventory error without detail",
        }
    return None


def format_mesh_snapshot_error(
    *,
    phase: str,
    node_id: object,
    profile_id: object,
    step: str,
    detail: object,
    explicit_code: str | None = None,
    attempts: int = 1,
) -> MeshSnapshotError:
    """Construct a fail-closed MeshSnapshotError with safe node/profile/phase/code/detail."""
    safe_phase = safe_phase_label(phase)
    safe_node = safe_node_label(node_id)
    safe_profile = "inventory" if step == "list" else safe_profile_label(profile_id)
    raw_detail = "" if detail is None else str(detail)
    code = classify_mesh_snapshot_error(raw_detail, explicit_code=explicit_code, step=step)
    redacted = code.replace("_", " ")
    attempts_num = max(1, int(attempts))
    if step == "list":
        prefix = "Could not safely inspect routed Mesh profile inventory"
    elif step == "read":
        prefix = "Could not safely read routed Mesh profile"
    elif step == "status":
        prefix = "Could not safely read routed Mesh status"
    else:
        prefix = "Could not safely read routed Mesh snapshot"
    meta = f"phase={safe_phase} node={safe_node} profile={safe_profile} code={code}"
    if attempts_num > 1:
        meta += f" attempts={attempts_num}"
    message = f"{prefix} [{meta}]: {redacted}"
    return MeshSnapshotError(
        message,
        phase=safe_phase,
        node=safe_node,
        profile=safe_profile,
        step=step,
        code=code,
        detail=redacted,
        attempts=attempts_num,
    )


def parse_mesh_profile_status(
    config: object,
    status: object,
    *,
    node_id: object,
    profile_id: object,
    phase: str,
) -> dict[str, Any]:
    """Validate and parse a profile status reply, distinguishing malformed from inactive."""
    if not isinstance(config, dict) or not config:
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id=profile_id,
            step="read",
            explicit_code="malformed_config",
            detail="profile config entry is missing or not a JSON object",
        )
    if status is None:
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id=profile_id,
            step="status",
            explicit_code="missing_status_reply",
            detail="profile status reply is missing",
        )
    if not isinstance(status, dict):
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id=profile_id,
            step="status",
            explicit_code="malformed_status_reply",
            detail=f"profile status reply has unexpected type {type(status).__name__}",
        )
    if "error" in status:
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id=profile_id,
            step="status",
            explicit_code="privileged_error",
            detail=status.get("error") or "privileged status helper returned an empty error",
        )
    if "ok" in status and status.get("ok") is not True:
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id=profile_id,
            step="status",
            explicit_code="status_not_ok",
            detail=f"status reply reported ok={status.get('ok')!r}",
        )
    if "output" not in status or status.get("output") is None:
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id=profile_id,
            step="status",
            explicit_code="missing_status_output",
            detail="status reply is missing output field",
        )
    output = status.get("output")
    if not isinstance(output, str) or not output.strip():
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id=profile_id,
            step="status",
            explicit_code="malformed_status_output",
            detail="status reply output is empty or non-string",
        )

    active_state: str | None = None
    ipsec_raw: str | None = None
    bgp_raw: str | None = None
    for line in output.splitlines():
        if line.startswith("ActiveState="):
            value = line.split("=", 1)[1].strip()
            if value:
                active_state = value
        elif line.startswith("MESH_IPSEC_STATUS="):
            ipsec_raw = line.split("=", 1)[1].strip()
        elif line.startswith("MESH_BGP_STATUS="):
            bgp_raw = line.split("=", 1)[1].strip()

    if active_state is None:
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id=profile_id,
            step="status",
            explicit_code="missing_active_state",
            detail="status reply output is missing ActiveState field",
        )

    unit_active = active_state == "active"
    active = unit_active
    ipsec_state: dict[str, Any] | None = None
    bird: dict[str, Any] | None = None
    kind = config.get("kind")

    if kind == "ipsec-xfrm":
        if ipsec_raw is None:
            raise format_mesh_snapshot_error(
                phase=phase,
                node_id=node_id,
                profile_id=profile_id,
                step="status",
                explicit_code="missing_ipsec_status",
                detail="ipsec-xfrm status reply is missing MESH_IPSEC_STATUS payload",
            )
        try:
            parsed_ipsec = json.loads(ipsec_raw)
        except ValueError as error:
            raise format_mesh_snapshot_error(
                phase=phase,
                node_id=node_id,
                profile_id=profile_id,
                step="status",
                explicit_code="malformed_ipsec_status",
                detail=f"invalid MESH_IPSEC_STATUS JSON: {error}",
            ) from None
        if not isinstance(parsed_ipsec, dict) or type(parsed_ipsec.get("child_sa_installed")) is not bool:
            raise format_mesh_snapshot_error(
                phase=phase,
                node_id=node_id,
                profile_id=profile_id,
                step="status",
                explicit_code="malformed_ipsec_status",
                detail="MESH_IPSEC_STATUS must be an object with boolean child_sa_installed",
            )
        ipsec_state = parsed_ipsec
        active = bool(unit_active and ipsec_state["child_sa_installed"] is True)
    elif kind == "mesh-bgp":
        if bgp_raw is None:
            raise format_mesh_snapshot_error(
                phase=phase,
                node_id=node_id,
                profile_id=profile_id,
                step="status",
                explicit_code="missing_bgp_status",
                detail="mesh-bgp status reply is missing MESH_BGP_STATUS payload",
            )
        try:
            parsed_bgp = json.loads(bgp_raw)
        except ValueError as error:
            raise format_mesh_snapshot_error(
                phase=phase,
                node_id=node_id,
                profile_id=profile_id,
                step="status",
                explicit_code="malformed_bgp_status",
                detail=f"invalid MESH_BGP_STATUS JSON: {error}",
            ) from None
        if not isinstance(parsed_bgp, dict) or type(parsed_bgp.get("active")) is not bool:
            raise format_mesh_snapshot_error(
                phase=phase,
                node_id=node_id,
                profile_id=profile_id,
                step="status",
                explicit_code="malformed_bgp_status",
                detail="MESH_BGP_STATUS must be an object with boolean active",
            )
        bird = parsed_bgp

    return {
        "active": active,
        "unit_active": unit_active,
        "active_state": active_state,
        "ipsec": ipsec_state,
        "bird": bird,
    }


def validate_mesh_profile_snapshot(
    result: object,
    *,
    node_id: object,
    phase: str,
    include_status: bool = False,
) -> dict[str, dict[str, Any]]:
    """Fail-closed validation of a Mesh profile snapshot dictionary."""
    if not isinstance(result, dict) or not isinstance(result.get("items"), dict):
        raise format_mesh_snapshot_error(
            phase=phase,
            node_id=node_id,
            profile_id="inventory",
            step="snapshot",
            explicit_code="invalid_snapshot_response",
            detail="Mesh profile snapshot response is missing items mapping",
        )
    items = result["items"]
    for profile_id, entry in items.items():
        if not isinstance(profile_id, str) or not profile_id.startswith("rmesh-"):
            raise format_mesh_snapshot_error(
                phase=phase,
                node_id=node_id,
                profile_id=profile_id,
                step="snapshot",
                explicit_code="invalid_snapshot_entry",
                detail="snapshot contained a non-Mesh profile identifier",
            )
        if not isinstance(entry, dict) or not isinstance(entry.get("config"), dict) or not entry["config"]:
            raise format_mesh_snapshot_error(
                phase=phase,
                node_id=node_id,
                profile_id=profile_id,
                step="read",
                explicit_code="malformed_config",
                detail="snapshot entry is missing a valid profile config object",
            )
        if include_status:
            parse_mesh_profile_status(
                entry["config"],
                entry.get("status"),
                node_id=node_id,
                profile_id=profile_id,
                phase=phase,
            )
    return items


def verification_failures(status: dict) -> list[str]:
    failures = []
    if not status.get('ready'):
        failures.append('live Mesh graph is disconnected')
    for node in status.get('nodes', []):
        ident = str(node.get('id', 'unknown'))
        if not node.get('active'):
            failures.append(f'{ident}: routing services are inactive')
    nodes = {str(node.get('id', 'unknown')) for node in status.get('nodes', [])}
    links = status.get('links', [])
    healthy = {str(link.get('id', 'unknown')) for link in links if link.get('active')}
    if not mesh_graph_connected(nodes, links, healthy):
        failures.append('healthy IPsec/BGP/BFD links do not connect every Mesh node')
    for profile in status.get('stale_profiles', []):
        failures.append(f"{profile.get('server')}/{profile.get('id')}: obsolete profile remains")
    return failures


def has_mesh_host_routes(bird: dict, expected: set[str]) -> bool:
    """Never infer destination reachability from the number of kernel routes."""
    prefixes = bird.get("route_prefixes")
    return (bird.get("active") is True and isinstance(prefixes, list)
            and all(isinstance(prefix, str) for prefix in prefixes)
            and expected.issubset(prefixes))
