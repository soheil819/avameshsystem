#!/usr/bin/env python3
"""Offline regression checks for the routed Mesh safety changes."""
from pathlib import Path
import ast
import json
import subprocess
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tunnelmgr"))

import mesh_runtime
import profiles
from mesh_diagnostics import classify_mesh_snapshot_error, has_mesh_host_routes
from mesh_routing import replan_mesh_routes, routed_mesh_plan


class MeshSafety(unittest.TestCase):
    def test_exact_kernel_routes_and_healthy_control_plane_required(self):
        def command(argv, **kwargs):
            if "-json" in argv:
                output = json.dumps([
                    {"dst": "10.1.1.2"}, {"dst": "10.1.1.2/32"},
                    {"dst": "10.1.1.3", "type": "blackhole"},
                    {"dst": "10.2.0.0/16"}, {"dst": "default"},
                ])
                return subprocess.CompletedProcess(argv, 0, output, "")
            return subprocess.CompletedProcess(argv, 0, "", "")
        with patch.object(mesh_runtime, "_run", side_effect=command):
            bird = mesh_runtime.mesh_bgp_status()
        self.assertEqual(bird["route_count"], 1)
        self.assertTrue(has_mesh_host_routes(bird, {"10.1.1.2/32"}))
        self.assertFalse(has_mesh_host_routes(bird, {"10.1.1.3/32"}))
        self.assertFalse(has_mesh_host_routes(dict(bird, active=False), {"10.1.1.2/32"}))

    def test_no_swanctl_call_for_external_ipsec(self):
        with patch("ike_runtime.require_system_ike", side_effect=RuntimeError(
                "Legacy AvaMesh IPsec is unavailable")), patch.object(mesh_runtime, "_run") as run:
            with self.assertRaises(RuntimeError):
                mesh_runtime.mesh_ipsec_status({"connection_name": "fixture", "child_name": "fixture"})
        run.assert_not_called()
        self.assertEqual(classify_mesh_snapshot_error(
            "/usr/sbin/swanctl: error while loading shared libraries: fixture"),
            "legacy_ipsec_runtime_unavailable")

    def test_external_ipsec_preflight_blocks_profile_writes_and_commands(self):
        for action in ("validate", "create", "update"):
            with self.subTest(action=action), patch.object(
                    profiles, "Path"
            ) as path, patch.object(
                    profiles.ike_runtime, "require_system_ike", side_effect=RuntimeError(
                        "Legacy AvaMesh IPsec is unavailable")
            ), patch.object(profiles, "validate") as validate, patch.object(
                    profiles, "subprocess"
            ) as commands, patch.object(profiles, "tempfile") as tmp:
                path.return_value.__truediv__.return_value.__truediv__.return_value.exists.return_value = False
                with self.assertRaisesRegex(RuntimeError, "Legacy AvaMesh IPsec"):
                    profiles.manage(dict(group="network", action=action,
                                         config=dict(kind="ipsec-xfrm")), "rmesh-incident-fixture")
                validate.assert_not_called()
                self.assertEqual(commands.mock_calls, [])
                self.assertEqual(tmp.mock_calls, [])

    def test_replan_discards_failed_device_even_with_parallel_paths(self):
        def edge(name, a, b, host):
            left, right = f"172.29.0.{host}", f"172.29.0.{host+1}"
            return dict(id=name, a=a, b=b, interface_a=name, interface_b=name,
                        local_a=left, peer_a=right, local_b=right, peer_b=left)
        nodes = [dict(id=node, mesh_ip=f"10.1.1.{index}")
                 for index, node in enumerate(("a", "b", "c"), 1)]
        plan = routed_mesh_plan(nodes, [edge("ab", "a", "b", 0),
                                         edge("bc", "b", "c", 2),
                                         edge("ac", "a", "c", 4)])
        for link in plan["links"]:
            if link["id"] == "ac":
                link["up"] = False
            else:
                link["up"] = True
        fresh = replan_mesh_routes(plan)
        self.assertTrue(fresh["ready"])
        route = next(route for route in fresh["nodes"][0]["routes"]
                     if route["destination"] == "c")
        self.assertEqual([hop["interface"] for hop in route["nexthops"]], ["ab"])

    def test_apply_neither_deletes_profiles_on_success_nor_upgrades_nodes(self):
        tree = ast.parse((ROOT / "tunnelmgr/tunnelctl.py").read_text())
        apply = next(node for node in tree.body if isinstance(node, ast.FunctionDef)
                     and node.name == "_routed_mesh_ipsec_apply_locked")
        self.assertFalse(any(isinstance(node, ast.Name) and node.id == "install_remote"
                             for node in ast.walk(apply)))
        work = next(node for node in apply.body if isinstance(node, ast.Try))
        self.assertFalse(any(isinstance(node, ast.Constant) and node.value == "delete"
                             for body in work.body for node in ast.walk(body)))
        self.assertTrue(any(isinstance(node, ast.Constant) and node.value == "routing_verified"
                            for body in work.body for node in ast.walk(body)))


if __name__ == "__main__":
    unittest.main()
