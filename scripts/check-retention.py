#!/usr/bin/env python3
"""Test backup retention and the operator's rollback CLI in a local fixture."""
import importlib.util
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('retention', ROOT / 'scripts/retention.py')
retention = importlib.util.module_from_spec(spec)
spec.loader.exec_module(retention)


class Retention(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.backup = self.root / 'backups'
        self.backup.mkdir(mode=0o700)

    def snapshot(self, name, version, timestamp):
        p = self.backup / name
        source = p / 'app/tunnelmgr/tunnelctl.py'
        source.parent.mkdir(parents=True)
        source.write_text(f'APP_VERSION="{version}"\n')
        (p / 'ready').touch()
        os.utime(p, (timestamp, timestamp))
        return p

    def test_keeps_two_distinct_recent_versions_and_nothing_unrelated_changes(self):
        d = self.snapshot('release.000001', 'epsilon.14', 1)
        c = self.snapshot('release.000002', 'epsilon.15', 2)
        duplicate = self.snapshot('release.000003', 'epsilon.16', 3)
        latest = self.snapshot('release.000004', 'epsilon.16', 4)
        unrelated = self.backup / 'other-backup'
        unrelated.mkdir()
        retention.prune_snapshots(self.backup)
        self.assertFalse(d.exists())
        self.assertFalse(duplicate.exists())
        self.assertTrue(latest.exists() and c.exists() and unrelated.exists())

    def test_rejects_invalid_paths_and_symlinks(self):
        target = self.snapshot('release.000001', 'epsilon.17', 1)
        link = self.backup / 'release.000002'
        link.symlink_to(target, target_is_directory=True)
        for name in ('../release.000001', '/tmp/release.000001', link.name):
            with self.subTest(name=name), self.assertRaises(RuntimeError):
                retention.resolve_snapshot(self.backup, name)
        self.assertEqual(retention.resolve_snapshot(self.backup, str(target))[2], 'epsilon.17')

    def test_log_budget_preserves_live_logs_and_auth_logs(self):
        logs = self.root / 'logs'
        logs.mkdir()
        for index, name in enumerate(('haproxy.log.2.gz', 'haproxy.log.1', 'haproxy.log', 'auth.log'), 1):
            file = logs / name
            file.write_bytes(bytes(64 * 1024))
            os.utime(file, (index,index))
        budget = sum((logs / n).stat().st_blocks * 512 for n in ('haproxy.log.1', 'haproxy.log'))
        retention.prune_haproxy(logs, budget)
        self.assertFalse((logs / 'haproxy.log.2.gz').exists())
        for name in ('haproxy.log.1', 'haproxy.log', 'auth.log'):
            self.assertEqual((logs / name).stat().st_size, 64 * 1024)

    def fixture_cli(self, fail_target=False):
        target = self.snapshot('release.000001', 'epsilon.16', 1)
        app = self.root / 'application'
        (app / 'scripts').mkdir(parents=True)
        (app / 'tunnelmgr').mkdir()
        (app / 'tunnelmgr/tunnelctl.py').write_text('APP_VERSION="epsilon.17"\n')
        for entry, version in ((app,'live'), (target/'app','old')):
            (entry/'scripts').mkdir(exist_ok=True)
            (entry/'scripts/update-release.sh').write_text(version)
        private = self.root / 'state'
        private.mkdir()
        (private/'state.sqlite3').write_text('preserved database')
        (private/'mfa.key').write_text('preserved MFA')
        (target/'panel-data').mkdir()
        (target/'panel-data/mfa.key').write_text('stale MFA')
        root = self.root / 'tree'
        scripts = root / 'scripts'
        scripts.mkdir(parents=True)
        units = root / 'packaging/systemd'
        units.mkdir(parents=True)
        (units/'tunnelmgr.service').touch()
        (units/'tunnelmgr.timer').touch()
        installed = self.root / 'units'
        installed.mkdir()
        (scripts/'check-strongswan-preflight.sh').write_text('echo AVATUN_IPSEC_PREFLIGHT_OK\n')
        helper = (ROOT/'scripts/retention.py').read_text().replace("'/var/backups/tunnelmgr'",repr(str(self.backup))).replace('if os.geteuid() != 0:', 'if False:')
        (scripts/'retention.py').write_text(helper)
        updater = (ROOT/'scripts/update-release.sh').read_text().replace('install -d -o root -g root', 'install -d')
        for source, replacement in (
            ('/var/backups/tunnelmgr', str(self.backup)),
            ('/run/lock/tunnelmgr-update.lock',str(self.root/'lock')),
            ('/var/lib/tunnelmgr', str(private)),
            ('/opt/tunnelmgr', str(app)),
            ('/etc/systemd/system',str(installed)),
            ('/usr/bin/python3',sys.executable)
        ):
            updater=updater.replace(source,replacement)
        # Existing Backhaul marker logic is tested separately; no live files.
        begin=updater.index('publish_rollback_backhaul_notice(){')
        end=updater.index('\nrestore(){',begin)
        updater=updater[:begin]+'publish_rollback_backhaul_notice(){ :; }\n'+updater[end:]
        cli=scripts/'update-release.sh'
        cli.write_text(updater)
        shim=self.root/'bin'
        shim.mkdir()
        binaries={'id':'printf "0\\n"', 'flock':':', 'systemctl':':', 'sleep':':',
                  'curl': f'''{'! ' if fail_target else ''}grep -q 'epsilon.16' "{app}/tunnelmgr/tunnelctl.py"''' if not fail_target
                          else f'''grep -q 'epsilon.17' "{app}/tunnelmgr/tunnelctl.py"'''}
        for n,body in binaries.items():
            file=shim/n
            file.write_text('#!/bin/sh\n'+body+'\n')
            file.chmod(0o755)
        env={**os.environ,'PATH':str(shim)+':'+os.environ['PATH']}
        env.pop('AVATUN_UPDATE_LOCK_HELD',None)
        return cli, env, app, private

    def test_rollback_replaces_running_binary_without_stopping_it(self):
        before, after = self.root/'before', self.root/'after'
        for d in (before, after):
            (d/'bin').mkdir(parents=True)
        executable=after/'bin/xray'
        shutil.copyfile('/bin/sleep', executable)
        executable.chmod(0o755)
        shutil.copyfile('/bin/echo', before/'bin/xray')
        proc=subprocess.Popen([str(executable), '15'])
        try:
            retention.restore_app(before, after)
            self.assertIsNone(proc.poll())
            self.assertEqual(executable.read_bytes(),(before/'bin/xray').read_bytes())
        finally:
            proc.terminate()
            proc.wait(timeout=5)

    def test_rollback_replaces_nested_active_vendor_binaries(self):
        previous, current = self.root/'previous', self.root/'current'
        paths=('vendor/pango/bin/pangutunnel','vendor/backpack/helpers/xray/xray','libexec/avamesh-readonly')
        processes=[]
        try:
            for name in paths:
                before, after = previous/name, current/name
                before.parent.mkdir(parents=True, exist_ok=True)
                after.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile('/bin/echo', before)
                shutil.copyfile('/bin/sleep', after)
                before.chmod(0o755); after.chmod(0o755)
                processes.append(subprocess.Popen([str(after), '15']))
            retention.restore_app(previous, current)
            for name, process in zip(paths, processes):
                self.assertIsNone(process.poll())
                self.assertEqual((current/name).read_bytes(),(previous/name).read_bytes())
        finally:
            for process in processes:
                process.terminate(); process.wait(timeout=5)

    def test_manual_restore_uses_confirmation_and_preserves_current_mfa(self):
        cli, env, app, private = self.fixture_cli()
        listing=subprocess.run(['sh',cli,'backups'],capture_output=True,text=True,env=env,check=True)
        self.assertIn('release.000001\tepsilon.16',listing.stdout)
        attempt=subprocess.run(['sh',cli,'rollback','release.000001'],input='no\n',capture_output=True,text=True,env=env)
        self.assertNotEqual(attempt.returncode,0)
        self.assertIn('epsilon.17',(app/'tunnelmgr/tunnelctl.py').read_text())
        attempt=subprocess.run(['sh',cli,'rollback','release.000001'],input='RESTORE release.000001\n',capture_output=True,text=True,env=env)
        self.assertEqual(attempt.returncode,0,attempt.stderr)
        self.assertIn('epsilon.16',(app/'tunnelmgr/tunnelctl.py').read_text())
        self.assertEqual((app/'scripts/update-release.sh').read_text(),'live')
        self.assertEqual((private/'mfa.key').read_text(),'preserved MFA')
        self.assertEqual((private/'state.sqlite3').read_text(),'preserved database')

    def test_failed_restore_reapplies_previous_app(self):
        cli, env, app, _ = self.fixture_cli(fail_target=True)
        attempt=subprocess.run(['sh',cli,'rollback','release.000001'],input='RESTORE release.000001\n',capture_output=True,text=True,env=env)
        self.assertNotEqual(attempt.returncode,0)
        self.assertIn('reapplying',attempt.stderr)
        self.assertIn('epsilon.17',(app/'tunnelmgr/tunnelctl.py').read_text())


if __name__ == '__main__':
    unittest.main()
