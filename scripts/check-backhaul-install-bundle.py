#!/usr/bin/env python3
"""Check that an installed panel can send a manifest-complete Backhaul bundle."""
import hashlib
import shlex
import sys
import tarfile
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = ROOT / 'vendor/backhaul'
DEST = Path('/opt/tunnelmgr/vendor/backhaul-release')
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'tunnelmgr'))
import tunnelctl


class InstalledBackhaulBundle(unittest.TestCase):
    def test_installer_copies_every_manifest_entry_into_remote_package(self):
        # Model the install copy commands, then run the real archive builder.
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
        with TemporaryDirectory() as folder:
            root = Path(folder)
            for name, content in copied.items():
                target = root / 'vendor/backhaul-release' / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(content)
            import shutil
            shutil.copytree(ROOT / 'vendor/avamesh-readonly', root / 'vendor/avamesh-readonly')
            legacy = root / 'vendor/backhaul/bin/backhaul'
            legacy.parent.mkdir(parents=True)
            legacy.write_bytes(b'old runtime fixture')
            for source in (ROOT / 'scripts').iterdir():
                if source.is_file():
                    target = root / 'scripts' / source.name
                    target.parent.mkdir(exist_ok=True)
                    target.touch()
            signers = root / 'packaging/avaTUN-release-allowed-signers'
            signers.parent.mkdir()
            signers.touch()

            def receive_archive(argv, *, input, capture_output, timeout):
                if argv[-1] == 'sh -s':
                    self.assertEqual(input, (root / 'scripts/check-strongswan-preflight.sh').read_bytes())
                    return SimpleNamespace(returncode=0, stdout=b'AVATUN_IPSEC_PREFLIGHT_OK\n', stderr=b'')
                payload = root / 'fixture.tar.gz'
                payload.write_bytes(input)
                with tarfile.open(payload, mode='r:gz') as archive:
                    self.assertIn('scripts/check-strongswan-preflight.sh', archive.getnames())
                    self.assertEqual(archive.extractfile('vendor/backhaul/SHA256SUMS').read(), manifest)
                    for line in manifest.decode().splitlines():
                        digest, name = line.split('  ', 1)
                        member = archive.extractfile('vendor/backhaul/' + name)
                        self.assertEqual(hashlib.sha256(member.read()).hexdigest(), digest, name)
                    self.assertFalse(any(name.startswith('vendor/backhaul-release/') for name in archive.getnames()))
                return SimpleNamespace(returncode=0, stdout=b'fixture installed')

            with (patch.object(tunnelctl, '__file__', root / 'tunnelmgr/tunnelctl.py'),
                  patch.object(tunnelctl, 'privileged', return_value={'ok': True, 'config': {}}),
                  patch.object(tunnelctl, 'slave_package_lock', return_value={}),
                  patch.object(tunnelctl, 'ssh_argv', return_value=['fixture-ssh']),
                  patch.object(tunnelctl, 'server_remote', return_value={'app_version': tunnelctl.APP_VERSION}),
                  patch.object(tunnelctl, 'subprocess', SimpleNamespace(run=receive_archive))):
                self.assertTrue(tunnelctl.install_remote({})['ok'])


if __name__ == '__main__':
    unittest.main()
