#!/usr/bin/env python3
"""Offline regression for a panel update after an interrupted Backhaul source edit."""
import base64
import hashlib
import importlib.util
import json
import os
import platform
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('bundled_backhaul', ROOT/'vendor/backhaul/scripts/backhaul-manager.py')
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)
CHECKER = '''import sys, tomllib, pathlib
if sys.argv[1:] == ['-version']:
 print('backhaul fixture ir_spoof');sys.exit(0)
if len(sys.argv)!=4 or sys.argv[1]!='-c' or sys.argv[3]!='-check':sys.exit(4)
cfg=tomllib.loads(pathlib.Path(sys.argv[2]).read_text())
if cfg.get('dialer',{}).get('local_addr')=='invalid':sys.exit(2)
'''


class Recovery(unittest.TestCase):
    def test_distributed_bundle_manifest_is_complete_and_matches_files(self):
        bundle = ROOT/'vendor/backhaul'
        expected = {'LICENSE', 'README.md', 'THIRD_PARTY.txt',
                    'bin/backhaul', 'scripts/backhaul-manager.py'}
        entries = {}
        for line in (bundle/'SHA256SUMS').read_text().splitlines():
            digest, separator, name = line.partition('  ')
            self.assertEqual(separator, '  ')
            self.assertRegex(digest, r'^[0-9a-f]{64}$')
            self.assertNotIn(name, entries)
            entries[name] = digest
        self.assertEqual(set(entries), expected)
        for name, recorded in entries.items():
            path = bundle/name
            self.assertTrue(path.is_file() and not path.is_symlink(), name)
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), recorded, name)

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        base = Path(self.tmp.name)
        checker = base/'checker.py'; checker.write_text(CHECKER)
        core = base/'core'
        elf = bytearray(64); elf[:7] = b'\x7fELF\x02\x01\x01'
        elf[16:18] = (2).to_bytes(2, 'little')
        elf[18:20] = (183 if platform.machine() in ('arm64', 'aarch64') else 62).to_bytes(2, 'little')
        core.write_bytes(elf)
        self.manager = M.Manager(base/'root', [sys.executable, str(checker)])
        self.manager.install(core, M.digest(core))
        self.token = self.manager.generate_secret('demo')
        args = M.parser().parse_args(['create', 'demo', '--mode', 'client', '--transport', 'tcp',
                                      '--peer', '127.0.0.1:18443', '--secret-file', str(self.token)])
        self.manager.create('demo', M.build_config(args), start=True)
        self.core = core

    def interrupt(self, invalid=False):
        manager = self.manager
        state = manager.state()
        config = manager.config_path('demo')
        updated = M.read_config(config)
        updated['dialer']['local_addr'] = 'invalid' if invalid else '192.0.2.10'
        content = M.config_bytes(updated)
        entry = {'name': 'demo', 'old_sha': M.digest(config),
                 'new_sha': hashlib.sha256(content).hexdigest(),
                 'unit_sha': state['tunnels']['demo']['unit_sha256'],
                 'core_sha': state['core_sha256'], 'was_active': True,
                 'old_config': base64.b64encode(config.read_bytes()).decode('ascii')}
        journal = manager.path('/var/lib/backhaul-manager/source-change.json')
        M.atomic_bytes(journal, M.json_bytes(entry), 0o600)
        manager.service('stop', 'demo')
        M.atomic_bytes(config, content, 0o600)
        return journal

    def test_panel_update_recovers_recorded_valid_change_and_restores_service(self):
        with patch.object(self.manager, 'start_service', side_effect=SystemExit('interrupted')):
            with self.assertRaises(SystemExit):
                self.manager.change_source('demo', ['192.0.2.10'])
        journal = self.manager.path('/var/lib/backhaul-manager/source-change.json')
        self.assertTrue(journal.exists())
        self.assertFalse(self.manager.service('is-active', 'demo'))
        self.manager.install(self.core, M.digest(self.core))
        self.assertFalse(journal.exists())
        self.assertEqual(M.digest(self.manager.config_path('demo')),
                         self.manager.state()['tunnels']['demo']['config_sha256'])
        self.assertTrue(self.manager.service('is-active', 'demo'))
        backup_dir = self.manager.path('/var/lib/backhaul-manager')
        self.assertEqual(len(list(backup_dir.glob('source-change-audit-*.json'))), 1)
        self.assertEqual(len(list(backup_dir.glob('source-change-backup-*.toml'))), 1)

    def test_interrupted_rollback_restores_old_hash_and_service(self):
        old = self.manager.config_path('demo').read_bytes()
        journal = self.interrupt()
        state = self.manager.state()
        state['tunnels']['demo']['config_sha256'] = M.digest(self.manager.config_path('demo'))
        self.manager.save_state(state)
        M.atomic_bytes(self.manager.config_path('demo'), old, 0o600)
        self.manager.install(self.core, M.digest(self.core))
        self.assertFalse(journal.exists())
        self.assertEqual(M.digest(self.manager.config_path('demo')),
                         self.manager.state()['tunnels']['demo']['config_sha256'])
        self.assertTrue(self.manager.service('is-active', 'demo'))

    def test_normal_change_retains_private_backup_and_audit(self):
        previous = self.manager.config_path('demo').read_bytes()
        self.manager.change_source('demo', ['192.0.2.10'])
        backup_dir = self.manager.path('/var/lib/backhaul-manager')
        backups = list(backup_dir.glob('source-change-backup-*.toml'))
        audits = list(backup_dir.glob('source-change-audit-*.json'))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_bytes(), previous)
        self.assertEqual(len(audits), 1)
        self.assertEqual(json.loads(audits[0].read_text())['result'], 'committed')

    def test_failed_rollback_restart_keeps_journal_for_next_install(self):
        old = self.manager.config_path('demo').read_bytes()
        with patch.object(self.manager, 'start_service', side_effect=M.ManagerError('startup failed')):
            with self.assertRaisesRegex(M.ManagerError, 'startup failed'):
                self.manager.change_source('demo', ['192.0.2.10'])
        journal = self.manager.path('/var/lib/backhaul-manager/source-change.json')
        self.assertTrue(journal.exists())
        self.assertEqual(self.manager.config_path('demo').read_bytes(), old)
        self.manager.install(self.core, M.digest(self.core))
        self.assertFalse(journal.exists())
        self.assertTrue(self.manager.service('is-active', 'demo'))

    def test_journal_rename_is_followed_by_directory_sync_before_config_write(self):
        directory_fds = set()
        synced = set()
        real_open, real_fsync, real_replace = os.open, os.fsync, os.replace
        journal = self.manager.path('/var/lib/backhaul-manager/source-change.json')
        config = self.manager.config_path('demo')

        def watch_open(path, flags, *args, **kwargs):
            fd = real_open(path, flags, *args, **kwargs)
            if Path(path) == journal.parent:
                directory_fds.add(fd)
            return fd

        def watch_fsync(fd):
            if fd in directory_fds:
                synced.add(fd)
            return real_fsync(fd)

        def watch_replace(source, target):
            if Path(target) == config:
                self.assertTrue(synced, 'journal directory was not synced before config replacement')
            return real_replace(source, target)

        with patch.object(M.os, 'open', side_effect=watch_open), \
             patch.object(M.os, 'fsync', side_effect=watch_fsync), \
             patch.object(M.os, 'replace', side_effect=watch_replace):
            self.manager.change_source('demo', ['192.0.2.10'])

    def test_panel_install_reconciles_legacy_drift_without_journal(self):
        config = self.manager.config_path('demo')
        changed = config.read_bytes() + b'\n# legacy panel edit\n'
        config.write_bytes(changed)
        self.manager.install(self.core, M.digest(self.core))
        self.assertEqual(config.read_bytes(), changed)
        self.assertEqual(self.manager.state()['tunnels']['demo']['config_sha256'], M.digest(config))
        folder = self.manager.path('/var/lib/backhaul-manager')
        backup = list(folder.glob('install-drift-demo-*.toml'))
        audit = list(folder.glob('install-drift-demo-*.json'))
        self.assertEqual(len(backup), 1)
        self.assertEqual(backup[0].read_bytes(), changed)
        self.assertEqual(len(audit), 1)

    def test_panel_rebuild_can_reconcile_only_selected_owned_tunnel(self):
        config = self.manager.config_path('demo')
        config.write_bytes(config.read_bytes() + b'\n# legacy panel edit\n')
        self.manager.reconcile_config_drift('demo')
        self.assertEqual(self.manager.state()['tunnels']['demo']['config_sha256'], M.digest(config))
        with self.assertRaisesRegex(M.ManagerError, 'not owned'):
            self.manager.reconcile_config_drift('unknown')

    def test_normal_delete_does_not_adopt_legacy_drift(self):
        config = self.manager.config_path('demo')
        config.write_bytes(config.read_bytes() + b'\n# legacy panel edit\n')
        old = self.manager.state()['tunnels']['demo']['config_sha256']
        with self.assertRaisesRegex(M.ManagerError, 'changed outside this manager'):
            self.manager.action('delete', 'demo')
        self.assertEqual(self.manager.state()['tunnels']['demo']['config_sha256'], old)
        self.assertTrue(config.exists())
        self.assertFalse(list(self.manager.path('/var/lib/backhaul-manager').glob('install-drift-*')))

    def test_install_rejects_invalid_legacy_config_without_adoption(self):
        config = self.manager.config_path('demo')
        old = self.manager.state()['tunnels']['demo']['config_sha256']
        config.write_bytes(b'not valid toml')
        with self.assertRaises(Exception):
            self.manager.install(self.core, M.digest(self.core))
        self.assertEqual(self.manager.state()['tunnels']['demo']['config_sha256'], old)

    def test_install_rejects_unowned_config_without_adoption(self):
        state = self.manager.state()
        del state['tunnels']['demo']
        self.manager.save_state(state)
        with self.assertRaises(M.ManagerError):
            self.manager.install(self.core, M.digest(self.core))
        self.assertTrue(self.manager.config_path('demo').exists())

    def test_install_rejects_legacy_drift_with_modified_unit(self):
        config = self.manager.config_path('demo')
        config.write_bytes(config.read_bytes() + b'\n# legacy\n')
        self.manager.service_path('demo').write_bytes(b'unknown unit')
        old = self.manager.state()['tunnels']['demo']['config_sha256']
        with self.assertRaisesRegex(M.ManagerError, 'unit changed'):
            self.manager.install(self.core, M.digest(self.core))
        self.assertEqual(self.manager.state()['tunnels']['demo']['config_sha256'], old)

    def test_install_rejects_legacy_drift_with_modified_core(self):
        config = self.manager.config_path('demo')
        config.write_bytes(config.read_bytes() + b'\n# legacy\n')
        self.manager.binary.write_bytes(self.manager.binary.read_bytes() + b'unknown')
        old = self.manager.state()['tunnels']['demo']['config_sha256']
        with self.assertRaisesRegex(M.ManagerError, 'core is unowned|core changed'):
            self.manager.install(self.core, M.digest(self.core))
        self.assertEqual(self.manager.state()['tunnels']['demo']['config_sha256'], old)

    def test_install_rejects_legacy_drift_with_bad_mode(self):
        config = self.manager.config_path('demo')
        config.write_bytes(config.read_bytes() + b'\n# legacy\n')
        config.chmod(0o644)
        old = self.manager.state()['tunnels']['demo']['config_sha256']
        with self.assertRaisesRegex(M.ManagerError, 'ownership or mode'):
            self.manager.install(self.core, M.digest(self.core))
        self.assertEqual(self.manager.state()['tunnels']['demo']['config_sha256'], old)

    def test_install_rejects_inactive_legacy_drift(self):
        config = self.manager.config_path('demo')
        config.write_bytes(config.read_bytes() + b'\n# legacy\n')
        old = self.manager.state()['tunnels']['demo']['config_sha256']
        self.manager.service('stop', 'demo')
        with self.assertRaisesRegex(M.ManagerError, 'inactive'):
            self.manager.install(self.core, M.digest(self.core))
        self.assertEqual(self.manager.state()['tunnels']['demo']['config_sha256'], old)

    def test_rebuild_rejects_missing_state_without_adoption(self):
        self.manager.state_path.unlink()
        with self.assertRaisesRegex(M.ManagerError, 'ordinary local file'):
            self.manager.reconcile_config_drift('demo')
        self.assertFalse(list(self.manager.path('/var/lib/backhaul-manager').glob('install-drift-*')))

    def test_panel_update_rejects_invalid_recorded_config(self):
        journal = self.interrupt(invalid=True)
        state_before = self.manager.state_path.read_bytes()
        config_before = self.manager.config_path('demo').read_bytes()
        with self.assertRaisesRegex(M.ManagerError, 'Pending source change cannot be verified'):
            self.manager.install(self.core, M.digest(self.core))
        self.assertTrue(journal.exists())
        self.assertEqual(self.manager.state_path.read_bytes(), state_before)
        self.assertEqual(self.manager.config_path('demo').read_bytes(), config_before)

    def test_recovery_rejects_bad_config_mode_before_state_or_journal_change(self):
        journal = self.interrupt()
        config = self.manager.config_path('demo')
        config.chmod(0o644)
        state_before = self.manager.state_path.read_bytes()
        journal_before = journal.read_bytes()
        config_before = config.read_bytes()
        with self.assertRaisesRegex(M.ManagerError, 'Pending source change cannot be verified'):
            self.manager.install(self.core, M.digest(self.core))
        self.assertEqual(self.manager.state_path.read_bytes(), state_before)
        self.assertEqual(journal.read_bytes(), journal_before)
        self.assertEqual(config.read_bytes(), config_before)
        self.assertEqual(config.stat().st_mode & 0o777, 0o644)

    def test_recovery_rejects_unowned_tunnel_before_state_or_journal_change(self):
        journal = self.interrupt()
        state = self.manager.state()
        del state['tunnels']['demo']
        self.manager.save_state(state)
        state_before = self.manager.state_path.read_bytes()
        journal_before = journal.read_bytes()
        config = self.manager.config_path('demo')
        config_before = config.read_bytes()
        with self.assertRaisesRegex(M.ManagerError, 'Pending source change cannot be verified'):
            self.manager.install(self.core, M.digest(self.core))
        self.assertEqual(self.manager.state_path.read_bytes(), state_before)
        self.assertEqual(journal.read_bytes(), journal_before)
        self.assertEqual(config.read_bytes(), config_before)

    def test_panel_update_rejects_unit_drift_even_with_recorded_config(self):
        journal = self.interrupt()
        self.manager.service_path('demo').write_bytes(b'unknown unit')
        with self.assertRaisesRegex(M.ManagerError, 'Pending source change cannot be verified'):
            self.manager.install(self.core, M.digest(self.core))
        self.assertTrue(journal.exists())


if __name__ == '__main__':
    unittest.main()
