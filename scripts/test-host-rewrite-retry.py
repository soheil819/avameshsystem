from __future__ import annotations

import pathlib
import json
import subprocess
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

    def _retry_dependencies(self, read_snapshot):
        return (
            patch.object(tunnelctl, "_read_host_rewrite_journal", side_effect=read_snapshot),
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

    def test_concurrent_retries_serialize_and_only_read_snapshot_once(self):
        entered_discovery = threading.Event()
        release_discovery = threading.Event()
        second_started = threading.Event()
        snapshot_reads = []

        def read_snapshot(*_args):
            snapshot_reads.append(True)
            entered_discovery.set()
            self.assertTrue(release_discovery.wait(3), "test did not release first retry")
            return {"jobs": [], "forward_rule_ids": []}

        dependencies = self._retry_dependencies(read_snapshot)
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
            self.assertEqual(len(snapshot_reads), 1)
            release_discovery.set()
            first.join(3)
            second.join(3)
            self.assertFalse(first.is_alive())
            self.assertFalse(second.is_alive())
        finally:
            release_discovery.set()
            for dependency in reversed(dependencies):
                dependency.stop()

        self.assertEqual(len(snapshot_reads), 1)
        self.assertEqual(len(results), 2)
        self.assertTrue(all(result["rewrite_state"] == "complete" for result in results))
        self.assertEqual(sum(bool(result.get("already_complete")) for result in results), 1)

    def test_pango_host_rewrite_rebuild_removes_both_then_creates_both(self):
        before = {sid: {"id": "pair", "transport": "pango", "pango_transport": "tcp",
                        "pango_type": "tun", "outer_peer": "192.0.2.1"}
                  for sid in ("local", "edge1")}
        desired = {sid: {**cfg, "outer_peer": "192.0.2.2"} for sid, cfg in before.items()}
        events = []
        fail = {"new_local": False}

        def create_local(cfg, replace=False):
            events.append(("create", "local", cfg["outer_peer"]))
            if cfg["outer_peer"] == "192.0.2.2" and fail["new_local"]:
                raise RuntimeError("Pango create failed")
            return {"ok": True}

        def remove_local(_id, *, for_rebuild):
            self.assertTrue(for_rebuild)
            events.append(("delete", "local", ""))
            return {"ok": True}

        def remote(_server, payload):
            op = payload["op"]
            if op == "list": return {"items": [{"id": "pair"}]}
            if op == "validate": return {"ok": True}
            if op == "operate":
                events.append(("delete", "edge1", "")); return {"ok": True}
            if op == "pango" and payload["action"] == "create":
                events.append(("create", "edge1", payload["config"]["outer_peer"]))
                return {"ok": True}
            raise AssertionError(payload)

        with patch.object(tunnelctl, "server_rows", return_value=[{"id": "edge1"}]), \
             patch.object(tunnelctl, "server_remote", side_effect=remote), \
             patch.object(tunnelctl, "tunnel_config", return_value=before["local"]), \
             patch.object(tunnelctl, "validate_tunnel_config", return_value={"ok": True}), \
             patch.object(tunnelctl, "remove_tunnel_endpoint", side_effect=remove_local), \
             patch.object(tunnelctl, "create_pango_endpoint", side_effect=create_local), \
             patch.object(tunnelctl, "normalize_rebuild_config", side_effect=lambda _id, cfg, _prev: cfg), \
             patch.object(tunnelctl, "find", return_value={"id": "pair"}):
            tunnelctl.rebuild_tunnel_pair("pair", ["local", "edge1"], desired,
                                          operation="update", previous_configs=before)
            self.assertEqual(2, sum(step == "delete" for step, _sid, _ip in events))
            self.assertEqual(2, sum(step == "create" for step, _sid, _ip in events))
            self.assertTrue(all(step == "delete" for step, _sid, _ip in events[:2]), events)
            events.clear(); fail["new_local"] = True
            with self.assertRaisesRegex(RuntimeError, "Pango create failed"):
                tunnelctl.rebuild_tunnel_pair("pair", ["local", "edge1"], desired,
                                              operation="update", previous_configs=before)
        self.assertIn(("create", "edge1", "192.0.2.1"), events)
        self.assertIn(("create", "local", "192.0.2.1"), events)

    def test_backhaul_host_rewrite_rebuild_and_failure_rollback(self):
        import tunnel_lifecycle
        before = {sid: {"id": "pair", "transport": "backhaul", "carrier": "tcp",
                        "mode": "client" if sid == "local" else "server",
                        "outer_peer": "192.0.2.1"} for sid in ("local", "edge1")}
        desired = {sid: {**cfg, "outer_peer": "192.0.2.2"} for sid, cfg in before.items()}
        events = []
        fail = {"new_local": False}

        def create_local(cfg):
            events.append(("create", "local", cfg["outer_peer"]))
            if cfg["outer_peer"] == "192.0.2.2" and fail["new_local"]:
                raise RuntimeError("Backhaul create failed")
            return {"ok": True}

        def remove_local(_id, *, for_rebuild):
            self.assertTrue(for_rebuild)
            events.append(("delete", "local", ""))
            return {"ok": True}

        def remote(_server, payload):
            op = payload["op"]
            if op == "list": return {"items": [{"id": "pair"}]}
            if op == "validate": return {"ok": True}
            if op == "operate":
                events.append(("delete", "edge1", "")); return {"ok": True}
            if op == "create":
                events.append(("create", "edge1", payload["data"]["outer_peer"]))
                return {"ok": True}
            raise AssertionError(payload)

        with patch.object(tunnelctl, "server_rows", return_value=[{"id": "edge1"}]), \
             patch.object(tunnelctl, "server_remote", side_effect=remote), \
             patch.object(tunnelctl, "tunnel_config", return_value=before["local"]), \
             patch.object(tunnelctl, "validate_tunnel_config", return_value={"ok": True}), \
             patch.object(tunnelctl, "remove_tunnel_endpoint", side_effect=remove_local), \
             patch.object(tunnelctl, "create_instance", side_effect=create_local), \
             patch.object(tunnelctl, "normalize_rebuild_config", side_effect=lambda _id, cfg, _prev: cfg), \
             patch.object(tunnelctl, "find", return_value={"id": "pair"}):
            tunnelctl.rebuild_tunnel_pair("pair", ["local", "edge1"], desired,
                                          operation="update", previous_configs=before)
            self.assertTrue(all(step == "delete" for step, _sid, _ip in events[:2]), events)
            self.assertEqual(2, sum(step == "create" for step, _sid, _ip in events))
            events.clear(); fail["new_local"] = True
            with self.assertRaisesRegex(RuntimeError, "Backhaul create failed"):
                tunnelctl.rebuild_tunnel_pair("pair", ["local", "edge1"], desired,
                                              operation="update", previous_configs=before)
        self.assertIn(("create", "edge1", "192.0.2.1"), events)
        self.assertIn(("create", "local", "192.0.2.1"), events)
        self.assertIsNotNone(tunnel_lifecycle.pending_update(tunnelctl, "pair"))

    def test_backhaul_host_change_orders_ssh_snapshot_pending_and_rebuild(self):
        with tunnelctl.db() as conn:
            conn.execute("DELETE FROM server_host_rewrites WHERE server_id='edge1'")
            conn.execute("INSERT INTO servers(id,host,user,identity) VALUES('edge1','192.0.2.1','root','/tmp/key')")
        events = []
        old = {"id": "pair", "transport": "backhaul", "outer_peer": "192.0.2.1"}
        new = {**old, "outer_peer": "192.0.2.2"}
        jobs = [("pair", ["local", "edge1"], {"local": new, "edge1": new},
                 {"local": old, "edge1": old})]
        real_write = tunnelctl._write_host_rewrite_journal

        def ssh(*_args, **_kwargs):
            events.append("ssh")
            return subprocess.CompletedProcess([], 0, "", "")

        def journal(*args):
            events.append("journal")
            return real_write(*args)

        def rebuild(*_args, **_kwargs):
            self.assertEqual("pending", tunnelctl.pending_server_host_rewrites("edge1")[0]["status"])
            events.append("rebuild")
            return {"ok": True}

        zero = {"updated_rules": 0, "updated_backends": 0, "listeners": 0}
        with patch.object(tunnelctl, "ssh_argv", return_value=["ssh", "candidate"]), \
             patch.object(tunnelctl.subprocess, "run", side_effect=ssh), \
             patch.object(tunnelctl, "_host_change_tunnel_jobs", side_effect=lambda *_args, **_kwargs: events.append("snapshot") or jobs), \
             patch.object(tunnelctl, "_write_host_rewrite_journal", side_effect=journal), \
             patch.object(tunnelctl, "rebuild_tunnel_pair", side_effect=rebuild), \
             patch.object(tunnelctl, "_verify_host_rewrite_pairs"), \
             patch.object(tunnelctl, "_refresh_host_forward_peer_addresses", return_value=zero), \
             patch.object(tunnelctl, "rewrite_forward_host_backends", return_value=zero), \
             patch.object(tunnelctl, "queue_mesh_reconcile"), \
             patch.object(tunnelctl, "forward_rows", return_value=[]):
            result = tunnelctl.update_server_host("edge1", "192.0.2.2", auto_geoip=False)
        self.assertEqual("complete", result["rewrite_state"])
        self.assertEqual(["ssh", "snapshot", "journal", "rebuild"], events)

    def test_shared_old_ip_does_not_select_unrelated_tunnel_pair(self):
        configs = {
            "edge1": {"pair": {"id": "pair", "transport": "backhaul", "outer_peer": "192.0.2.1"}},
            "edge2": {"pair": {"id": "pair", "transport": "backhaul", "outer_peer": "192.0.2.1"},
                      "other": {"id": "other", "transport": "backhaul", "outer_peer": "192.0.2.1"}},
            "edge3": {"other": {"id": "other", "transport": "backhaul", "outer_peer": "192.0.2.1"}},
        }

        def remote(server, payload):
            owned = configs[server["id"]]
            if payload["op"] == "list": return {"items": [{"id": ident} for ident in owned]}
            return owned[payload["id"]]

        with patch.object(tunnelctl, "rows", return_value=[]), \
             patch.object(tunnelctl, "server_remote", side_effect=remote):
            jobs = tunnelctl._host_change_tunnel_jobs("192.0.2.1", "192.0.2.2",
                {sid: {"id": sid} for sid in configs},
                capture_previous=True, server_id="edge1")
        self.assertEqual(["pair"], [job[0] for job in jobs])

    def test_shared_old_ip_does_not_rewrite_unrelated_haproxy_tunnel(self):
        with tunnelctl.db() as conn:
            conn.execute("DELETE FROM server_host_rewrites WHERE server_id='edge1'")
            conn.execute("INSERT INTO servers(id,host,user,identity) VALUES('edge1','192.0.2.1','root','/tmp/key')")
            for ident, tunnel_id in (("related", "pair"), ("unrelated", "other")):
                rule = {"id": ident, "server_id": "local", "backends": [
                    {"target_type": "tunnel", "tunnel_id": tunnel_id, "address": "192.0.2.1"}]}
                conn.execute("INSERT INTO port_forwards(id,config) VALUES(?,?)", (ident, json.dumps(rule)))
        old = {"id": "pair", "transport": "backhaul", "outer_peer": "192.0.2.1"}
        new = {**old, "outer_peer": "192.0.2.2"}
        job = ("pair", ["local", "edge1"], {"local": new, "edge1": new},
               {"local": old, "edge1": old})
        with patch.object(tunnelctl, "ssh_argv", return_value=["ssh", "candidate"]), \
             patch.object(tunnelctl.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, "", "")), \
             patch.object(tunnelctl, "_host_change_tunnel_jobs", return_value=[job]), \
             patch.object(tunnelctl, "rebuild_tunnel_pair", return_value={"ok": True}), \
             patch.object(tunnelctl, "_verify_host_rewrite_pairs"), \
             patch.object(tunnelctl, "apply_forward_set", return_value={"ok": True}), \
             patch.object(tunnelctl, "queue_mesh_reconcile"):
            result = tunnelctl.update_server_host("edge1", "192.0.2.2", auto_geoip=False)
        self.assertEqual("complete", result["rewrite_state"])
        saved = {rule["id"]: rule for rule in tunnelctl.forward_rows()}
        self.assertEqual("192.0.2.2", saved["related"]["backends"][0]["address"])
        self.assertEqual("192.0.2.1", saved["unrelated"]["backends"][0]["address"])

    def test_backhaul_fresh_internal_peer_updates_only_related_haproxy_backend(self):
        rules = [{"id": "listener", "server_id": "local", "backends": [
            {"target_type": "tunnel", "tunnel_id": "pair", "address": "10.0.0.2"},
            {"target_type": "custom", "address": "10.0.0.2"},
            {"target_type": "mesh", "node_id": "node", "address": "10.0.0.2"},
            {"target_type": "tunnel", "tunnel_id": "unrelated", "address": "10.0.0.2"}]}]
        with tunnelctl.db() as conn:
            conn.execute("INSERT INTO port_forwards(id,config) VALUES(?,?)", ("listener", json.dumps(rules[0])))
        jobs = [("pair", ["local", "edge1"], {},
                 {"local": {"transport": "backhaul", "inner_peer": "10.0.0.2/30"},
                  "edge1": {"transport": "backhaul"}})]
        applied = []
        with patch.object(tunnelctl, "rows", return_value=[{"id": "pair"}]), \
             patch.object(tunnelctl, "tunnel_config", return_value={"transport": "backhaul", "inner_peer": "10.0.0.6/30"}), \
             patch.object(tunnelctl, "apply_forward_set", side_effect=lambda sid, rules, strict_rule_ids=None: applied.append((sid, rules)) or {"ok": True}):
            result = tunnelctl._refresh_host_forward_peer_addresses(jobs, {}, {"listener"})
        self.assertEqual(1, result["updated_backends"])
        self.assertEqual(1, len(applied))
        addresses = [backend["address"] for backend in tunnelctl.forward_rows()[0]["backends"]]
        self.assertEqual(["10.0.0.6", "10.0.0.2", "10.0.0.2", "10.0.0.2"], addresses)


if __name__ == "__main__":
    unittest.main(verbosity=2)
