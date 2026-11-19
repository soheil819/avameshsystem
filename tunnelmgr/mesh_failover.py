"""Mesh link-health evaluation and event-driven topology reconciliation.

The health helpers consume normalized BGP/BFD observations and return usable
links; they do not inspect hosts or change network state. The coordinator gets
only a reconciliation callback, so slow network work stays off the tunnel/API
request that triggered it.
"""
from __future__ import annotations

import threading
import time
from collections.abc import Callable

from mesh_bgp import peer_protocol_name


def healthy_mesh_links(node_ids: object, links: object, desired: object,
                       observed: object) -> set[str]:
    """Return links whose BGP and BFD sessions are up at both endpoints."""
    if not isinstance(node_ids, (set, frozenset, tuple, list)):
        raise ValueError("node_ids must be a collection")
    if not isinstance(links, list) or not isinstance(desired, dict) or not isinstance(observed, dict):
        raise ValueError("mesh link health inputs are invalid")
    nodes = set(node_ids)
    healthy: set[str] = set()

    def endpoint_up(node_id: str, local_ip: str, peer_ip: str, interface: str) -> bool:
        bird = observed.get(node_id)
        if not isinstance(bird, dict) or bird.get("active") is not True:
            return False
        peers = desired.get(node_id, {}).get("rmesh-bgp", {}).get("peers", [])
        peer = next((row for row in peers if row.get("local_ip") == local_ip
                     and row.get("peer_ip") == peer_ip and row.get("interface") == interface), None)
        if peer is None:
            return False
        protocol = peer_protocol_name(peer)
        if not any(row.get("name") == protocol and row.get("state") == "up"
                   for row in bird.get("peers", [])):
            return False
        return any(row.get("address") == peer_ip and row.get("state") == "up"
                   for row in bird.get("bfd_sessions", []))

    for link in links:
        if not isinstance(link, dict) or link.get("up") is not True:
            continue
        ident, a, b = link.get("id"), link.get("a"), link.get("b")
        locals_, interfaces = link.get("locals"), link.get("interfaces")
        if (not isinstance(ident, str) or a not in nodes or b not in nodes
                or not isinstance(locals_, dict) or not isinstance(interfaces, dict)):
            continue
        if (endpoint_up(a, str(locals_.get(a, "")), str(locals_.get(b, "")),
                        str(interfaces.get(a, "")))
                and endpoint_up(b, str(locals_.get(b, "")), str(locals_.get(a, "")),
                                str(interfaces.get(b, "")))):
            healthy.add(ident)
    return healthy


def mesh_graph_connected(node_ids: object, links: object, active_link_ids: object) -> bool:
    """Check whether healthy Mesh links still connect every registered node."""
    if not isinstance(node_ids, (set, frozenset, tuple, list)):
        raise ValueError("node_ids must be a collection")
    if not isinstance(links, list) or not isinstance(active_link_ids, (set, frozenset, tuple, list)):
        raise ValueError("mesh graph inputs are invalid")
    nodes = set(node_ids)
    if not nodes:
        return False
    adjacency = {node: set() for node in nodes}
    active = set(active_link_ids)
    for link in links:
        if not isinstance(link, dict) or link.get("id") not in active:
            continue
        a, b = link.get("a"), link.get("b")
        if a in nodes and b in nodes and a != b:
            adjacency[a].add(b)
            adjacency[b].add(a)
    seen = set()
    pending = [next(iter(nodes))]
    while pending:
        node = pending.pop()
        if node in seen:
            continue
        seen.add(node)
        pending.extend(adjacency[node] - seen)
    return seen == nodes


class MeshEventCoordinator:
    """Coalesce topology changes and reconcile them on a dedicated worker.

    `urgent=True` skips the debounce window. Events arriving during a reconcile
    form a second batch and are processed immediately after the current batch.
    A periodic full reconciliation should still run as a safety net.
    """

    def __init__(self, reconcile: Callable[[tuple[str, ...]], object], *,
                 debounce_seconds: float = 0.25,
                 max_batch_seconds: float = 1.0,
                 retry_seconds: tuple[float, ...] = (0.5, 1.0, 2.0),
                 on_error: Callable[[str], object] | None = None) -> None:
        if not callable(reconcile):
            raise TypeError("reconcile must be callable")
        if debounce_seconds < 0 or max_batch_seconds < debounce_seconds:
            raise ValueError("invalid mesh event debounce window")
        if any(delay <= 0 for delay in retry_seconds):
            raise ValueError("retry delays must be positive")
        self._reconcile = reconcile
        self._debounce = debounce_seconds
        self._max_batch = max_batch_seconds
        self._retry_seconds = tuple(retry_seconds)
        self._on_error = on_error or (lambda _message: None)
        self._condition = threading.Condition()
        self._reasons: set[str] = set()
        self._first_event_at: float | None = None
        self._deadline: float | None = None
        self._stopping = False
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        with self._condition:
            if self._thread and self._thread.is_alive():
                return
            self._stopping = False
            self._thread = threading.Thread(
                target=self._run, name="mesh-event-reconciler", daemon=True)
            self._thread.start()

    def notify(self, reason: str, *, urgent: bool = False) -> None:
        reason = str(reason).strip()
        if not reason or len(reason) > 160:
            raise ValueError("mesh event reason must contain 1..160 characters")
        now = time.monotonic()
        with self._condition:
            if self._stopping:
                return
            if self._first_event_at is None:
                self._first_event_at = now
            self._reasons.add(reason)
            proposed = now if urgent else min(now + self._debounce,
                                               self._first_event_at + self._max_batch)
            self._deadline = proposed if self._deadline is None else min(self._deadline, proposed)
            self._condition.notify()

    def stop(self, timeout: float = 2.0) -> None:
        with self._condition:
            self._stopping = True
            self._condition.notify_all()
            thread = self._thread
        if thread and thread is not threading.current_thread():
            thread.join(timeout=max(0.0, timeout))

    def _take_batch(self) -> tuple[str, ...]:
        with self._condition:
            while True:
                if self._stopping:
                    return ()
                if self._deadline is None:
                    self._condition.wait()
                    continue
                remaining = self._deadline - time.monotonic()
                if remaining > 0:
                    self._condition.wait(remaining)
                    continue
                batch = tuple(sorted(self._reasons))
                self._reasons.clear()
                self._first_event_at = None
                self._deadline = None
                return batch

    def _run(self) -> None:
        while True:
            batch = self._take_batch()
            if not batch:
                return
            for attempt in range(len(self._retry_seconds) + 1):
                try:
                    self._reconcile(batch)
                    break
                except Exception as error:  # Keep the worker alive for later events.
                    message = f"mesh reconcile ({', '.join(batch)}): {error}"
                    try:
                        self._on_error(message)
                    except Exception:
                        pass
                    if attempt >= len(self._retry_seconds):
                        break
                    with self._condition:
                        if self._stopping:
                            return
                        self._condition.wait(self._retry_seconds[attempt])
                        if self._stopping:
                            return
