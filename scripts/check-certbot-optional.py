#!/usr/bin/env python3
"""Regression tests for upgrading a managed node with a legacy Certbot pin."""
import ast
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("sync", ROOT / "scripts/sync-dependencies.py")
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)


class OptionalCertbot(unittest.TestCase):
    def run_lock(self, packages):
        queried = []
        release = {"ID": "ubuntu", "VERSION_CODENAME": "resolute"}
        current = {"certbot": "4.0.0-4ubuntu0.1", "python3-certbot": "4.0.0-4ubuntu0.1", "curl": "8.0-1"}
        versions = {key: [value, "4.0.0-4"] for key, value in current.items()}
        versions["curl"].append("8.0-2")

        def installed(name):
            queried.append(name)
            return current.get(name)

        def apt(args):
            self.assertEqual(args[-1:], ["curl=8.0-2"])
            current["curl"] = "8.0-2"

        with tempfile.TemporaryDirectory() as temp:
            lock = Path(temp) / "legacy.json"
            lock.write_text(json.dumps({"central_os": release, "packages": packages}))
            with (patch.object(sync.os, "geteuid", return_value=0),
                  patch.object(sync.platform, "freedesktop_os_release", return_value=release),
                  patch.object(sync, "installed_version", side_effect=installed),
                  patch.object(sync, "available_versions", side_effect=versions.get) as available,
                  patch.object(sync, "run_apt", side_effect=apt) as run):
                sync.main(lock)
                self.assertNotIn("certbot", queried)
                self.assertNotIn("python3-certbot", queried)
                self.assertNotIn("certbot", [call.args[0] for call in available.call_args_list])
                self.assertEqual(run.call_count, int("curl" in packages))
                self.assertEqual(current["certbot"], "4.0.0-4ubuntu0.1")
                self.assertEqual(current["python3-certbot"], "4.0.0-4ubuntu0.1")

    def test_old_lock_only_syncs_required_packages(self):
        self.run_lock({"certbot": "4.0.0-4", "python3-certbot": "4.0.0-4", "curl": "8.0-2"})

    def test_certbot_only_lock_never_calls_apt(self):
        self.run_lock({"certbot": "4.0.0-4"})

    def test_new_lock_and_install_do_not_require_certbot(self):
        module = ast.parse((ROOT / "tunnelmgr/tunnelctl.py").read_text())
        packages = next(ast.literal_eval(stmt.value) for stmt in module.body
                        if isinstance(stmt, ast.Assign)
                        and any(isinstance(target, ast.Name) and target.id == "SLAVE_SYNC_PACKAGES"
                                for target in stmt.targets))
        for package in ("certbot", "python3-certbot"):
            self.assertNotIn(package, packages)
        self.assertNotIn("certbot", (ROOT / "scripts/install-preview.sh").read_text())


if __name__ == "__main__":
    unittest.main()
