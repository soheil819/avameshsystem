"""In-memory background job state for long-running routed Mesh actions."""
from __future__ import annotations

import threading
import time
import uuid
from typing import Any, Callable

ProgressReporter = Callable[[str], None]
MeshApplyWorker = Callable[[ProgressReporter], dict[str, Any]]


class MeshApplyOperation:
    """Run long routed-Mesh work outside the HTTP request and expose its outcome."""

    def __init__(self, *, name: str = "routed-mesh-apply", phase_prefix: str = "mesh.apply") -> None:
        self._lock = threading.Lock()
        self._state: dict[str, Any] = {"state": "idle"}
        self._thread: threading.Thread | None = None
        self._name = name
        self._phase_prefix = phase_prefix

    def start(self, worker: MeshApplyWorker) -> dict[str, Any]:
        with self._lock:
            if self._state.get("state") in ("queued", "running"):
                return dict(self._state)
            job_id = uuid.uuid4().hex
            now = int(time.time())
            self._state = {
                "id": job_id,
                "state": "queued",
                "phase": f"{self._phase_prefix}.phase.queued",
                "started_at": now,
                "updated_at": now,
                "completed_at": None,
                "result": None,
                "error": None,
            }
            thread = threading.Thread(
                target=self._run,
                args=(job_id, worker),
                name=self._name,
                daemon=True,
            )
            self._thread = thread
            try:
                thread.start()
            except BaseException as exc:
                self._state.update(
                    state="failed",
                    phase=f"{self._phase_prefix}.phase.launch_failed",
                    error=f"{type(exc).__name__}: {exc}"[:1200],
                    completed_at=int(time.time()),
                    updated_at=int(time.time()),
                )
            return dict(self._state)

    def status(self) -> dict[str, Any]:
        with self._lock:
            if (
                self._state.get("state") in ("queued", "running")
                and self._thread is not None
                and not self._thread.is_alive()
            ):
                now = int(time.time())
                self._state.update(
                    state="failed",
                    phase=f"{self._phase_prefix}.phase.worker_stopped",
                    error="Mesh worker exited before reporting a result.",
                    completed_at=now,
                    updated_at=now,
                )
            return dict(self._state)

    def _report_progress(self, job_id: str, phase: str) -> None:
        with self._lock:
            if self._state.get("id") != job_id or self._state.get("state") not in ("queued", "running"):
                return
            now = int(time.time())
            self._state.update(phase=str(phase)[:240], updated_at=now)

    def _run(self, job_id: str, worker: MeshApplyWorker) -> None:
        with self._lock:
            if self._state.get("id") != job_id:
                return
            now = int(time.time())
            self._state.update(state="running", phase=f"{self._phase_prefix}.phase.starting", updated_at=now)
        try:
            result = worker(lambda phase: self._report_progress(job_id, phase))
            state = "completed"
            error = None
        except BaseException as exc:
            result = None
            state = "failed"
            error = f"{type(exc).__name__}: {exc}"[:1200]
        with self._lock:
            if self._state.get("id") == job_id:
                now = int(time.time())
                self._state.update(
                    state=state,
                    result=result,
                    error=error,
                    phase=f"{self._phase_prefix}.phase.completed" if state == "completed" else f"{self._phase_prefix}.phase.failed",
                    updated_at=now,
                    completed_at=now,
                )
