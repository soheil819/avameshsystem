#!/usr/bin/env python3
"""Offline regression for the unprivileged signed-release preparation flow."""
import io
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
TAG = "epsilon.01"
NAMESPACE = "avaTUN-release@avameshsystem"


class SignedInstall(unittest.TestCase):
    def setUp(self):
        session = tempfile.TemporaryDirectory()
        self.addCleanup(session.cleanup)
        self.work = Path(session.name)
        self.key = self.work / "test-key"
        self.keygen = shutil.which("ssh-keygen")
        if not self.keygen:
            self.skipTest("OpenSSH is required")
        self.run_checked(self.keygen, "-q", "-t", "ed25519", "-N", "", "-f", str(self.key))
        pubkey = self.key.with_suffix(".pub").read_text().strip()
        real = (ROOT / "scripts/install-from-github.sh").read_text()
        pinned = (ROOT / "packaging/avaTUN-release-allowed-signers").read_text().strip()
        self.assertIn(f"ALLOWED_SIGNER='{pinned}'", real)
        self.helper = self.work / "helper.sh"
        self.helper.write_text(re.sub(r"^ALLOWED_SIGNER=.*$", f"ALLOWED_SIGNER='release@avameshsystem {pubkey}'", real, flags=re.M))
        bin_dir = self.work / "bin"
        bin_dir.mkdir()
        (bin_dir / "id").write_text("#!/bin/sh\n[ \"$1\" = -u ] || exit 1\nprintf '%s\\n' \"${MOCK_ID:-1000}\"\n")
        (bin_dir / "curl").write_text("""#!/bin/sh
set -eu
out=
for arg in "$@"; do
  if [ "$out" = next ]; then out=$arg; continue; fi
  case "$arg" in --output) out=next;; https://*) url=$arg;; esac
done
case "$url" in
  */avameshsystem-epsilon.01.tar.gz.sig) cp "$FIXTURE.sig" "$out";;
  */avameshsystem-epsilon.01.tar.gz) cp "$FIXTURE" "$out";;
  *) exit 61;;
esac
""")
        for exe in bin_dir.iterdir():
            exe.chmod(0o700)
        self.archive = self.work / "fixture.tar.gz"
        self.marker = self.work / "installer-was-executed"
        self.env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "TMPDIR": str(self.work), "FIXTURE": str(self.archive)}

    @staticmethod
    def run_checked(*args):
        return subprocess.run(args, check=True, capture_output=True, timeout=20)

    def signed_fixture(self, version=TAG, link=False):
        with tarfile.open(self.archive, "w:gz") as archive:
            operands = {
                "tunnelmgr/tunnelctl.py": f'APP_VERSION="{version}"\n'.encode(),
                "install.sh": f'#!/bin/sh\ntouch "{self.marker}"\n'.encode(),
            }
            for path, body in operands.items():
                member = tarfile.TarInfo(f"avameshsystem-{TAG}/{path}")
                member.size = len(body)
                member.mode = 0o755
                archive.addfile(member, io.BytesIO(body))
            if link:
                member = tarfile.TarInfo(f"avameshsystem-{TAG}/fixture-link")
                member.type = tarfile.SYMTYPE
                member.linkname = "install.sh"
                archive.addfile(member)
        self.run_checked(self.keygen, "-Y", "sign", "-f", str(self.key), "-n", NAMESPACE, str(self.archive))

    def prepare(self, tag=TAG, root=False):
        env = {**self.env, "MOCK_ID": "0"} if root else self.env
        return subprocess.run(["bash", self.helper, tag], env=env, capture_output=True, text=True, timeout=20)

    def test_signed_matching_archive_is_prepared_but_never_run(self):
        self.signed_fixture()
        result = self.prepare()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Verified epsilon.01", result.stdout)
        self.assertEqual(len(list(self.work.glob("avameshsystem-install.*/source/install.sh"))), 1)
        self.assertFalse(self.marker.exists())

    def test_bad_signature_fails_before_extraction(self):
        self.signed_fixture()
        with self.archive.open("ab") as file:
            file.write(b"altered")
        self.assertNotEqual(self.prepare().returncode, 0)
        self.assertFalse(list(self.work.glob("avameshsystem-install.*")))
        self.assertFalse(self.marker.exists())

    def test_signed_wrong_runtime_version_is_rejected(self):
        self.signed_fixture(version="epsilon.02")
        result = self.prepare()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("runtime version does not match", result.stderr)
        self.assertFalse(list(self.work.glob("avameshsystem-install.*")))

    def test_special_file_is_rejected(self):
        self.signed_fixture(link=True)
        result = self.prepare()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Unsupported file type", result.stderr)

    def test_helper_rejects_root_and_invalid_tag(self):
        self.assertIn("without sudo", self.prepare(root=True).stderr)
        self.assertIn("Usage:", self.prepare(tag="main").stderr)

    def test_local_installer_rejects_incomplete_tree(self):
        standalone = self.work / "install.sh"
        shutil.copyfile(ROOT / "install.sh", standalone)
        result = subprocess.run(["sh", standalone], env={**self.env, "MOCK_ID": "0"}, capture_output=True, text=True, timeout=10)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Incomplete install tree", result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
