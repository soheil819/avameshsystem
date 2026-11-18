"""In-memory background job state for long-running routed Mesh actions."""
from __future__ import annotations

import threading
import time
import uuid
from typing import Any, Callable


class MeshApplyOperation:
    """Run Mesh apply work outside the HTTP request and expose its outcome."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._state: dict[str, Any] = {"state": "idle"}

    def start(self, worker: Callable[[], dict[str, Any]]) -> dict[str, Any]:
        with self._lock:
            if self._state.get("state") in ("queued", "running"):
                return dict(self._state)
            job_id = uuid.uuid4().hex
            self._state = {
                "id": job_id,
                "state": "queued",
                "started_at": int(time.time()),
                "completed_at": None,
                "result": None,
                "error": None,
            }
            thread = threading.Thread(
                target=self._run,
                args=(job_id, worker),
                name="routed-mesh-apply",
                daemon=True,
            )
            thread.start()
            return dict(self._state)

    def status(self) -> dict[str, Any]:
        with self._lock:
            return dict(self._state)

    def _run(self, job_id: str, worker: Callable[[], dict[str, Any]]) -> None:
        with self._lock:
            if self._state.get("id") != job_id:
                return
            self._state["state"] = "running"
        try:
            result = worker()
            state = "completed"
            error = None
        except Exception as exc:
            result = None
            state = "failed"
            error = str(exc)[:1200]
        with self._lock:
            if self._state.get("id") == job_id:
                self._state.update(
                    state=state,
                    result=result,
                    error=error,
                    completed_at=int(time.time()),
                )
