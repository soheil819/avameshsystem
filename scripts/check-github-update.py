#!/usr/bin/env python3
"""Focused tests for selecting the published GitHub update."""
import importlib.util
import io
import json
import os
import pathlib
import re
import signal
import stat
import subprocess
import sys
import time
import tarfile
import tempfile
import urllib.error
import unittest
from types import SimpleNamespace
from unittest.mock import patch

MODULE_PATH = pathlib.Path(__file__).with_name('github-update.py')
SPEC = importlib.util.spec_from_file_location('github_update', MODULE_PATH)
github_update = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(github_update)


class RemoteReleaseTests(unittest.TestCase):
    def test_selects_published_release_tag_when_main_is_behind(self):
        commit = '2c2d1736d5be5f298c360a19f193d02d94f33577'
        responses = [
            {'tag_name': 'delta.03', 'draft': False, 'prerelease': False},
            {'object': {'type': 'commit', 'sha': commit}},
        ]
        with patch.object(github_update, 'request', side_effect=[json.dumps(x).encode() for x in responses]) as request:
            self.assertEqual(github_update.remote_release(), (commit, 'delta.03'))
        self.assertIn('/releases/latest', request.call_args_list[0].args[0])

    def test_beta_ignores_pilots_and_drafts_and_chooses_newer_beta(self):
        commit = 'a' * 40
        replies = [
            {'tag_name':'epsilon.17','draft':False,'prerelease':False},
            [{'tag_name':'epsilon.99','name':'avameshsystem epsilon.99','prerelease':True},
             {'tag_name':'epsilon.98','name':'avameshsystem epsilon.98 (Beta)','prerelease':True,'draft':True},
             {'tag_name':'epsilon.18','name':'avameshsystem epsilon.18 (Beta)','prerelease':True}],
            {'object':{'type':'commit','sha':commit}},
        ]
        with patch.object(github_update,'request',side_effect=[json.dumps(x).encode() for x in replies]):
            self.assertEqual(github_update.remote_release('beta'), (commit, 'epsilon.18'))

    def test_stable_cannot_install_prerelease_and_beta_cannot_install_pilot(self):
        commit = 'b' * 40
        for channel, name in (('stable','avameshsystem epsilon.18 (Beta)'),('beta','avameshsystem epsilon.18')):
            replies=[{'object':{'type':'commit','sha':commit}},
                     {'tag_name':'epsilon.18','name':name,'prerelease':True}]
            with patch.object(github_update,'request',side_effect=[json.dumps(x).encode() for x in replies]):
                with self.assertRaisesRegex(ValueError,'selected update channel'):
                    github_update.release_archive('epsilon.18',commit,channel)

    def test_rejects_unsupported_release_tag(self):
        with patch.object(github_update, 'request', return_value=json.dumps({'tag_name': 'delta.next'}).encode()):
            with self.assertRaisesRegex(ValueError, 'unsupported'):
                github_update.remote_release()

    def test_delta_versions_compare_in_release_order(self):
        self.assertLess(github_update.version_tuple('delta.02'), github_update.version_tuple('delta.03'))

    def test_release_archive_prefers_repository_named_assets(self):
        commit = '2c2d1736d5be5f298c360a19f193d02d94f33577'
        base = 'https://api.github.com/repos/soheil819/avameshsystem/releases/assets/'
        assets = [
            {'name': f'{name}-delta.17.tar.gz{suffix}', 'url': base + ident}
            for name, suffix, ident in (
                ('avaTUN', '', '1'), ('avaTUN', '.sig', '2'),
                ('avameshsystem', '', '3'), ('avameshsystem', '.sig', '4'),
            )
        ]
        responses = [{'object': {'type': 'commit', 'sha': commit}},
                     {'tag_name': 'delta.17', 'draft': False, 'assets': assets}]
        with patch.object(github_update, 'request', side_effect=[json.dumps(x).encode() for x in responses]):
            self.assertEqual(github_update.release_archive('delta.17', commit), ('https://github.com/soheil819/avameshsystem/releases/download/delta.17/avameshsystem-delta.17.tar.gz','https://github.com/soheil819/avameshsystem/releases/download/delta.17/avameshsystem-delta.17.tar.gz.sig'))

    def test_release_archive_accepts_legacy_assets_for_old_releases(self):
        commit = '2c2d1736d5be5f298c360a19f193d02d94f33577'
        base = 'https://api.github.com/repos/soheil819/avameshsystem/releases/assets/'
        assets = [
            {'name': f'avaTUN-delta.16.tar.gz{suffix}', 'url': base + ident}
            for suffix, ident in (('', '1'), ('.sig', '2'))
        ]
        responses = [{'object': {'type': 'commit', 'sha': commit}},
                     {'tag_name': 'delta.16', 'draft': False, 'assets': assets}]
        with patch.object(github_update, 'request', side_effect=[json.dumps(x).encode() for x in responses]):
            self.assertEqual(github_update.release_archive('delta.16', commit), ('https://github.com/soheil819/avameshsystem/releases/download/delta.16/avaTUN-delta.16.tar.gz','https://github.com/soheil819/avameshsystem/releases/download/delta.16/avaTUN-delta.16.tar.gz.sig'))


