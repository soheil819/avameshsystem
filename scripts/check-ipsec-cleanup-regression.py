#!/usr/bin/env python3
"""Offline regression contract for route-based Mesh IPsec teardown.

This test never invokes systemd, swanctl, ip, or a Linux kernel.  It models
the kernel-facing command boundary and the sysfs presence of the XFRM device.
"""
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
import mesh_runtime


PROFILE = {
    "kind": "ipsec-xfrm",
    "interface": "ipsec-regression0",
    "if_id": 77,
    "connection_name": "mesh-regression",
    "child_name": "mesh-child",
    "inner_local": "169.254.77.1/30",
}


class XfrmCleanupContract(unittest.TestCase):
    def fake_path(self, value):
        value = str(value)
        if value == "/sys/class/net":
            class SysClassNet:
                def __truediv__(_self, name):
                    return self.interface_path
            return SysClassNet()
        if value == "/run/lock":
            return Path(self.tempdir.name) / "lock"
        if value == "/etc/swanctl/conf.d":
            return Path(self.tempdir.name) / "conf.d"
        return Path(value)

    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        self.addCleanup(self.tempdir.cleanup)
        self.lock_patcher = patch.object(mesh_runtime, "XFRM_LOCK_DIR", Path(self.tempdir.name))
        self.lock_patcher.start()
        self.addCleanup(self.lock_patcher.stop)
        self.present = True
        self.interface_path = SimpleNamespace(exists=lambda: self.present)
        self.commands = []

    def run_successfully(self, command, **kwargs):
        self.commands.append((command, kwargs))
        if command[:4] == ["/usr/sbin/ip", "link", "del", "ipsec-regression0"] and getattr(self, "delete_link", False):
            self.present = False
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    def test_device_that_stays_present_is_not_reported_as_deleted(self):
        """A successful ip command is insufficient while unregister is pending."""
        with (
            patch.object(mesh_runtime, "Path", side_effect=self.fake_path),
            patch.object(mesh_runtime, "_verify_xfrm_interface"),
            patch.object(mesh_runtime, "_wait_for_connection_sas_to_close"),
            patch.object(mesh_runtime, "_run", side_effect=self.run_successfully),
            patch.object(mesh_runtime.time, "monotonic", side_effect=[0, 0.1, 0.2, 5.2]),
            patch.object(mesh_runtime.time, "sleep"),
        ):
            with self.assertRaisesRegex(RuntimeError, "remains registered"):
                mesh_runtime.apply_ipsec_xfrm(PROFILE, False, "rmesh-regression")

        self.assertEqual(
            [command for command, _ in self.commands],
            [
                ["/usr/sbin/swanctl", "--terminate", "--ike", "mesh-regression"],
                ["/usr/sbin/ip", "address", "del", "169.254.77.1/30", "dev", "ipsec-regression0"],
                ["/usr/sbin/swanctl", "--load-all"],
                ["/usr/sbin/ip", "link", "del", "ipsec-regression0"],
            ],
        )

    def test_already_missing_device_remains_idempotent(self):
        self.present = False
        with (
            patch.object(mesh_runtime, "Path", side_effect=self.fake_path),
            patch.object(mesh_runtime, "_wait_for_connection_sas_to_close"),
            patch.object(mesh_runtime, "_run", side_effect=self.run_successfully),
        ):
            mesh_runtime.apply_ipsec_xfrm(PROFILE, False, "rmesh-regression")

    def test_device_is_removed_after_owned_address_cleanup(self):
        self.delete_link = True
        with (
            patch.object(mesh_runtime, "Path", side_effect=self.fake_path),
            patch.object(mesh_runtime, "_verify_xfrm_interface"),
            patch.object(mesh_runtime, "_wait_for_connection_sas_to_close"),
            patch.object(mesh_runtime, "_run", side_effect=self.run_successfully),
            patch.object(mesh_runtime.time, "sleep"),
        ):
            mesh_runtime.apply_ipsec_xfrm(PROFILE, False, "rmesh-regression")
        commands = [command for command, _ in self.commands]
        self.assertLess(commands.index(["/usr/sbin/ip", "address", "del", "169.254.77.1/30", "dev", "ipsec-regression0"]), commands.index(["/usr/sbin/ip", "link", "del", "ipsec-regression0"]))
        self.assertFalse(self.present)

    def test_sa_timeout_fails_closed_before_kernel_cleanup(self):
        def active_sa(command, **kwargs):
            self.commands.append((command, kwargs))
            if command[:3] == ["/usr/sbin/swanctl", "--list-sas"]:
                return SimpleNamespace(returncode=0, stdout="mesh-regression: #1, ESTABLISHED, IKEv2\n  mesh-child: #1, INSTALLED, TUNNEL\n", stderr="")
            return SimpleNamespace(returncode=0, stdout="", stderr="")

        with (
            patch.object(mesh_runtime, "Path", side_effect=self.fake_path),
            patch.object(mesh_runtime, "_verify_xfrm_interface"),
            patch.object(mesh_runtime, "_run", side_effect=active_sa),
            patch.object(mesh_runtime.time, "monotonic", side_effect=[0, 0, 20]),
            patch.object(mesh_runtime.time, "sleep"),
        ):
            with self.assertRaisesRegex(RuntimeError, "still reports an IKE/CHILD SA"):
                mesh_runtime._apply_ipsec_xfrm_locked(PROFILE, False, "rmesh-regression")
        commands = [command for command, _ in self.commands]
        self.assertNotIn(["/usr/sbin/ip", "address", "del", "169.254.77.1/30", "dev", "ipsec-regression0"], commands)
        self.assertNotIn(["/usr/sbin/ip", "link", "del", "ipsec-regression0"], commands)

    def test_link_delete_error_is_propagated(self):
        def fail_delete(command, **kwargs):
            self.commands.append((command, kwargs))
            if command[:4] == ["/usr/sbin/ip", "link", "del", "ipsec-regression0"]:
                raise RuntimeError("device is busy")
            return SimpleNamespace(returncode=0, stdout="", stderr="")

        with (
            patch.object(mesh_runtime, "Path", side_effect=self.fake_path),
            patch.object(mesh_runtime, "_verify_xfrm_interface"),
            patch.object(mesh_runtime, "_wait_for_connection_sas_to_close"),
            patch.object(mesh_runtime, "_run", side_effect=fail_delete),
        ):
            with self.assertRaisesRegex(RuntimeError, "device is busy"):
                mesh_runtime._apply_ipsec_xfrm_locked(PROFILE, False, "rmesh-regression")

    def test_restart_reuses_serialized_stop_then_start_path(self):
        self.delete_link = True
        def fake_path_for_restart(value):
            return self.fake_path(value)

        with (
            patch.object(mesh_runtime, "Path", side_effect=fake_path_for_restart),
            patch.object(mesh_runtime, "_verify_xfrm_interface"),
            patch.object(mesh_runtime, "_wait_for_connection_sas_to_close"),
            patch.object(mesh_runtime, "prepare_ipsec_xfrm"),
            patch.object(mesh_runtime, "_child_sa_is_installed", return_value=False),
            patch.object(mesh_runtime, "_run", side_effect=self.run_successfully),
            patch.object(mesh_runtime.time, "sleep"),
        ):
            mesh_runtime.apply_ipsec_xfrm(PROFILE, False, "rmesh-regression")
            mesh_runtime.apply_ipsec_xfrm(PROFILE, True, "rmesh-regression")

        commands = [command for command, _ in self.commands]
        delete = commands.index(["/usr/sbin/ip", "link", "del", "ipsec-regression0"])
        create = commands.index(["/usr/sbin/ip", "link", "add", "name", "ipsec-regression0", "type", "xfrm", "if_id", "77"])
        self.assertLess(delete, create)


if __name__ == "__main__":
    unittest.main(verbosity=2)
