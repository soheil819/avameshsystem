#!/usr/bin/env python3
"""Exercise installer entry guards using only a temporary lock and sandbox."""
import fcntl
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
GUARDS = {
    "install.sh": "if [ ! -r /etc/os-release ]; then",
    "scripts/install-preview.sh": "command -v sha256sum",
    "scripts/update-release.sh": "# Check before snapshots",
}


class InstallerLock(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.lock = self.root / "install.lock"
        bin_dir = self.root / "bin"
        bin_dir.mkdir()
        (bin_dir / "id").write_text("#!/bin/sh\nprintf '0\\n'\n")
        (bin_dir / "id").chmod(0o755)
        if not shutil.which("flock"):
            # macOS has fcntl locks but no bundled flock command.
            shim = bin_dir / "flock"
            shim.write_text(f"#!{sys.executable}\n"
                            "import fcntl,sys\n"
                            "try: fcntl.flock(int(sys.argv[-1]), fcntl.LOCK_EX | fcntl.LOCK_NB)\n"
                            "except BlockingIOError: sys.exit(1)\n")
            shim.chmod(0o755)
        self.env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}"}
        self.env.pop("AVATUN_UPDATE_LOCK_HELD", None)
        for name in ("tunnelmgr/tunnelctl.py", "vendor/backhaul/bin/backhaul", "vendor/backhaul/SHA256SUMS"):
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
        for name, end in GUARDS.items():
            src = (ROOT / name).read_text().split(end, 1)[0]
            self.assertIn("/run/lock/tunnelmgr-update.lock", src)
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(src.replace("/run/lock/tunnelmgr-update.lock", str(self.lock)) +
                            'printf "guard-passed:%s\\n" "${AVATUN_UPDATE_LOCK_HELD:-0}"\n')

    def run_guard(self, name):
        return subprocess.run(["sh", str(self.root / name)], env=self.env,
                              text=True, capture_output=True, timeout=5)

    def test_independent_installer_and_updater_fail_closed_when_busy(self):
        with self.lock.open("a") as held:
            fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
            for name in GUARDS:
                with self.subTest(name=name):
                    result = self.run_guard(name)
                    self.assertEqual(result.returncode, 75, result.stderr)
                    self.assertNotIn("guard-passed", result.stdout)

    def test_each_entry_acquires_lock_and_marks_nested_calls(self):
        for name in GUARDS:
            with self.subTest(name=name):
                result = self.run_guard(name)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("guard-passed:1", result.stdout)

    def test_nested_preview_can_use_already_held_lock(self):
        result = subprocess.run(
            ["sh", "-c", 'exec 9>>"$1"; flock -n 9 || exit 1; '
             'export AVATUN_UPDATE_LOCK_HELD=1; sh "$2"',
             "fixture", str(self.lock), str(self.root / "scripts/install-preview.sh")],
            env=self.env, text=True, capture_output=True, timeout=5,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("guard-passed:1", result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
