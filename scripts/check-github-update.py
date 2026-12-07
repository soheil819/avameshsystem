#!/usr/bin/env python3
"""Focused tests for selecting the published GitHub update."""
import importlib.util
import io
import json
import pathlib
import re
import signal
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
            self.assertEqual(github_update.release_archive('delta.17', commit), (base + '3', base + '4'))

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
            self.assertEqual(github_update.release_archive('delta.16', commit), (base + '1', base + '2'))


class UpdateTimeoutBudgetTests(unittest.TestCase):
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

    def test_install_passes_the_expanded_deadline_to_release_subprocess(self):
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
            def execute_release(argv, **kwargs):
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
                  patch.object(github_update, 'write_status', side_effect=lambda data: status_writes.append(dict(data))),
                  patch.object(github_update.subprocess, 'run', side_effect=execute_release) as run):
                github_update.install()

            self.assertEqual(run.call_args.kwargs['timeout'], github_update.RELEASE_INSTALL_TIMEOUT_SECONDS)
            self.assertEqual(status_writes[-1]['state'], 'updated')
            self.assertEqual(status_writes[-1]['current_version'], 'delta.20')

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
        install_timeout = github_update.RELEASE_INSTALL_TIMEOUT_SECONDS
        service_timeout = int(re.search(r'^TimeoutStartSec=(\d+)$', service_source, re.M).group(1))
        bounded_network_and_verify = (
            github_update.UPDATE_METADATA_REQUEST_LIMIT * github_update.GITHUB_REQUEST_TIMEOUT_SECONDS
            + github_update.RELEASE_ARCHIVE_DOWNLOAD_TIMEOUT_SECONDS
            + github_update.RELEASE_SIGNATURE_DOWNLOAD_TIMEOUT_SECONDS
            + github_update.RELEASE_SIGNATURE_VERIFY_TIMEOUT_SECONDS
        )

        self.assertIn('timeout=RELEASE_INSTALL_TIMEOUT_SECONDS', updater_source)
        self.assertEqual(health_budget, 208)
        self.assertGreaterEqual(install_timeout - health_budget, 1500)
        self.assertEqual(github_update.UPDATE_METADATA_REQUEST_LIMIT, 12)
        self.assertEqual(bounded_network_and_verify, 510)
        self.assertGreaterEqual(service_timeout - install_timeout - bounded_network_and_verify, 390)


if __name__ == '__main__':
    unittest.main()
