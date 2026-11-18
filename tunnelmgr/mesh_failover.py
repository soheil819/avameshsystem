"""Event-driven mesh topology reconciliation.

This module deliberately knows nothing about IPsec, BGP, systemd, or SSH. The
controller supplies a reconciliation callback; tunnel lifecycle and health
events only enqueue work here. That keeps event handling fast and prevents a
slow network operation from blocking the tunnel/API request that triggered it.
"""
from __future__ import annotations

import threading
import time
from collections.abc import Callable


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
