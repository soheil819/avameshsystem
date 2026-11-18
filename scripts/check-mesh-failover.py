#!/usr/bin/env python3
"""Check the event coordinator without touching network state."""
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_failover import MeshEventCoordinator


class MeshEventCoordinatorChecks(unittest.TestCase):
    def test_bursts_are_coalesced_and_notify_is_nonblocking(self):
        batches = []
        finished = threading.Event()

        def reconcile(batch):
            batches.append(batch)
            finished.set()

        coordinator = MeshEventCoordinator(reconcile, debounce_seconds=0.04,
                                           max_batch_seconds=0.1)
        coordinator.start()
        started = time.monotonic()
        coordinator.notify("tunnel-added")
        coordinator.notify("tunnel-health-changed")
        self.assertLess(time.monotonic() - started, 0.03)
        self.assertTrue(finished.wait(1))
        coordinator.stop()
        self.assertEqual(batches, [("tunnel-added", "tunnel-health-changed")])

    def test_urgent_event_does_not_wait_for_debounce(self):
        finished = threading.Event()
        timestamps = []
        coordinator = MeshEventCoordinator(
            lambda batch: (timestamps.append((batch, time.monotonic())), finished.set()),
            debounce_seconds=0.5, max_batch_seconds=1.0)
        coordinator.start()
        started = time.monotonic()
        coordinator.notify("peer-down", urgent=True)
        self.assertTrue(finished.wait(0.2))
        coordinator.stop()
        self.assertEqual(timestamps[0][0], ("peer-down",))
        self.assertLess(timestamps[0][1] - started, 0.2)

    def test_failure_retries_and_worker_keeps_running(self):
        attempts = []
        recovered = threading.Event()

        def reconcile(batch):
            attempts.append(batch)
            if len(attempts) == 1:
                raise RuntimeError("temporary")
            recovered.set()

        errors = []
        coordinator = MeshEventCoordinator(
            reconcile, debounce_seconds=0.01, max_batch_seconds=0.02,
            retry_seconds=(0.01,), on_error=errors.append)
        coordinator.start()
        coordinator.notify("tunnel-deleted", urgent=True)
        self.assertTrue(recovered.wait(1))
        coordinator.stop()
        self.assertEqual(len(attempts), 2)
        self.assertEqual(len(errors), 1)


if __name__ == "__main__":
    unittest.main()
