#!/usr/bin/env python3
"""Offline synthetic regression tests for routed Mesh snapshot diagnostics and fail-closed reads."""
from __future__ import annotations

import ast
import io
import json
import shlex
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tunnelmgr"))

import mesh_diagnostics as diag
import tunnelctl as panel


PROFILE_ID = "rmesh-ipsec-link-2a0bc8-8568894d"
SAMPLE_IPSEC_CFG = {
    "kind": "ipsec-xfrm",
    "local_node": "edge-eu-1",
    "remote_node": "local",
    "connection_name": "mesh_edge_local_00000001_aaaaaaaaaaaa",
    "child_name": "child_00000001_aaaaaaaaaaaa",
    "interface": "ipsec1",
    "if_id": 1,
    "local_underlay": "10.200.0.2",
    "remote_underlay": "10.200.0.1",
    "inner_local": "172.29.0.1/31",
    "inner_peer": "172.29.0.0/31",
    "psk": "0x" + "ab" * 32,
    "swanctl_conf": "connections {}",
    "active": True,
}
SAMPLE_BGP_CFG = {
    "kind": "mesh-bgp",
    "mesh_ip": "10.253.0.1",
    "mesh_pool": "10.253.0.0/16",
    "asn": 4200000001,
    "router_id": "10.253.0.1",
    "peers": [],
    "bird_conf": "router id 10.253.0.1;\n",
}


def run_remote_inline_snapshot(
    server: dict, payload: dict, fake_privileged
) -> tuple[subprocess.CompletedProcess[str], str]:
    """Extract and execute server_remote's real inline Python against a fake remote tunnelctl."""
    captured: dict[str, object] = {}

    def fake_subprocess_run(args, **kwargs):
        cmd_str = args[-1]
        guarded_code = shlex.split(cmd_str)[-1]
        tree = ast.parse(guarded_code)
        inner = next(
            node.args[0].value
            for node in ast.walk(tree)
            if isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "compile"
        )
        compile(inner, "<mesh-snapshot-inline-test>", "exec")
        captured["inner"] = inner

        fake_t = types.ModuleType("tunnelctl")
        fake_t.privileged = fake_privileged
        stdout_buf = io.StringIO()
        stdin_buf = io.StringIO(kwargs["input"])
        old_stdin, old_stdout = sys.stdin, sys.stdout
        old_mod = sys.modules.get("tunnelctl")
        old_path = list(sys.path)
        try:
            sys.modules["tunnelctl"] = fake_t
            sys.stdin = stdin_buf
            sys.stdout = stdout_buf
            exec(compile(guarded_code, "<guarded-inline>", "exec"), {})
        finally:
            sys.stdin = old_stdin
            sys.stdout = old_stdout
            if old_mod is not None:
                sys.modules["tunnelctl"] = old_mod
            else:
                sys.modules.pop("tunnelctl", None)
            sys.path[:] = old_path

        out = stdout_buf.getvalue()
        proc = subprocess.CompletedProcess(args, 0, stdout=out, stderr="")
        captured["proc"] = proc
        return proc

    def fake_ssh_argv(srv, **kwargs):
        return ["ssh", "stub-host"]

    with patch.object(panel, "ssh_argv", side_effect=fake_ssh_argv), patch.object(
        panel.subprocess, "run", side_effect=fake_subprocess_run
    ):
        panel.server_remote(server, payload)
    return captured["proc"], str(captured["inner"])


class MeshSnapshotDiagnosticsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.server = {"id": "edge-eu-1", "host": "203.0.113.42", "user": "root"}
        self.servers = {"edge-eu-1": self.server}
        self._orig_retry_delay = panel.MESH_SNAPSHOT_RETRY_DELAY
        panel.MESH_SNAPSHOT_RETRY_DELAY = 0.0

    def tearDown(self) -> None:
        panel.MESH_SNAPSHOT_RETRY_DELAY = self._orig_retry_delay

    def test_remote_inline_succeeds_for_active_and_genuinely_inactive_profiles(self) -> None:
        def fake_priv(req):
            action = req["action"]
            if action == "list":
                return {"items": [PROFILE_ID, "rmesh-bgp", "native-base1"]}
            if action == "read" and req["id"] == PROFILE_ID:
                return {"config": dict(SAMPLE_IPSEC_CFG)}
            if action == "read" and req["id"] == "rmesh-bgp":
                return {"config": dict(SAMPLE_BGP_CFG)}
            if action == "status" and req["id"] == PROFILE_ID:
                return {
                    "ok": True,
                    "output": 'Result=success\nActiveState=inactive\nMESH_IPSEC_STATUS={"child_sa_installed":false}',
                }
            if action == "status" and req["id"] == "rmesh-bgp":
                return {
                    "ok": True,
                    "output": 'Result=success\nActiveState=inactive\nMESH_BGP_STATUS={"active":false,"peers":[],"route_count":0}',
                }
            raise AssertionError(f"unexpected request {req}")

        def fake_ssh_argv(srv, **kwargs):
            return ["ssh", "stub-host"]

        def run_inline(args, **kwargs):
            guarded = shlex.split(args[-1])[-1]
            fake_t = types.ModuleType("tunnelctl")
            fake_t.privileged = fake_priv
            out_buf = io.StringIO()
            old_in, old_out, old_mod = sys.stdin, sys.stdout, sys.modules.get("tunnelctl")
            old_path = list(sys.path)
            try:
                sys.modules["tunnelctl"] = fake_t
                sys.stdin = io.StringIO(kwargs["input"])
                sys.stdout = out_buf
                exec(compile(guarded, "<guarded-inline>", "exec"), {})
            finally:
                sys.stdin, sys.stdout = old_in, old_out
                if old_mod is not None:
                    sys.modules["tunnelctl"] = old_mod
                sys.path[:] = old_path
            return subprocess.CompletedProcess(args, 0, stdout=out_buf.getvalue(), stderr="")

        with patch.object(panel, "ssh_argv", side_effect=fake_ssh_argv), patch.object(
            panel.subprocess, "run", side_effect=run_inline
        ):
            items = panel._routed_mesh_profile_snapshot(
                "edge-eu-1", self.servers, include_status=True, phase="status.read_profiles"
            )

        self.assertEqual(set(items.keys()), {PROFILE_ID, "rmesh-bgp"})
        parsed_ipsec = diag.parse_mesh_profile_status(
            items[PROFILE_ID]["config"],
            items[PROFILE_ID]["status"],
            node_id="edge-eu-1",
            profile_id=PROFILE_ID,
            phase="status.read_profiles",
        )
        self.assertFalse(parsed_ipsec["unit_active"])
        self.assertFalse(parsed_ipsec["active"])
        self.assertEqual(parsed_ipsec["active_state"], "inactive")
        self.assertEqual(parsed_ipsec["ipsec"], {"child_sa_installed": False})

        # Also verify unit active + child_sa_installed=False is valid inactive CHILD_SA.
        parsed_half = diag.parse_mesh_profile_status(
            SAMPLE_IPSEC_CFG,
            {
                "ok": True,
                "output": 'ActiveState=active\nResult=success\nMESH_IPSEC_STATUS={"child_sa_installed":false}',
            },
            node_id="edge-eu-1",
            profile_id=PROFILE_ID,
            phase="status.read_profiles",
        )
        self.assertTrue(parsed_half["unit_active"])
        self.assertFalse(parsed_half["active"])

    def test_remote_inline_preserves_and_redacts_underlying_status_error(self) -> None:
        leaked_psk = "0x" + "de" * 32
        leaked_wg = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnop0="
        leaked_pem = "-----BEGIN PRIVATE KEY-----\nSECRETKEYDATA\n-----END PRIVATE KEY-----"
        raw_error = (
            f"swanctl failed for root@203.0.113.42 ({leaked_psk}) "
            f"psk=supersecret123 ip=2001:db8::9 key={leaked_wg} "
            f"unit=tunnelmgr-network@{PROFILE_ID}.service\n{leaked_pem}\n"
            f"connecting to 'unix:///var/run/charon.vici' failed: No such file or directory"
        )
        opaque_secret = "this message itself could be a credential"
        raw_error += " " + opaque_secret
        remote_stdout: list[str] = []

        def fake_priv(req):
            if req["action"] == "list":
                return {"items": [PROFILE_ID]}
            if req["action"] == "read":
                return {"config": dict(SAMPLE_IPSEC_CFG)}
            if req["action"] == "status":
                return {"error": raw_error}
            raise AssertionError(req)

        def fake_ssh_argv(srv, **kwargs):
            return ["ssh", "stub-host"]

        def run_inline(args, **kwargs):
            guarded = shlex.split(args[-1])[-1]
            fake_t = types.ModuleType("tunnelctl")
            fake_t.privileged = fake_priv
            out_buf = io.StringIO()
            old_in, old_out, old_mod = sys.stdin, sys.stdout, sys.modules.get("tunnelctl")
            old_path = list(sys.path)
            try:
                sys.modules["tunnelctl"] = fake_t
                sys.stdin = io.StringIO(kwargs["input"])
                sys.stdout = out_buf
                exec(compile(guarded, "<guarded-inline>", "exec"), {})
            finally:
                sys.stdin, sys.stdout = old_in, old_out
                if old_mod is not None:
                    sys.modules["tunnelctl"] = old_mod
                sys.path[:] = old_path
            remote_stdout.append(out_buf.getvalue())
            return subprocess.CompletedProcess(args, 0, stdout=out_buf.getvalue(), stderr="")

        with patch.object(panel, "ssh_argv", side_effect=fake_ssh_argv), patch.object(
            panel.subprocess, "run", side_effect=run_inline
        ):
            with self.assertRaises(diag.MeshSnapshotError) as ctx:
                panel._routed_mesh_profile_snapshot(
                    "edge-eu-1",
                    self.servers,
                    include_status=True,
                    phase="apply.preflight.read_profiles",
                )

        # Verify remote stdout itself already redacted secrets before crossing SSH.
        self.assertEqual(len(remote_stdout), 1)
        for forbidden in (leaked_psk, "supersecret123", "SECRETKEYDATA", "203.0.113.42", "2001:db8::9", leaked_wg, opaque_secret):
            self.assertNotIn(forbidden, remote_stdout[0])

        err = ctx.exception
        self.assertIsInstance(err, RuntimeError)
        self.assertEqual(err.phase, "apply.preflight.read_profiles")
        self.assertEqual(err.node, "edge-eu-1")
        self.assertEqual(err.profile, PROFILE_ID)
        self.assertEqual(err.step, "status")
        msg = str(err)
        self.assertIn("phase=apply.preflight.read_profiles", msg)
        self.assertIn("node=edge-eu-1", msg)
        self.assertIn(f"profile={PROFILE_ID}", msg)
        self.assertEqual(err.code, "vici_unavailable")
        self.assertNotIn("swanctl failed", msg)
        self.assertNotIn("\n", msg)
        self.assertNotIn("\r", msg)
        for forbidden in (leaked_psk, "supersecret123", "SECRETKEYDATA", "203.0.113.42", "2001:db8::9", leaked_wg, opaque_secret):
            self.assertNotIn(forbidden, msg)

        # Non-conforming / IP-like node IDs are pseudonymized rather than echoed raw.
        pseudo_err = diag.format_mesh_snapshot_error(
            phase="status.read_profiles",
            node_id="203.0.113.42",
            profile_id=PROFILE_ID,
            step="status",
            detail="connecting to 'unix:///var/run/charon.vici' failed: No such file or directory",
        )
        self.assertRegex(pseudo_err.node, r"^peer-[0-9a-f]{8}$")
        self.assertNotIn("203.0.113.42", str(pseudo_err))
        self.assertEqual(pseudo_err.code, "vici_unavailable")

    def test_distinguishes_missing_and_malformed_replies_fail_closed(self) -> None:
        malformed_cases = [
            (None, "missing_status_reply"),
            (["bad"], "malformed_status_reply"),
            ({"error": ""}, "privileged_error"),
            ({"ok": False, "output": "ActiveState=inactive"}, "status_not_ok"),
            ({"ok": True}, "missing_status_output"),
            ({"ok": True, "output": ""}, "malformed_status_output"),
            ({"ok": True, "output": 123}, "malformed_status_output"),
            ({"ok": True, "output": "Result=success"}, "missing_active_state"),
            ({"ok": True, "output": "ActiveState=active\nResult=success"}, "missing_ipsec_status"),
            ({"ok": True, "output": "ActiveState=active\nMESH_IPSEC_STATUS={broken"}, "malformed_ipsec_status"),
            (
                {"ok": True, "output": 'ActiveState=active\nMESH_IPSEC_STATUS={"child_sa_installed":"yes"}'},
                "malformed_ipsec_status",
            ),
        ]
        for bad_status, expected_code in malformed_cases:
            with self.subTest(bad_status=bad_status, expected_code=expected_code):
                with self.assertRaises(diag.MeshSnapshotError) as ctx:
                    diag.parse_mesh_profile_status(
                        SAMPLE_IPSEC_CFG,
                        bad_status,
                        node_id="local",
                        profile_id=PROFILE_ID,
                        phase="status.read_profiles",
                    )
                self.assertEqual(ctx.exception.code, expected_code)

        # BGP missing/malformed markers also fail closed.
        for bad_out, expected_code in (
            ("ActiveState=active\nResult=success", "missing_bgp_status"),
            ("ActiveState=active\nMESH_BGP_STATUS={bad", "malformed_bgp_status"),
            ('ActiveState=active\nMESH_BGP_STATUS={"active":1}', "malformed_bgp_status"),
        ):
            with self.subTest(bgp_output=bad_out):
                with self.assertRaises(diag.MeshSnapshotError) as ctx:
                    diag.parse_mesh_profile_status(
                        SAMPLE_BGP_CFG,
                        {"ok": True, "output": bad_out},
                        node_id="local",
                        profile_id="rmesh-bgp",
                        phase="status.read_profiles",
                    )
                self.assertEqual(ctx.exception.code, expected_code)

        # Malformed inventory and missing config on local path fail closed.
        with patch.object(panel, "privileged", return_value={"items": [123]}):
            with self.assertRaises(diag.MeshSnapshotError) as ctx:
                panel._routed_mesh_profile_snapshot("local", {}, include_status=False, phase="plan.list_profiles")
            self.assertEqual(ctx.exception.code, "malformed_inventory")

        def missing_cfg_priv(req, timeout=30):
            if req["action"] == "list":
                return {"items": [PROFILE_ID]}
            return {"ok": True}

        with patch.object(panel, "privileged", side_effect=missing_cfg_priv):
            with self.assertRaises(diag.MeshSnapshotError) as ctx:
                panel._routed_mesh_profile_snapshot("local", {}, include_status=False, phase="plan.list_profiles")
            self.assertEqual(ctx.exception.code, "missing_config")

    def test_bounded_transient_retry_and_no_blind_retries(self) -> None:
        # 1. Single transient ConnectionResetError recovers on attempt 2.
        calls: list[str] = []

        def transient_once(req, timeout=30):
            calls.append(f"{req['action']}:{req['id']}")
            if req["action"] == "list":
                return {"items": [PROFILE_ID]}
            if req["action"] == "read":
                return {"config": dict(SAMPLE_IPSEC_CFG)}
            if req["action"] == "status":
                if calls.count(f"status:{PROFILE_ID}") == 1:
                    raise ConnectionResetError("Connection reset by peer")
                return {
                    "ok": True,
                    "output": 'ActiveState=active\nMESH_IPSEC_STATUS={"child_sa_installed":true}',
                }
            raise AssertionError(req)

        with patch.object(panel, "privileged", side_effect=transient_once):
            items = panel._routed_mesh_profile_snapshot(
                "local", {}, include_status=True, phase="status.read_profiles"
            )
        self.assertIn(PROFILE_ID, items)
        self.assertEqual(calls.count(f"status:{PROFILE_ID}"), 2)

        # 2. Persistent transient error caps at 2 attempts and fails closed.
        status_attempts = 0

        def always_refused(req, timeout=30):
            nonlocal status_attempts
            if req["action"] == "list":
                return {"items": [PROFILE_ID]}
            if req["action"] == "read":
                return {"config": dict(SAMPLE_IPSEC_CFG)}
            status_attempts += 1
            raise ConnectionRefusedError("Connection refused")

        with patch.object(panel, "privileged", side_effect=always_refused):
            with self.assertRaises(diag.MeshSnapshotError) as ctx:
                panel._routed_mesh_profile_snapshot(
                    "local", {}, include_status=True, phase="status.read_profiles"
                )
        self.assertEqual(status_attempts, 2)
        self.assertEqual(ctx.exception.attempts, 2)
        self.assertEqual(ctx.exception.code, "privd_unavailable")

        # 3. Per-snapshot retry budget caps total retries across profiles at 2.
        p1, p2, p3 = "rmesh-ipsec-a", "rmesh-ipsec-b", "rmesh-ipsec-c"
        seen: dict[str, int] = {}

        def budget_exhaustion(req, timeout=30):
            if req["action"] == "list":
                return {"items": [p1, p2, p3]}
            if req["action"] == "read":
                return {"config": dict(SAMPLE_IPSEC_CFG)}
            pid = req["id"]
            seen[pid] = seen.get(pid, 0) + 1
            if seen[pid] == 1:
                raise BlockingIOError("Resource temporarily unavailable")
            return {
                "ok": True,
                "output": 'ActiveState=active\nMESH_IPSEC_STATUS={"child_sa_installed":true}',
            }

        with patch.object(panel, "privileged", side_effect=budget_exhaustion):
            with self.assertRaises(diag.MeshSnapshotError) as ctx:
                panel._routed_mesh_profile_snapshot(
                    "local", {}, include_status=True, phase="status.read_profiles"
                )
        self.assertEqual(seen, {p1: 2, p2: 2, p3: 1})
        self.assertEqual(ctx.exception.profile, p3)
        self.assertEqual(ctx.exception.attempts, 1)

        # 4. Non-transient errors MUST NOT retry (exactly 1 attempt).
        non_transient_cases = [
            (TimeoutError("timed out"), "timeout"),
            (PermissionError(13, "Permission denied"), "permission_denied"),
            ({"error": "[Errno 30] Read-only file system: '/run/lock/x'"}, "readonly_fs"),
            ({"error": "Unknown profile or action"}, "profile_missing"),
            ({"error": "Reserved network profile"}, "profile_unsupported"),
            (
                {"error": "connecting to 'unix:///var/run/charon.vici' failed: No such file or directory"},
                "vici_unavailable",
            ),
            ({"ok": True, "output": ""}, "malformed_status_output"),
        ]
        for outcome, expected_code in non_transient_cases:
            with self.subTest(outcome=outcome, expected_code=expected_code):
                count = 0

                def single_shot(req, timeout=30):
                    nonlocal count
                    if req["action"] == "list":
                        return {"items": [PROFILE_ID]}
                    if req["action"] == "read":
                        return {"config": dict(SAMPLE_IPSEC_CFG)}
                    count += 1
                    if isinstance(outcome, BaseException):
                        raise outcome
                    return outcome

                with patch.object(panel, "privileged", side_effect=single_shot):
                    with self.assertRaises(diag.MeshSnapshotError) as ctx:
                        panel._routed_mesh_profile_snapshot(
                            "local", {}, include_status=True, phase="apply.preflight.read_profiles"
                        )
                self.assertEqual(count, 1, f"non-transient failure retried unexpectedly: {outcome}")
                self.assertEqual(ctx.exception.code, expected_code)

    def test_remote_inline_bounded_retry_and_no_blind_retry(self) -> None:
        # Transient ConnectionResetError once on remote inline recovers in 2 attempts.
        transient_calls = 0

        def fake_priv_transient(req):
            nonlocal transient_calls
            if req["action"] == "list":
                return {"items": [PROFILE_ID]}
            if req["action"] == "read":
                return {"config": dict(SAMPLE_IPSEC_CFG)}
            transient_calls += 1
            if transient_calls == 1:
                raise ConnectionResetError("Connection reset by peer")
            return {
                "ok": True,
                "output": 'ActiveState=active\nMESH_IPSEC_STATUS={"child_sa_installed":true}',
            }

        def make_runner(priv_fn):
            def run_inline(args, **kwargs):
                guarded = shlex.split(args[-1])[-1]
                fake_t = types.ModuleType("tunnelctl")
                fake_t.privileged = priv_fn
                out_buf = io.StringIO()
                old_in, old_out, old_mod = sys.stdin, sys.stdout, sys.modules.get("tunnelctl")
                old_path = list(sys.path)
                try:
                    sys.modules["tunnelctl"] = fake_t
                    sys.stdin = io.StringIO(kwargs["input"])
                    sys.stdout = out_buf
                    exec(compile(guarded, "<guarded-inline>", "exec"), {})
                finally:
                    sys.stdin, sys.stdout = old_in, old_out
                    if old_mod is not None:
                        sys.modules["tunnelctl"] = old_mod
                    sys.path[:] = old_path
                return subprocess.CompletedProcess(args, 0, stdout=out_buf.getvalue(), stderr="")
            return run_inline

        with patch.object(panel, "ssh_argv", return_value=["ssh", "stub-host"]), patch.object(
            panel.subprocess, "run", side_effect=make_runner(fake_priv_transient)
        ):
            items = panel._routed_mesh_profile_snapshot(
                "edge-eu-1", self.servers, include_status=True, phase="status.read_profiles"
            )
        self.assertEqual(transient_calls, 2)
        self.assertIn(PROFILE_ID, items)

        # Non-transient TimeoutError on remote inline does NOT retry (1 attempt).
        timeout_calls = 0

        def fake_priv_timeout(req):
            nonlocal timeout_calls
            if req["action"] == "list":
                return {"items": [PROFILE_ID]}
            if req["action"] == "read":
                return {"config": dict(SAMPLE_IPSEC_CFG)}
            timeout_calls += 1
            raise TimeoutError("timed out")

        with patch.object(panel, "ssh_argv", return_value=["ssh", "stub-host"]), patch.object(
            panel.subprocess, "run", side_effect=make_runner(fake_priv_timeout)
        ):
            with self.assertRaises(diag.MeshSnapshotError) as ctx:
                panel._routed_mesh_profile_snapshot(
                    "edge-eu-1", self.servers, include_status=True, phase="apply.preflight.read_profiles"
                )
        self.assertEqual(timeout_calls, 1)
        self.assertEqual(ctx.exception.code, "timeout")
        self.assertEqual(ctx.exception.attempts, 1)

    def test_failed_preflight_performs_zero_mutations(self) -> None:
        fake_plan = {
            "ready": True,
            "nodes": [
                {"id": "local", "mesh_ip": "10.253.0.1", "routes": []},
                {"id": "edge-eu-1", "mesh_ip": "10.253.0.2", "routes": []},
            ],
            "links": [],
            "address_pools": {"mesh_pool": "10.253.0.0/16", "link_pool": "172.29.0.0/16"},
        }

        def fake_server_remote(server, payload):
            if payload.get("op") == "mesh-profile-snapshot":
                raise RuntimeError(
                    f"MESH_SNAPSHOT_ERR|status|{PROFILE_ID}|privileged_error|1|"
                    "connecting to 'unix:///var/run/charon.vici' failed: No such file or directory"
                )
            raise AssertionError(f"unexpected remote call: {payload}")

        def local_ok_priv(req, timeout=30):
            if req["action"] == "list":
                return {"items": []}
            raise AssertionError(req)

        with patch.object(panel, "server_rows", return_value=[self.server]), patch.object(
            panel, "routed_mesh_live_plan", return_value=fake_plan
        ), patch.object(panel, "server_remote", side_effect=fake_server_remote), patch.object(
            panel, "privileged", side_effect=local_ok_priv
        ), patch.object(
            panel, "_routed_mesh_validate_profiles"
        ) as validate_mock, patch.object(
            panel, "_routed_mesh_profile_action"
        ) as action_mock, patch.object(
            panel, "_routed_mesh_profile_call"
        ) as call_mock, patch.object(
            panel, "install_remote"
        ) as install_mock:
            with self.assertRaises(diag.MeshSnapshotError) as ctx:
                panel._routed_mesh_ipsec_apply_locked(auto_reconcile=True)

        err = ctx.exception
        self.assertEqual(err.phase, "apply.preflight.read_profiles")
        self.assertEqual(err.node, "edge-eu-1")
        self.assertEqual(err.profile, PROFILE_ID)
        self.assertEqual(err.code, "vici_unavailable")
        validate_mock.assert_not_called()
        action_mock.assert_not_called()
        call_mock.assert_not_called()
        install_mock.assert_not_called()

    def test_caller_phase_distinction_and_legacy_remote_message(self) -> None:
        fake_plan = {
            "ready": True,
            "nodes": [
                {"id": "local", "mesh_ip": "10.253.0.1", "routes": []},
                {"id": "edge-eu-1", "mesh_ip": "10.253.0.2", "routes": []},
            ],
            "links": [],
            "address_pools": {"mesh_pool": "10.253.0.0/16", "link_pool": "172.29.0.0/16"},
        }

        # Simulate an older/unpatched remote returning the legacy generic error string.
        def legacy_remote(server, payload):
            raise RuntimeError(f"Could not safely read routed Mesh status {PROFILE_ID}")

        def local_empty(req, timeout=30):
            return {"items": []}

        # Standalone status read -> phase=status.read_profiles
        with patch.object(panel, "server_rows", return_value=[self.server]), patch.object(
            panel, "routed_mesh_live_plan", return_value=fake_plan
        ), patch.object(panel, "server_remote", side_effect=legacy_remote), patch.object(
            panel, "privileged", side_effect=local_empty
        ):
            with self.assertRaises(diag.MeshSnapshotError) as standalone_ctx:
                panel.routed_mesh_status()
        self.assertEqual(standalone_ctx.exception.phase, "status.read_profiles")
        self.assertEqual(standalone_ctx.exception.node, "edge-eu-1")
        self.assertEqual(standalone_ctx.exception.profile, PROFILE_ID)

        # Final verification inside apply -> phase=apply.final_check.read_profiles
        with patch.object(panel, "server_rows", return_value=[self.server]), patch.object(
            panel, "routed_mesh_live_plan", return_value=fake_plan
        ), patch.object(panel, "server_remote", side_effect=legacy_remote), patch.object(
            panel, "privileged", side_effect=local_empty
        ):
            with panel._mesh_phase_scope("apply.final_check"):
                with self.assertRaises(diag.MeshSnapshotError) as final_ctx:
                    panel._routed_mesh_ipsec_status()
        self.assertEqual(final_ctx.exception.phase, "apply.final_check.read_profiles")
        self.assertEqual(final_ctx.exception.node, "edge-eu-1")
        self.assertEqual(final_ctx.exception.profile, PROFILE_ID)

    def test_profiles_nonzero_systemctl_empty_output_raises_nonempty_error(self) -> None:
        if sys.version_info < (3, 10):
            # profiles.py imports ike_runtime -> ike_port_allocation using 3.10 union types.
            return
        import profiles

        with tempfile.TemporaryDirectory() as tmp:
            net_dir = Path(tmp) / "network"
            net_dir.mkdir(parents=True)
            (net_dir / f"{PROFILE_ID}.json").write_text(json.dumps(SAMPLE_IPSEC_CFG), encoding="utf-8")

            def fake_path(*parts):
                p = Path(*parts)
                if str(p) == "/etc/tunnelmgr":
                    return Path(tmp)
                return p

            empty_fail = subprocess.CompletedProcess(["systemctl"], 1, stdout="", stderr="")
            with patch.object(profiles, "Path", side_effect=fake_path), patch.object(
                profiles.subprocess, "run", return_value=empty_fail
            ):
                with self.assertRaises(ValueError) as ctx:
                    profiles.manage({"group": "network", "action": "status"}, PROFILE_ID)
            self.assertIn("exit code 1", str(ctx.exception))


if __name__ == "__main__":
    unittest.main(verbosity=2)
