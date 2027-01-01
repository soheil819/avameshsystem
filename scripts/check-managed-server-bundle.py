#!/usr/bin/env python3
"""Check that the managed-server update packages sources, not Python caches."""
import io
import pathlib
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import subprocess

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl
from tunnelctl import remote_bundle_files


class ManagedBundleChecks(unittest.TestCase):
    def test_root_only_bytecode_is_not_a_package_input(self):
        with tempfile.TemporaryDirectory() as work:
            folder=pathlib.Path(work)
            expected=['tunnelctl.py','nested/xray_profiles.py','nested/template.json']
            ignored=['__pycache__/xray_profiles.cpython-314.pyc',
                     'nested/__pycache__/skip-even-if-unexpected.txt',
                     'nested/legacy.pyc','nested/legacy.pyo']
            for name in expected+ignored:
                path=folder/name
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_bytes(b'fixture')
                if name in ignored:path.chmod(0)
            target=io.BytesIO()
            with tarfile.open(fileobj=target,mode='w:gz') as archive:
                for path in remote_bundle_files(folder):
                    archive.add(path,arcname=str(path.relative_to(folder)))
            target.seek(0)
            with tarfile.open(fileobj=target,mode='r:gz') as archive:
                self.assertEqual(sorted(expected),sorted(archive.getnames()))

    def test_real_central_bundle_contains_go_installer_and_both_architectures(self):
        # Exercise the actual install_remote packaging entry point; no SSH.
        captured=[]
        def remote_run(argv, **kwargs):
            with tarfile.open(fileobj=io.BytesIO(kwargs['input']), mode='r:gz') as archive:
                captured.extend(archive.getnames())
            return subprocess.CompletedProcess(argv,0,b'installed',b'')
        with patch.object(tunnelctl,'remote_ipsec_preflight',return_value={'ok':True,'mode':'isolated-mmd'}), \
             patch.object(tunnelctl,'ssh_argv',return_value=['ssh']), \
             patch.object(tunnelctl,'server_remote',return_value={'app_version':tunnelctl.APP_VERSION}), \
             patch.object(tunnelctl.subprocess,'run',side_effect=remote_run):
            self.assertTrue(tunnelctl.install_remote({})['ok'])
        for path in ('vendor/backhaul/SHA256SUMS','vendor/backhaul/bin/backhaul','vendor/backhaul/scripts/backhaul-manager.py','scripts/install-go-readonly.sh','vendor/avamesh-readonly/SHA256SUMS',
                     'vendor/avamesh-readonly/avamesh-readonly-linux-amd64','vendor/avamesh-readonly/avamesh-readonly-linux-arm64'):
            self.assertIn(path,captured)

    def test_preflight_timeout_is_reported_without_starting_installer(self):
        with patch.object(tunnelctl, 'remote_ipsec_preflight', side_effect=subprocess.TimeoutExpired(['fixture-secret'], 20)), \
             patch.object(tunnelctl.subprocess, 'run') as ssh:
            with self.assertRaisesRegex(RuntimeError, 'preflight timed out before the installer started') as error:
                tunnelctl.install_remote({})
            self.assertNotIn('fixture-secret', str(error.exception))
            ssh.assert_not_called()

    def test_ssh_exit_without_output_does_not_claim_installation_stopped(self):
        with patch.object(tunnelctl, 'remote_ipsec_preflight', return_value={'ok':True,'mode':'isolated-mmd'}), \
             patch.object(tunnelctl, 'ssh_argv', return_value=['fixture-ssh']), \
             patch.object(tunnelctl, 'server_remote') as verified, \
             patch.object(tunnelctl.subprocess, 'run', return_value=subprocess.CompletedProcess(['fixture-ssh'],255,b'',b'')) as ssh:
            with self.assertRaisesRegex(tunnelctl.ManagedUpdateOutcomeUnknown, r'confirmed result \(exit 255\)'):
                tunnelctl.install_remote({})
            self.assertEqual(ssh.call_count,1)
            verified.assert_not_called()

    def test_missing_backhaul_distribution_fails_before_remote_install(self):
        root=pathlib.Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as work:
            folder=pathlib.Path(work)
            (folder/'scripts').symlink_to(root/'scripts')
            (folder/'vendor').mkdir()
            (folder/'vendor/avamesh-readonly').symlink_to(root/'vendor/avamesh-readonly')
            with patch.object(tunnelctl,'__file__',str(folder/'tunnelmgr/tunnelctl.py')), \
                 patch.object(tunnelctl,'remote_ipsec_preflight',return_value={'ok':True,'mode':'isolated-mmd'}), \
                 patch.object(tunnelctl.subprocess,'run') as ssh:
                with self.assertRaisesRegex(RuntimeError,'Central Backhaul distribution'):
                    tunnelctl.install_remote({})
                ssh.assert_not_called()

    def test_missing_go_bundle_fails_before_remote_install(self):
        with tempfile.TemporaryDirectory() as work:
            root=pathlib.Path(work)
            (root/'scripts').mkdir()
            for path in (pathlib.Path(__file__).resolve().parents[1]/'scripts').iterdir():
                if path.is_file(): (root/'scripts'/path.name).touch()
            with patch.object(tunnelctl,'__file__',str(root/'tunnelmgr/tunnelctl.py')), \
                 patch.object(tunnelctl,'remote_ipsec_preflight',return_value={'ok':True,'mode':'isolated-mmd'}), \
                 patch.object(tunnelctl.subprocess,'run') as ssh:
                with self.assertRaisesRegex(RuntimeError,'complete native Go distribution bundle'):
                    tunnelctl.install_remote({})
                ssh.assert_not_called()


if __name__=='__main__':
    unittest.main()