class PublicUpdateTests(unittest.TestCase):
    def test_missing_token_uses_anonymous_api(self):
        import io
        with tempfile.TemporaryDirectory() as folder, \
             patch.object(github_update,'TOKEN_FILE',pathlib.Path(folder)/'missing'), \
             patch.object(github_update,'TOKEN_KEY',pathlib.Path(folder)/'key'), \
             patch.object(github_update.HTTP,'open',return_value=io.BytesIO(b'{}')) as opening:
            self.assertEqual(github_update.request(github_update.API+'/releases/latest'),b'{}')
            self.assertIsNone(opening.call_args.args[0].get_header('Authorization'))
    def test_expired_optional_token_retries_anonymously(self):
        import io
        url=github_update.API+'/releases/latest'
        error=urllib.error.HTTPError(url,401,'invalid credentials',{},io.BytesIO(b''))
        with patch.object(github_update,'github_token',return_value='optional-token'), \
             patch.object(github_update.HTTP,'open',side_effect=[error,io.BytesIO(b'{}')]) as opening:
            self.assertEqual(github_update.request(url),b'{}')
            self.assertEqual(opening.call_args_list[0].args[0].get_header('Authorization'),'Bearer optional-token')
            self.assertIsNone(opening.call_args_list[1].args[0].get_header('Authorization'))
    def test_public_archive_never_sends_token(self):
        import io
        with patch.object(github_update,'github_token',return_value='optional-token'), \
             patch.object(github_update.HTTP,'open',return_value=io.BytesIO(b'archive')) as opening:
            url='https://github.com/soheil819/avameshsystem/releases/download/epsilon.29/avameshsystem-epsilon.29.tar.gz'
            self.assertEqual(github_update.request(url,'application/octet-stream'),b'archive')
            self.assertIsNone(opening.call_args.args[0].get_header('Authorization'))


