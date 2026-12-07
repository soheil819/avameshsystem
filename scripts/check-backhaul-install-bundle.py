#!/usr/bin/env python3
"""Check that an installed panel can send a manifest-complete Backhaul bundle."""
import hashlib
import io
import shlex
import tarfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = ROOT / 'vendor/backhaul'
DEST = Path('/opt/tunnelmgr/vendor/backhaul')


class InstalledBackhaulBundle(unittest.TestCase):
    def test_installer_copies_every_manifest_entry_into_remote_package(self):
        # Model the install commands that populate the panel's Backhaul
        # directory; install_remote() later archives this whole directory.
        copied = {}
        for line in (ROOT / 'scripts/install-preview.sh').read_text().splitlines():
            if not line.startswith('install -o root -g root -m ') or 'vendor/backhaul/' not in line:
                continue
            args = shlex.split(line.replace('$ROOT', str(ROOT)))
            sources, target = args[7:-1], Path(args[-1])
            for source in sources:
                relative = Path(source).relative_to(BUNDLE)
                name = str(relative) if target == DEST else str(target.relative_to(DEST))
                copied[name] = Path(source).read_bytes()

        manifest = (BUNDLE / 'SHA256SUMS').read_bytes()
        self.assertEqual(copied.get('SHA256SUMS'), manifest)
        with io.BytesIO() as output:
            with tarfile.open(fileobj=output, mode='w:gz') as archive:
                for name, content in copied.items():
                    member = tarfile.TarInfo('vendor/backhaul/' + name)
                    member.size = len(content)
                    archive.addfile(member, io.BytesIO(content))
            output.seek(0)
            with tarfile.open(fileobj=output, mode='r:gz') as archive:
                for line in manifest.decode().splitlines():
                    digest, name = line.split('  ', 1)
                    member = archive.extractfile('vendor/backhaul/' + name)
                    self.assertIsNotNone(member, name)
                    self.assertEqual(hashlib.sha256(member.read()).hexdigest(), digest, name)


if __name__ == '__main__':
    unittest.main()
