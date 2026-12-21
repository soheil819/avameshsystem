"""Bounded, safe SSH route fallback through registered jump servers."""
from __future__ import annotations

import threading
from typing import Any


def payload_is_read_only(payload: dict[str, Any]) -> bool:
    """Whether repeating this remote request after a transport timeout is safe."""
    operation = payload.get("op")
    if operation == "backpack":
        return payload.get("action") in {"validate", "status", "config", "logs"}
    if operation == "mesh-profile":
        request = payload.get("request")
        return isinstance(request, dict) and request.get("action") in {
            "list", "read", "status", "mesh-legacy-cold-check"
        }
    return operation in {
        "list", "probe", "probe-batch", "resources", "network-info", "allocation-snapshot",
        "mesh-profile-snapshot", "mesh-wg-host-check", "mesh-wg-verify", "native-config", "interface-stats", "config", "validate", "forward-status",
        "mtu-probe", "forward-route-get", "ike-capability", "ike-verify",
    }


def safe_to_retry_via_jump(
    detail: str, payload: dict[str, Any], *, timed_out: bool = False
) -> bool:
    """Avoid replaying writes unless SSH failed before the remote command began."""
    if timed_out:
        return payload_is_read_only(payload)

    lowered = detail.lower()
    if "kex_exchange_identification" in lowered or "ssh_exchange_identification" in lowered:
        return True
    if "connect to host" in lowered and any(
        marker in lowered for marker in ("timed out", "no route to host", "network is unreachable")
    ):
        return True
    return "stdio forwarding failed" in lowered or "channel 0: open failed: connect failed" in lowered


class SSHFallbackRouter:
    """Prefer the last working route and recently reachable registered jump hosts."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._preferred: dict[str, str] = {}

    def preferred(self, target_id: str) -> str | None:
        with self._lock:
            return self._preferred.get(target_id)

    def candidates(
        self,
        target_id: str,
        servers: list[dict[str, Any]],
        reachable_ids: set[str] | None = None,
    ) -> list[dict[str, Any]]:
        reachable = reachable_ids or set()
        with self._lock:
            preferred = self._preferred.get(target_id)
        candidates = [
            server for server in servers
            if server.get("id") != target_id
            and server.get("identity")
            and not server.get("proxy_server_id")
            and not server.get("proxy_line_id")
        ]
        candidates.sort(key=lambda server: (
            server.get("id") != preferred,
            server.get("id") not in reachable,
            str(server.get("id", "")),
        ))
        return candidates

    def succeeded(self, target_id: str, jump_id: str) -> None:
        with self._lock:
            self._preferred[target_id] = jump_id

    def failed(self, target_id: str, jump_id: str) -> None:
        with self._lock:
            if self._preferred.get(target_id) == jump_id:
                self._preferred.pop(target_id, None)