class UpdateTimeoutBudgetTests(unittest.TestCase):
    def test_write_status_does_not_follow_attacker_controlled_temp_symlink(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            status = root / 'github-update.json'
            victim = root / 'protected-target'
            victim.write_text('leave this intact')
            (root / 'github-update.json.tmp').symlink_to(victim)
            with patch.object(github_update, 'STATUS', status):
                github_update.write_status({'state': 'queued', 'update_available': True})
            self.assertEqual(victim.read_text(), 'leave this intact')
            self.assertEqual(json.loads(status.read_text())['state'], 'queued')

    def test_update_staging_requires_non_writable_root_owned_directory(self):
        candidate = pathlib.Path('/var/cache')
        self.assertEqual(github_update.UPDATE_STAGING_PARENT, candidate)
        metadata = SimpleNamespace(st_mode=stat.S_IFDIR | 0o755, st_uid=0)
        with patch.object(github_update, 'UPDATE_STAGING_PARENT', candidate), \
             patch.object(type(candidate), 'lstat', return_value=metadata):
            self.assertEqual(github_update.root_only_staging_parent(), '/var/cache')
        writable = SimpleNamespace(st_mode=stat.S_IFDIR | 0o777, st_uid=0)
        with patch.object(github_update, 'UPDATE_STAGING_PARENT', candidate), \
             patch.object(type(candidate), 'lstat', return_value=writable):
            with self.assertRaisesRegex(RuntimeError, 'non-writable root-owned'):
                github_update.root_only_staging_parent()
        user_owned = SimpleNamespace(st_mode=stat.S_IFDIR | 0o755, st_uid=os.getuid())
        with patch.object(github_update, 'UPDATE_STAGING_PARENT', candidate), \
             patch.object(type(candidate), 'lstat', return_value=user_owned):
            with self.assertRaisesRegex(RuntimeError, 'non-writable root-owned'):
                github_update.root_only_staging_parent()

    def test_update_staging_rejects_writable_or_symlink_ancestor(self):
        candidate = pathlib.Path('/var/cache')
        good = SimpleNamespace(st_mode=stat.S_IFDIR | 0o755, st_uid=0)
        for bad in (SimpleNamespace(st_mode=stat.S_IFDIR | 0o775, st_uid=0),
                    SimpleNamespace(st_mode=stat.S_IFLNK | 0o777, st_uid=0)):
            with self.subTest(bad=bad), patch.object(github_update, 'UPDATE_STAGING_PARENT', candidate), \
                 patch.object(type(candidate), 'lstat', autospec=True,
                              side_effect=lambda path: bad if path == pathlib.Path('/var') else good):
                with self.assertRaisesRegex(RuntimeError, 'non-writable root-owned'):
                    github_update.root_only_staging_parent()

    def test_signed_archive_extraction_capacity_fails_before_writes(self):
        # A compressible fixture mimics the disparity between archive and
        # extracted size. No real network, filesystem pressure, or installer.
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            archive = root / 'fixture.tar.gz'
            destination = root / 'out'
            destination.mkdir()
            payload = b'0' * (2 * 1024 * 1024)
            with tarfile.open(archive, 'w:gz') as bundle:
                member = tarfile.TarInfo('fixture.bin')
                member.size = len(payload)
                bundle.addfile(member, io.BytesIO(payload))
            reserve = github_update.UPDATE_STAGING_RESERVE_BYTES
            with patch.object(github_update.shutil, 'disk_usage', return_value=SimpleNamespace(free=reserve + len(payload) - 1)):
                with self.assertRaisesRegex(RuntimeError, 'No installer was started'):
                    github_update.safe_extract(archive, destination)
            self.assertEqual(list(destination.iterdir()), [])
            with patch.object(github_update.shutil, 'disk_usage', return_value=SimpleNamespace(free=reserve + len(payload))):
                github_update.safe_extract(archive, destination)
            self.assertEqual((destination / 'fixture.bin').read_bytes(), payload)

    def test_request_deadline_bounds_slow_trickled_response(self):
        class SlowResponse:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                while True:
                    time.sleep(0.02)

        started = time.monotonic()
        with patch.object(github_update.HTTP, 'open', return_value=SlowResponse()):
            with self.assertRaisesRegex(TimeoutError, 'total deadline'):
                github_update.request('https://example.test/slow', timeout=0.25)
        self.assertLess(time.monotonic() - started, 1.0)

    def test_request_deadline_also_bounds_slow_rate_limit_error_body(self):
        class SlowResponse:
            def read(self, _limit=-1):
                while True:
                    time.sleep(0.02)

            def close(self):
                return None

        error = urllib.error.HTTPError(
            'https://example.test/limited', 403, 'Forbidden', {}, SlowResponse())
        started = time.monotonic()
        with patch.object(github_update.HTTP, 'open', side_effect=error):
            with self.assertRaisesRegex(TimeoutError, 'total deadline'):
                github_update.request('https://example.test/limited', timeout=0.25)
        self.assertLess(time.monotonic() - started, 1.0)

    def test_request_refuses_to_delay_an_existing_process_alarm(self):
        previous_handler = signal.getsignal(signal.SIGALRM)
        signal.signal(signal.SIGALRM, lambda *_args: None)
        signal.setitimer(signal.ITIMER_REAL, 5)
        try:
            with self.assertRaisesRegex(RuntimeError, 'another process alarm'):
                github_update.request('https://example.test/slow', timeout=0.25)
            remaining = signal.getitimer(signal.ITIMER_REAL)[0]
            self.assertGreater(remaining, 4.0)
        finally:
            signal.setitimer(signal.ITIMER_REAL, 0)
            signal.signal(signal.SIGALRM, previous_handler)

    def test_install_leaves_graceful_deadline_to_systemd_for_rollback(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            installed_app = root / 'installed' / 'tunnelctl.py'
            installed_app.parent.mkdir()
            installed_app.write_text('APP_VERSION="delta.19"\n')
            status_path = root / 'status.json'
            archive_payload = io.BytesIO()
            with tarfile.open(fileobj=archive_payload, mode='w:gz') as archive:
                for name, content in (
                    ('release/scripts/update-release.sh', b'#!/bin/sh\nexit 0\n'),
                    ('release/tunnelmgr/tunnelctl.py', b'APP_VERSION="delta.20"\n'),
                ):
                    member = tarfile.TarInfo(name)
                    member.size = len(content)
                    archive.addfile(member, io.BytesIO(content))

            status_writes = []
            requested_tempdirs = []
            make_tempdir = tempfile.TemporaryDirectory
            def secure_tempdir(*args, **kwargs):
                requested_tempdirs.append(kwargs.get('dir'))
                kwargs['dir'] = folder
                return make_tempdir(*args, **kwargs)
            def execute_release(argv, **kwargs):
                handler = signal.getsignal(signal.SIGTERM)
                self.assertTrue(callable(handler))
                self.assertIsNot(handler, signal.SIG_IGN)
                installed_app.write_text('APP_VERSION="delta.20"\n')
                return SimpleNamespace(returncode=0, stdout='', stderr='')

            with (patch.object(github_update, 'STATUS', status_path),
                  patch.object(github_update, 'INSTALLED_APP', installed_app),
                  patch.object(github_update, 'check', return_value={
                      'state': 'available', 'update_available': True,
                      'latest_version': 'delta.20', 'archive_url': 'https://example.test/archive',
                      'signature_url': 'https://example.test/signature',
                  }),
                  patch.object(github_update, 'request', side_effect=[archive_payload.getvalue(), b'signature']),
                  patch.object(github_update, 'verify_release_archive'),
                  patch.object(github_update, 'root_only_staging_parent', return_value='/var/cache'),
                  patch.object(github_update.tempfile, 'TemporaryDirectory', side_effect=secure_tempdir),
                  patch.object(github_update, 'write_status', side_effect=lambda data: status_writes.append(dict(data))),
                  patch.object(github_update.subprocess, 'run', side_effect=execute_release) as run):
                github_update.install()

            self.assertNotIn('timeout', run.call_args.kwargs)
            self.assertEqual(requested_tempdirs, ['/var/cache'])
            self.assertIsNot(signal.getsignal(signal.SIGTERM), signal.SIG_IGN)
            self.assertEqual(status_writes[-1]['state'], 'updated')
            self.assertEqual(status_writes[-1]['current_version'], 'delta.20')

    def test_sigterm_waits_for_release_rollback_then_marks_update_failed(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            installed_app = root / 'installed' / 'tunnelctl.py'
            installed_app.parent.mkdir()
            installed_app.write_text('APP_VERSION="delta.19"\n')
            status_path = root / 'status.json'
            archive_payload = io.BytesIO()
            with tarfile.open(fileobj=archive_payload, mode='w:gz') as archive:
                for name, content in (
                    ('release/scripts/update-release.sh', b'#!/bin/sh\nexit 0\n'),
                    ('release/tunnelmgr/tunnelctl.py', b'APP_VERSION="delta.20"\n'),
                ):
                    member = tarfile.TarInfo(name)
                    member.size = len(content)
                    archive.addfile(member, io.BytesIO(content))

            status_writes = []
            def terminate_child(argv, **kwargs):
                handler = signal.getsignal(signal.SIGTERM)
                self.assertTrue(callable(handler))
                handler(signal.SIGTERM, None)
                # The shell's EXIT trap restored the installed version before
                # it returned the signal status to its waiting Python parent.
                self.assertEqual(installed_app.read_text(), 'APP_VERSION="delta.19"\n')
                return SimpleNamespace(returncode=143,
                                       stdout='AVATUN_ROLLBACK_COMPLETED\n',
                                       stderr='rollback completed')
            make_tempdir = tempfile.TemporaryDirectory
            def tempdir_in_fixture(prefix, dir):
                self.assertEqual(dir, '/var/cache')
                return make_tempdir(prefix=prefix, dir=folder)

            with (patch.object(github_update, 'STATUS', status_path),
                  patch.object(github_update, 'INSTALLED_APP', installed_app),
                  patch.object(github_update, 'check', return_value={
                      'state': 'available', 'update_available': True,
                      'latest_version': 'delta.20', 'archive_url': 'https://example.test/archive',
                      'signature_url': 'https://example.test/signature',
                  }),
                  patch.object(github_update, 'request', side_effect=[archive_payload.getvalue(), b'signature']),
                  patch.object(github_update, 'verify_release_archive'),
                  patch.object(github_update, 'root_only_staging_parent', return_value='/var/cache'),
                  patch.object(github_update.tempfile, 'TemporaryDirectory', side_effect=tempdir_in_fixture),
                  patch.object(github_update, 'write_status', side_effect=lambda data: status_writes.append(dict(data))),
                  patch.object(github_update.subprocess, 'run', side_effect=terminate_child)):
                with self.assertRaisesRegex(RuntimeError, 'rollback completed'):
                    github_update.install()

            self.assertEqual(status_writes[-1]['state'], 'error')
            self.assertIn('rollback completed', status_writes[-1]['error'])

    def test_sigterm_does_not_claim_rollback_when_child_did_not_confirm_it(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            installed_app = root / 'installed' / 'tunnelctl.py'
            installed_app.parent.mkdir()
            installed_app.write_text('APP_VERSION="delta.19"\n')
            status_path = root / 'status.json'
            archive_payload = io.BytesIO()
            with tarfile.open(fileobj=archive_payload, mode='w:gz') as archive:
                for name, content in (
                    ('release/scripts/update-release.sh', b'#!/bin/sh\nexit 0\n'),
                    ('release/tunnelmgr/tunnelctl.py', b'APP_VERSION="delta.20"\n'),
                ):
                    member = tarfile.TarInfo(name)
                    member.size = len(content)
                    archive.addfile(member, io.BytesIO(content))
            status_writes = []
            make_tempdir = tempfile.TemporaryDirectory
            def tempdir_in_fixture(prefix, dir):
                self.assertEqual(dir, '/var/cache')
                return make_tempdir(prefix=prefix, dir=folder)
            def terminate_child(*_args, **_kwargs):
                github_update.signal.getsignal(signal.SIGTERM)(signal.SIGTERM, None)
                return SimpleNamespace(returncode=1, stdout='', stderr='service restart failed')
            with (patch.object(github_update, 'STATUS', status_path),
                  patch.object(github_update, 'INSTALLED_APP', installed_app),
                  patch.object(github_update, 'check', return_value={
                      'state': 'available', 'update_available': True,
                      'latest_version': 'delta.20', 'archive_url': 'https://example.test/archive',
                      'signature_url': 'https://example.test/signature',
                  }),
                  patch.object(github_update, 'request', side_effect=[archive_payload.getvalue(), b'signature']),
                  patch.object(github_update, 'verify_release_archive'),
                  patch.object(github_update, 'root_only_staging_parent', return_value='/var/cache'),
                  patch.object(github_update.tempfile, 'TemporaryDirectory', side_effect=tempdir_in_fixture),
                  patch.object(github_update, 'write_status', side_effect=lambda data: status_writes.append(dict(data))),
                  patch.object(github_update.subprocess, 'run', side_effect=terminate_child)):
                with self.assertRaisesRegex(RuntimeError, 'rollback completion could not be confirmed'):
                    github_update.install()
            self.assertEqual(status_writes[-1]['state'], 'error')
            self.assertIn('service restart failed', status_writes[-1]['error'])

    def test_sigterm_reaches_real_shell_and_finishes_rollback_before_parent_exit(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            installer = root / 'installer.sh'
            state = root / 'installed-version'
            started = root / 'installer-started'
            state.write_text('delta.19')
            installer.write_text(
                f"trap 'printf delta.19 > {str(state)!r}; echo rollback completed >&2; echo AVATUN_ROLLBACK_COMPLETED; exit 143' TERM\n"
                f"printf delta.20 > {str(state)!r}\n"
                f": > {str(started)!r}\n"
                "while :; do sleep 0.05; done\n")
            runner = root / 'runner.py'
            runner.write_text(f'''import importlib.util, pathlib
spec=importlib.util.spec_from_file_location('github_update', {str(MODULE_PATH)!r})
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
try:
    module.run_release_installer(pathlib.Path({str(installer)!r}))
except RuntimeError as error:
    print(error)
''')
            process = subprocess.Popen([sys.executable, str(runner)], cwd=root, text=True,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                       start_new_session=True)
            try:
                deadline = time.monotonic() + 5
                while not started.exists() and time.monotonic() < deadline:
                    if process.poll() is not None:
                        break
                    time.sleep(0.01)
                self.assertTrue(started.exists(), 'release shell never reached its transaction')
                os.killpg(process.pid, signal.SIGTERM)
                stdout, stderr = process.communicate(timeout=5)
            finally:
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait(timeout=5)
            self.assertEqual(process.returncode, 0, stdout + stderr)
            self.assertIn('rollback completed', stdout)
            self.assertEqual(state.read_text(), 'delta.19')

    def test_updater_and_systemd_budgets_cover_health_loop_with_margins(self):
        root = pathlib.Path(__file__).resolve().parents[1]
        updater_source = pathlib.Path(__file__).with_name('github-update.py').read_text()
        release_source = pathlib.Path(__file__).with_name('update-release.sh').read_text()
        service_source = (root / 'packaging/systemd/tunnelmgr-github-update.service').read_text()

        health_block = release_source.split('health_attempt=0', 1)[1].split(
            'done && [ "$health_ok" -eq 1 ]', 1)[0]
        attempts = int(re.search(r'health_attempt" -ge (\d+)', health_block).group(1))
        max_probe_seconds = int(re.search(r'--max-time (\d+)', health_block).group(1))
        retry_gap_seconds = int(re.search(r'\bsleep (\d+)', health_block).group(1))
        health_budget = attempts * max_probe_seconds + (attempts - 1) * retry_gap_seconds
        start_timeout = int(re.search(r'^TimeoutStartSec=(\d+)$', service_source, re.M).group(1))
        stop_timeout = int(re.search(r'^TimeoutStopSec=(\d+)$', service_source, re.M).group(1))
        bounded_network_and_verify = (
            github_update.UPDATE_METADATA_REQUEST_LIMIT * github_update.GITHUB_REQUEST_TIMEOUT_SECONDS
            + github_update.RELEASE_ARCHIVE_DOWNLOAD_TIMEOUT_SECONDS
            + github_update.RELEASE_SIGNATURE_DOWNLOAD_TIMEOUT_SECONDS
            + github_update.RELEASE_SIGNATURE_VERIFY_TIMEOUT_SECONDS
        )

        self.assertEqual(health_budget, 208)
        self.assertEqual(start_timeout, github_update.UPDATE_START_TIMEOUT_SECONDS)
        self.assertEqual(stop_timeout, github_update.UPDATE_STOP_TIMEOUT_SECONDS)
        self.assertEqual(github_update.UPDATE_METADATA_REQUEST_LIMIT, 13)
        self.assertEqual(bounded_network_and_verify, 530)
        self.assertGreaterEqual(start_timeout - health_budget - bounded_network_and_verify, 1962)
        self.assertGreaterEqual(start_timeout + stop_timeout, 3600)
        self.assertIn('Do not impose subprocess.run(timeout=...)', updater_source)


class PrivilegedUpdaterEnvironmentTests(unittest.TestCase):
    def test_service_and_bootstrap_use_root_owned_cache_and_isolated_python(self):
        root = pathlib.Path(__file__).resolve().parents[1]
        service = (root / 'packaging/systemd/tunnelmgr-github-update.service').read_text()
        self.assertIn('User=root\nGroup=root\n', service)
        self.assertIn('RuntimeDirectory=tunnelmgr-github-update\n', service)
        self.assertIn('RuntimeDirectoryMode=0700\n', service)
        self.assertIn('Environment=HOME=/root\n', service)
        self.assertIn('Environment=XDG_CACHE_HOME=/run/tunnelmgr-github-update\n', service)
        self.assertIn('Environment=PYTHONNOUSERSITE=1\n', service)
        self.assertIn('ExecStart=/usr/bin/python3 -I /opt/tunnelmgr/scripts/github-update.py install', service)

        for name in ('update-release.sh', 'github-update-bootstrap.sh'):
            source = (root / 'scripts' / name).read_text()
            with self.subTest(name=name):
                self.assertNotIn('HOME=/var/lib/tunnelmgr', source)
                self.assertIn('unset PYTHONHOME PYTHONPATH PYTHONUSERBASE PYTHONSTARTUP', source)
                self.assertIn('export HOME PYTHONNOUSERSITE=1', source)
                self.assertNotRegex(source, r'(?<!/)\bpython3 (?=- |"\$stage/github-update\.py")')
                self.assertNotRegex(source, r'/usr/bin/python3 (?!-I )')
                self.assertRegex(source, r'/usr/bin/python3 -I - ')
        release = (root / 'scripts/update-release.sh').read_text()
        self.assertIn('--property=RuntimeDirectory=tunnelmgr-github-update-bootstrap', release)
        self.assertIn('--property=RuntimeDirectoryMode=0700', release)
        self.assertIn('--property=Environment=XDG_CACHE_HOME=/run/tunnelmgr-github-update-bootstrap', release)
        self.assertIn('--property=Environment=HOME=/root', release)
        self.assertIn('--property=Environment=PYTHONNOUSERSITE=1', release)

    def test_isolated_python_keeps_user_site_and_python_environment_disabled(self):
        result = subprocess.run(
            [sys.executable, '-I', '-c',
             'import site, sys; assert sys.flags.isolated and sys.flags.ignore_environment '
             'and sys.flags.no_user_site; assert not site.ENABLE_USER_SITE'],
            check=True, capture_output=True, text=True)
        self.assertEqual(result.stdout, '')


if __name__ == '__main__':
    unittest.main()
