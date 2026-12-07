from __future__ import annotations

import pathlib
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tunnelmgr"))
import tunnelctl


class HostRewriteRetryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.base = pathlib.Path(self.temp.name)
        self.db_path = self.base / "state.sqlite3"
        self.base_patch = patch.object(tunnelctl, "BASE", self.base)
        self.db_patch = patch.object(tunnelctl, "DB", self.db_path)
        self.base_patch.start()
        self.db_patch.start()
        with tunnelctl.db() as conn:
            conn.execute(
                "INSERT INTO server_host_rewrites(server_id,old_host,new_host,status) VALUES(?,?,?,'pending')",
                ("edge1", "192.0.2.1", "192.0.2.2"),
            )

    def tearDown(self) -> None:
        self.db_patch.stop()
        self.base_patch.stop()
        self.temp.cleanup()

    def _retry_dependencies(self, discover):
        return (
            patch.object(tunnelctl, "_host_change_tunnel_jobs", side_effect=discover),
            patch.object(tunnelctl, "rewrite_forward_host_backends", return_value={"updated_rules": 0, "updated_backends": 0, "listeners": 0}),
            patch.object(tunnelctl, "queue_mesh_reconcile"),
            patch.object(tunnelctl, "server_rows", return_value=[]),
        )

    def test_completed_retry_replay_is_success_without_remote_work(self):
        with tunnelctl.db() as conn:
            conn.execute("DELETE FROM server_host_rewrites WHERE server_id='edge1'")

        result = tunnelctl.retry_server_host_rewrite("edge1")

        self.assertEqual(result["rewrite_state"], "complete")
        self.assertTrue(result["already_complete"])

    def test_concurrent_retries_serialize_and_only_discover_once(self):
        entered_discovery = threading.Event()
        release_discovery = threading.Event()
        second_started = threading.Event()
        discovery_calls = []

        def discover(*_args):
            discovery_calls.append(True)
            entered_discovery.set()
            self.assertTrue(release_discovery.wait(3), "test did not release first retry")
            return []

        dependencies = self._retry_dependencies(discover)
        for dependency in dependencies:
            dependency.start()
        results = []
        first = threading.Thread(target=lambda: results.append(tunnelctl.retry_server_host_rewrite("edge1")))
        second = threading.Thread(target=lambda: (second_started.set(), results.append(tunnelctl.retry_server_host_rewrite("edge1"))))
        try:
            first.start()
            self.assertTrue(entered_discovery.wait(3), "first retry did not enter discovery")
            second.start()
            self.assertTrue(second_started.wait(3), "second retry did not start")
            self.assertEqual(len(discovery_calls), 1)
            release_discovery.set()
            first.join(3)
            second.join(3)
            self.assertFalse(first.is_alive())
            self.assertFalse(second.is_alive())
        finally:
            release_discovery.set()
            for dependency in reversed(dependencies):
                dependency.stop()

        self.assertEqual(len(discovery_calls), 1)
        self.assertEqual(len(results), 2)
        self.assertTrue(all(result["rewrite_state"] == "complete" for result in results))
        self.assertEqual(sum(bool(result.get("already_complete")) for result in results), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
