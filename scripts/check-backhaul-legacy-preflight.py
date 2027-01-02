#!/usr/bin/env python3
"""Offline regression for panel updates on servers with standalone Backhaul."""
import importlib.util
import io
import json
import os
import platform
import re
import shlex
import shutil
import sqlite3
import stat
import subprocess
import sys
import tarfile
import tempfile
import threading
from types import SimpleNamespace
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
BUNDLE = ROOT / 'vendor/backhaul'
MANAGER = BUNDLE / 'scripts/backhaul-manager.py'
SPEC = importlib.util.spec_from_file_location('backhaul_manager', MANAGER)
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)

LEGACY_ERROR = 'An unowned Backhaul service exists; refusing installation.'
SKIP_NOTICE = 'Backhaul upgrade skipped:'
ROLLBACK_NOTICE = b'<!-- tunnelmgr:backhaul-upgrade-skipped -->\n'
DELTA18 = '6dbd53dc02b2fba540f89ab6d979cb85b69a84ce'
CHECKER = """
import os,sys
if sys.argv[1:] == ['-version']:
    if os.environ.get('FAIL_CORE_VERSION') == '1':
        sys.exit(1)
    print('Backhaul offline fixture ir_spoof')
else:
    sys.exit(0 if sys.argv[1] == '-c' and sys.argv[3] == '-check' else 1)
"""


class LegacyUpgrade(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.root = self.folder / 'root'
        self.checker = self.folder / 'checker.py'
        self.checker.write_text(CHECKER)
        self.manager = M.Manager(self.root, [sys.executable, str(self.checker)])
        elf = bytearray(64)
        elf[:7] = b'\x7fELF\x02\x01\x01'
        elf[16:18] = (2).to_bytes(2, 'little')
        elf[18:20] = (183 if platform.machine() in ('arm64', 'aarch64') else 62).to_bytes(2, 'little')
        self.source = self.folder / 'new-core'
        self.source.write_bytes(bytes(elf) + b'new')
        self.old_core = self.folder / 'old-core'
        self.old_core.write_bytes(bytes(elf) + b'old')
        self.install_options = ['--root', str(self.root), '--test-core-command',
                                shlex.join([sys.executable, str(self.checker)])]

    def fixture(self, path, content, mode):
        path.parent.mkdir(parents=True, exist_ok=True)
        M.atomic_bytes(path, content, mode)
        return path

    def legacy(self, with_config=True):
        self.fixture(self.manager.service_path('legacy'),
                     b'[Service]\nExecStart=/usr/local/bin/backhaul -c /etc/backhaul/legacy.toml\n', 0o644)
        if with_config:
            self.fixture(self.manager.config_path('legacy'), b'token = "synthetic fixture"\n', 0o600)
        self.manager.service('start', 'legacy')
        self.manager.service('enable', 'legacy')

    def unmanaged_core(self):
        self.fixture(self.manager.binary, self.old_core.read_bytes(), 0o755)
        self.fixture(self.manager.path('/usr/bin/backhaul'), b'other core', 0o755)

    def cli(self, *options):
        return subprocess.run([sys.executable, str(MANAGER), *self.install_options, 'install',
                               '--binary', str(self.source), '--sha256', M.digest(self.source),
                               *options], capture_output=True, text=True, check=False)

    def snapshot(self):
        # The installer may create its lock file. Snapshot every other file's
        # contents, identity and mode without dereferencing any symlink.
        return {path.relative_to(self.root): (path.lstat().st_ino,
                    stat.S_IMODE(path.lstat().st_mode),
                    os.readlink(path) if path.is_symlink() else path.read_bytes())
                for path in self.root.rglob('*') if path.name not in ('lock', 'tunnelmgr-update.lock')
                and (path.is_symlink() or path.is_file())}

    def owned(self):
        self.manager.install(self.old_core, M.digest(self.old_core))
        self.manager.create('owned', {'transport': {'type': 'tcp'}}, start=True)

    def test_strict_install_still_reproduces_the_original_error(self):
        self.legacy(with_config=False)
        self.unmanaged_core()
        before = self.snapshot()
        result = self.cli('--replace-existing', '--previous-sha256', M.digest(self.old_core))
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.strip(), 'Error: ' + LEGACY_ERROR)
        self.assertEqual(self.snapshot(), before)

    def test_legacy_config_unit_and_all_executables_survive_retry(self):
        self.legacy()
        self.unmanaged_core()
        self.fixture(self.manager.path('/usr/local/bin/backhaul.sh'), b'legacy script', 0o755)
        self.fixture(self.manager.path('/etc/systemd/system/unrelated.service'), b'unrelated unit', 0o644)
        self.fixture(self.manager.path('/etc/backhaul/secrets/legacy.token'), b'synthetic secret', 0o600)
        self.manager.path('/etc/backhaul').chmod(0o700)
        before = self.snapshot()
        for attempt in range(2):
            with self.subTest(attempt=attempt):
                result = self.cli('--preserve-legacy')
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(SKIP_NOTICE, result.stdout)
                self.assertEqual(self.snapshot(), before)
                self.assertTrue(self.manager.service('is-active', 'legacy'))
                self.assertTrue(self.manager.service('is-enabled', 'legacy'))
                self.assertFalse(self.manager.state_path.exists())
                self.assertEqual(stat.S_IMODE(self.manager.config_path('legacy').parent.stat().st_mode), 0o700)

    def test_mixed_install_keeps_both_tunnels_active_without_running_recovery(self):
        self.owned()
        self.legacy()
        self.fixture(self.manager.path('/var/lib/backhaul-manager/source-change.json'), b'pending journal', 0o600)
        before = self.snapshot()
        result = self.cli('--preserve-legacy')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(SKIP_NOTICE, result.stdout)
        self.assertEqual(self.snapshot(), before)
        self.assertTrue(self.manager.service('is-active', 'owned'))
        self.assertTrue(self.manager.service('is-active', 'legacy'))

    def test_core_without_a_state_record_is_preserved(self):
        self.unmanaged_core()
        before = self.snapshot()
        result = self.cli('--preserve-legacy')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(SKIP_NOTICE, result.stdout)
        self.assertEqual(self.snapshot(), before)

    def test_legacy_core_symlink_is_preserved(self):
        self.unmanaged_core()
        self.manager.binary.unlink()
        (self.root / 'usr/local/bin/backhaul').symlink_to(self.root / 'usr/bin/backhaul')
        before = self.snapshot()
        result = self.cli('--preserve-legacy')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(SKIP_NOTICE, result.stdout)
        self.assertEqual(self.snapshot(), before)

    def test_systemd_inventory_detects_unit_outside_the_local_unit_directory(self):
        manager = M.Manager()
        installed = subprocess.CompletedProcess([], 0, 'backhaul-other.service enabled enabled\n', '')
        loaded = subprocess.CompletedProcess([], 0, 'backhaul-transient.service loaded active running\n', '')
        empty = subprocess.CompletedProcess([], 0, '', '')
        for responses in ([installed], [empty, loaded]):
            with self.subTest(responses=responses):
                with patch.object(manager, 'command', side_effect=responses):
                    with self.assertRaisesRegex(M.UnownedBackhaulError, LEGACY_ERROR):
                        manager._check_systemd_inventory({'tunnels': {}})

    def test_systemd_inventory_accepts_no_matches_with_unfiltered_listing(self):
        manager = M.Manager()
        ordinary = subprocess.CompletedProcess([], 0, 'sshd.service enabled enabled\n', '')
        with patch.object(manager, 'command', return_value=ordinary) as command:
            manager._check_systemd_inventory({'tunnels': {}})
        self.assertEqual(command.call_count, 2)
        for call in command.call_args_list:
            self.assertNotIn('backhaul*.service', call.args[0])
            self.assertIn('--type=service', call.args[0])

    def test_systemd_inventory_still_rejects_real_command_failure(self):
        manager = M.Manager()
        with patch.object(manager, 'command', side_effect=M.ManagerError('systemd unavailable')):
            with self.assertRaisesRegex(M.ManagerError, 'systemd unavailable'):
                manager._check_systemd_inventory({'tunnels': {}})

    def test_corrupt_state_and_pending_core_swap_are_fatal(self):
        self.legacy()
        for path, content, error in (
                (self.manager.state_path, b'broken json', 'Invalid manager state'),
                (self.manager.path('/usr/local/bin/.backhaul-rollback'), b'old', 'unfinished installation')):
            with self.subTest(path=path.name):
                self.fixture(path, content, 0o600)
                before = self.snapshot()
                result = self.cli('--preserve-legacy')
                self.assertEqual(result.returncode, 1)
                self.assertIn(error, result.stderr)
                self.assertEqual(self.snapshot(), before)
                path.unlink()

    def test_owned_runtime_upgrades_and_failed_validation_rolls_back(self):
        self.owned()
        config = self.manager.config_path('owned')
        unit = self.manager.service_path('owned')
        original = (config.read_bytes(), unit.read_bytes(), self.manager.state())
        self.checker.write_text(CHECKER.replace('sys.exit(0 if', 'sys.exit(2 if'))
        result = self.cli('--preserve-legacy')
        self.assertEqual(result.returncode, 1)
        self.assertIn('exit code 2', result.stderr)
        self.assertEqual(self.manager.binary.read_bytes(), self.old_core.read_bytes())
        self.assertEqual((config.read_bytes(), unit.read_bytes(), self.manager.state()), original)
        self.assertTrue(self.manager.service('is-active', 'owned'))
        self.checker.write_text(CHECKER)
        result = self.cli('--preserve-legacy')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn(SKIP_NOTICE, result.stdout)
        self.assertEqual(self.manager.binary.read_bytes(), self.source.read_bytes())
        self.assertEqual((config.read_bytes(), unit.read_bytes()), original[:2])
        self.assertTrue(self.manager.service('is-active', 'owned'))

    def release_fixture(self):
        """Use the real release driver and installer entry/final steps in a temporary root."""
        for directory in ('etc/apt/keyrings', 'etc/apt/sources.list.d', 'etc/systemd/system',
                          'run/lock', 'opt/tunnelmgr/tunnelmgr', 'opt/tunnelmgr/web', 'var/lib/tunnelmgr'):
            (self.root / directory).mkdir(parents=True, exist_ok=True)
        self.app = self.root / 'opt/tunnelmgr'
        self.panel = self.app / 'tunnelmgr/tunnelctl.py'
        self.panel.write_text('APP_VERSION="delta.18"\n')
        self.index = self.app / 'web/index.html'
        self.index.write_text('<!doctype html><title>Old panel fixture</title>\n')
        self.notice = self.root / 'opt/tunnelmgr-backhaul-upgrade-skipped'
        self.panel_unit = self.root / 'etc/systemd/system/tunnelmgr.service'
        self.panel_unit.write_text('panel unit v18')
        self.update_unit = self.root / 'etc/systemd/system/tunnelmgr-github-update.service'
        self.update_unit.write_text('[Service]\nExecStart=/usr/bin/python3 /opt/tunnelmgr/scripts/github-update.py install\nTimeoutStartSec=1200\n')
        self.update_service_active = self.folder / 'update-service.active'
        # A Type=oneshot service is still activating while its updater runs.
        self.update_service_active.write_text('activating')
        self.fixture(self.app / 'scripts/github-update.py',
                     b"subprocess.run(['/bin/sh', 'update-release.sh'], timeout=1800)\n", 0o755)
        self.keyring = self.root / 'etc/apt/keyrings/githubcli-archive-keyring.gpg'
        self.keyring.write_text('old keyring fixture')
        self.packages = self.root / 'var/lib/dpkg/status'
        self.fixture(self.packages, b'installed package versions fixture\n', 0o644)
        self.status = self.root / 'var/lib/tunnelmgr/github-update.json'
        with closing(sqlite3.connect(self.status.with_name('state.sqlite3'))) as db, db:
            db.execute('CREATE TABLE accounts (name TEXT)')
        self.trace = self.folder / 'trace'

        archive_root = self.folder / 'release'
        scripts = archive_root / 'scripts'
        scripts.mkdir(parents=True)
        self.release_driver = scripts / 'update-release.sh'
        self.release_driver.write_text(self.sandbox_paths((ROOT / 'scripts/update-release.sh').read_text()))
        self.fixture(scripts / 'github-update.py', (ROOT / 'scripts/github-update.py').read_bytes(), 0o755)
        helper = self.sandbox_paths((ROOT / 'scripts/retention.py').read_text())
        self.fixture(scripts / 'retention.py', helper.replace('if os.geteuid() != 0:', 'if False:').encode(), 0o755)
        self.fixture(scripts / 'install-log-retention.sh', b'#!/bin/sh\nexit 0\n', 0o755)
        self.fixture(scripts / 'github-update-bootstrap.sh',
                     self.sandbox_paths((ROOT / 'scripts/github-update-bootstrap.sh').read_text()).encode(), 0o755)
        # The real preflight would inspect the host running the fixture.
        # Exercise its ordinary system-mode result without touching that host.
        self.fixture(scripts / 'check-strongswan-preflight.sh',
                     b'#!/bin/sh\nprintf "AVATUN_IPSEC_MODE=system\\n"\n', 0o755)
        # BackPack executables are exercised by the full VM installer test.
        self.fixture(scripts / 'install-backpack.sh', b'#!/bin/sh\nexit 0\n', 0o755)
        self.fixture(scripts / 'install-go-readonly.sh', b'#!/bin/sh\nexit 0\n', 0o755)
        self.installer = scripts / 'install-preview.sh'
        original = (ROOT / 'scripts/install-preview.sh').read_text()
        prefix, separator, _ = original.partition('mkdir -p /usr/local/bin')
        self.assertTrue(separator)
        finish = original.rindex('${AVATUN_INSTALL_DEFER_BACKHAUL')
        suffix = original[original.rfind('\n', 0, finish) + 1:]
        # Keep the real prerequisites, network request and both Backhaul entry
        # points; model the unrelated middle of the installation by staging
        # the panel Python file and systemd package, without host operations.
        backhaul_dirs = original[original.index('if [ ! -L /etc/backhaul ]'):].partition(
            '\ninstall -d')[0]
        bundle_start = original.index('install -d -o root -g root -m 0755 /opt/tunnelmgr/vendor/backhaul')
        bundle_copy = original[bundle_start:].partition('\nif [ "$(uname -m)" = x86_64 ]; then')[0]
        stage = backhaul_dirs + '\n' + bundle_copy + '\n' + (
            'install -m 0644 "$ROOT/tunnelmgr/tunnelctl.py" /opt/tunnelmgr/tunnelmgr/tunnelctl.py\n'
            'install -m 0644 "$ROOT/web/index.html" /opt/tunnelmgr/web/index.html\n'
            'install -m 0644 "$ROOT/packaging/systemd/tunnelmgr.service" /etc/systemd/system/tunnelmgr.service\n'
            'install -m 0644 "$ROOT/packaging/systemd/tunnelmgr.timer" /etc/systemd/system/tunnelmgr.timer\n'
            'if [ "${AVATUN_UPDATER_BOOTSTRAP:-0}" != 1 ]; then install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-github-update.service" /etc/systemd/system/tunnelmgr-github-update.service; fi\n'
        )
        # The cutoff is inside the system-mode provisioning branch. Close
        # that branch before substituting the synthetic application staging.
        self.installer.write_text(self.sandbox_paths(prefix + 'fi\n' + stage + suffix))
        subprocess.run(['/bin/sh', '-n', str(self.installer)], check=True)
        # Keep the current GET handlers while pinning the synthetic upgrade version.
        panel, count = re.subn(rb'^APP_VERSION="[^"]+"$', b'APP_VERSION="delta.22"',
                               (ROOT / 'tunnelmgr/tunnelctl.py').read_bytes(), flags=re.M)
        self.assertEqual(count, 1)
        self.fixture(archive_root / 'tunnelmgr/tunnelctl.py', panel, 0o644)
        self.fixture(archive_root / 'web/index.html', (ROOT / 'web/index.html').read_bytes(), 0o644)
        self.fixture(archive_root / 'packaging/systemd/tunnelmgr.service', b'panel unit v20', 0o644)
        self.fixture(archive_root / 'packaging/systemd/tunnelmgr.timer', b'post-release timer', 0o644)
        self.fixture(archive_root / 'packaging/systemd/tunnelmgr-github-update.service',
                     (ROOT / 'packaging/systemd/tunnelmgr-github-update.service').read_bytes(), 0o644)
        bundle = archive_root / 'vendor/backhaul'
        self.fixture(bundle / 'scripts/backhaul-manager.py', MANAGER.read_bytes(), 0o755)
        core = self.fixture(bundle / 'bin/backhaul', self.source.read_bytes(), 0o755)
        for name in ('LICENSE', 'README.md', 'THIRD_PARTY.txt'):
            self.fixture(bundle / name, (BUNDLE / name).read_bytes(), 0o644)
        self.manifest = bundle / 'SHA256SUMS'
        self.manifest.write_text(f'{M.digest(core)}  bin/backhaul\n')

        commands = self.folder / 'commands'
        commands.mkdir()
        python = shlex.quote(sys.executable)
        options = shlex.join(self.install_options)
        shims = {
            'id': 'echo 0',
            'uname': 'echo x86_64',
            'apt-get': 'echo "apt $*" >> "$TRACE"; [ "$*" = update ]',
            'dpkg': 'echo amd64',
            'flock': 'exit 0',
            'chown': 'exit 0',
            'sleep': 'echo "sleep $*" >> "$TRACE"',
            'systemctl': '''echo "systemctl $*" >> "$TRACE"
                case "$*" in
                  "show -p ActiveState --value tunnelmgr-github-update.service")
                    [ -f "$BOOTSTRAP_SERVICE_ACTIVE" ] && cat "$BOOTSTRAP_SERVICE_ACTIVE" || echo inactive; exit 0;;
                  "stop tunnelmgr-github-update.service")
                    rm -f "$BOOTSTRAP_SERVICE_ACTIVE"; exit 0;;
                  "restart tunnelmgr-privd tunnelmgr")
                    [ "${FAIL_RESTORE_RESTART:-0}" = 0 ]; exit $?;;
                  "daemon-reload")
                    if [ "${FAIL_DAEMON_RELOAD_ONCE:-0}" = 1 ] && [ ! -f "$TRACE.daemon-reload-once" ]; then
                      : > "$TRACE.daemon-reload-once"; exit 1
                    fi; exit 0;;
                esac
                exit 0''',
            'systemd-run': 'echo "systemd-run $*" >> "$TRACE"; [ "${FAIL_SYSTEMD_RUN:-0}" = 0 ]',
            'mktemp': f'''case "$*" in
                */run/tunnelmgr-update-bootstrap.*)
                    if [ "${{FAIL_BOOTSTRAP_MKTEMP:-0}}" = 1 ]; then
                      echo "mktemp protected updater stage failure" >> "$TRACE"
                      exit 1
                    fi;;
                esac
                exec {shlex.quote(shutil.which('mktemp'))} "$@"''',
            'touch': f'''{shlex.quote(shutil.which('touch'))} "$@" || exit
                case "$1" in
                  */tunnelmgr-backhaul-upgrade-skipped)
                    if [ "${{FAIL_NOTICE_WRITE:-0}}" = 1 ]; then
                      printf '%1200s\nlegacy notice post-write failure\n' 'fixture diagnostic' >&2
                      exit 1
                    fi;;
                esac''',
            'curl': f'''case "$*" in
                *archive-keyring.gpg*) echo keyring >> "$TRACE"; for arg do target=$arg; done
                    printf 'downloaded keyring' > "$target"; [ "${{FAIL_KEYRING:-0}}" = 0 ];;
                *8765/health*) echo health >> "$TRACE"
                    attempts_file="$TMPDIR/health-attempts"
                    attempt=$(cat "$attempts_file" 2>/dev/null || echo 0)
                    attempt=$((attempt + 1))
                    echo "$attempt" > "$attempts_file"
                    if [ "$attempt" -eq 1 ] && [ "${{HEALTH_OBSERVER_200:-0}}" = 1 ]; then
                      echo observer-health-200 >> "$TRACE"
                      [ ! -f {shlex.quote(str(self.notice))} ] || exit 98
                      cp {shlex.quote(str(self.panel))} "$TMPDIR/panel-at-health.py"
                      cp {shlex.quote(str(self.status))} "$TMPDIR/status-at-health.json"
                    fi
                    if [ "$attempt" -le "${{HEALTH_REFUSED_ATTEMPTS:-0}}" ] || [ "${{FAIL_HEALTH:-0}}" = 1 ]; then
                      printf 'curl: (7) Failed to connect to 127.0.0.1 port 8765\n' >&2
                      exit 7
                    fi
                    if [ "${{FAIL_NOTICE_WRITE:-0}}" = 1 ]; then
                      [ ! -f {shlex.quote(str(self.notice))} ] || exit 98
                      cp {shlex.quote(str(self.panel))} "$TMPDIR/panel-at-health.py"
                      cp {shlex.quote(str(self.status))} "$TMPDIR/status-at-health.json"
                    fi
                    exit 0;;
                *) exit 99 ;;
                esac''',
            'python3': f'''case "$1" in
                */backhaul-manager.py) echo backhaul >> "$TRACE"; script=$1; shift
                    exec {python} "$script" {options} "$@";;
                esac
                exec {python} "$@"''',
        }
        for name, script in shims.items():
            self.fixture(commands / name, f'#!/bin/sh\n{script}\n'.encode(), 0o755)
        install_script = """import os, shutil, sys
args = iter(sys.argv[1:])
paths = []
mode = 0o755
directory = False
for arg in args:
    if arg in ('-o', '-g'):
        next(args)
    elif arg == '-m':
        mode = int(next(args), 8)
    elif arg == '-d':
        directory = True
    else:
        paths.append(arg)
if directory:
    for folder in paths:
        os.makedirs(folder, exist_ok=True)
        os.chmod(folder, mode)
else:
    target = paths[-1]
    for source in paths[:-1]:
        dest = os.path.join(target, os.path.basename(source)) if os.path.isdir(target) else target
        shutil.copyfile(source, dest)
        os.chmod(dest, mode)
"""
        self.fixture(commands / 'install', f'#!{sys.executable}\n{install_script}'.encode(), 0o755)
        self.env = os.environ | {'PATH': f'{commands}:{os.environ["PATH"]}', 'TRACE': str(self.trace),
                                 'TMPDIR': str(self.folder), 'PYTHONDONTWRITEBYTECODE': '1',
                                 'BOOTSTRAP_SERVICE_ACTIVE': str(self.update_service_active)}
        return archive_root

    def sandbox_paths(self, source):
        for path in ('/opt/tunnelmgr', '/var/lib/tunnelmgr', '/var/backups/tunnelmgr',
                     '/etc/apt', '/etc/systemd/system', '/etc/avatun',
                     '/run/tunnelmgr-update-bootstrap', '/run/lock',
                     '/etc/backhaul', '/var/lib/backhaul-manager'):
            source = source.replace(path, str(self.root) + path)
        return source

    def run_release(self, **overrides):
        return subprocess.run(['/bin/sh', str(self.release_driver)], capture_output=True,
                              text=True, env=self.env | overrides, timeout=30)

    def backhaul_files(self):
        return {name: data for name, data in self.snapshot().items()
                if 'backhaul-release' not in name.parts
                and any(part.startswith('backhaul') for part in name.parts)}

    def link_legacy_core_to_panel_bundle(self):
        target = self.fixture(self.app / 'vendor/backhaul/bin/backhaul', self.old_core.read_bytes(), 0o755)
        link = self.manager.binary
        link.parent.mkdir(parents=True, exist_ok=True)
        link.symlink_to(target)
        return link, target

    def test_release_preserves_legacy_core_linked_into_installed_bundle(self):
        self.legacy()
        self.release_fixture()
        link, target = self.link_legacy_core_to_panel_bundle()
        old_sha = M.digest(target)
        old_inode = target.stat().st_ino
        for attempt in range(2):
            with self.subTest(attempt=attempt):
                result = self.run_release()
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIn(SKIP_NOTICE, result.stdout)
                self.assertIn('delta.22', self.panel.read_text())
                self.assertEqual(link.readlink(), target)
                self.assertEqual(M.digest(link), old_sha)
                self.assertEqual(target.stat().st_ino, old_inode)
                dist = self.app / 'vendor/backhaul-release'
                self.assertEqual(M.digest(dist / 'bin/backhaul'), M.digest(self.source))
                self.assertEqual(stat.S_IMODE((dist / 'bin/backhaul').stat().st_mode), 0o644)
                self.assertEqual((dist / 'SHA256SUMS').read_bytes(), self.manifest.read_bytes())
                self.assertTrue(self.manager.service('is-active', 'legacy'))
                self.assertTrue(self.notice.is_file())

    def test_keyring_failure_rolls_panel_back_before_backhaul_or_packages_change(self):
        self.owned()
        self.release_fixture()
        files = [self.panel, self.panel_unit, self.keyring, self.packages]
        before = {path: path.read_bytes() for path in files}
        backhaul = self.backhaul_files()
        result = self.run_release(FAIL_KEYRING='1')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertEqual({path: path.read_bytes() for path in files}, before)
        self.assertEqual(self.backhaul_files(), backhaul)
        trace = self.trace.read_text().splitlines()
        self.assertIn('keyring', trace)
        self.assertNotIn('backhaul', trace)
        self.assertFalse(any(line.startswith('apt ') for line in trace))
        self.assertTrue(self.manager.service('is-active', 'owned'))

    def test_keyring_failure_without_curl_does_not_run_apt(self):
        self.owned()
        self.release_fixture()
        hermetic = Path(self.env['PATH'].split(os.pathsep)[0])
        (hermetic / 'curl').unlink()
        for command in ('basename', 'cat', 'chmod', 'cp', 'dirname', 'grep', 'mktemp', 'rm', 'sh', 'sha256sum'):
            if not (hermetic / command).exists():
                (hermetic / command).symlink_to(shutil.which(command))
        # The updater deliberately drops PYTHONPATH. Put the offline failure
        # at the command boundary instead of asking the real Python to fetch.
        python = shlex.quote(sys.executable)
        (hermetic / 'python3').write_text(f'''#!/bin/sh
if [ "$1" = - ] && [ "$2" = https://cli.github.com/packages/githubcli-archive-keyring.gpg ]; then
    cat >/dev/null
    printf 'keyring-python\\n' >> "$TRACE"
    printf 'synthetic signing key download failure\\n' >&2
    exit 1
fi
exec {python} "$@"
''')
        paths = (self.packages, self.keyring, self.panel, self.panel_unit)
        before = {path: path.read_bytes() for path in paths}
        backhaul = self.backhaul_files()
        result = self.run_release(PATH=str(hermetic))
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('synthetic signing key download failure', result.stderr)
        trace = self.trace.read_text().splitlines()
        self.assertIn('keyring-python', trace)
        self.assertNotIn('backhaul', trace)
        self.assertFalse(any(line.startswith('apt ') for line in trace))
        self.assertEqual({path: path.read_bytes() for path in paths}, before)
        self.assertEqual(self.backhaul_files(), backhaul)

    def test_linked_legacy_config_directory_allows_panel_update(self):
        self.legacy()
        self.unmanaged_core()
        self.release_fixture()
        link = self.root / 'etc/backhaul'
        target = self.root / 'private/legacy-configs'
        target.parent.mkdir()
        link.rename(target)
        link.symlink_to(target, target_is_directory=True)
        before = self.snapshot()
        result = self.run_release()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(SKIP_NOTICE, result.stdout)
        self.assertIn('delta.22', self.panel.read_text())
        self.assertEqual(link.readlink(), target)
        for path in ('etc/backhaul', 'private/legacy-configs/legacy.toml',
                     'etc/systemd/system/backhaul-legacy.service', 'usr/local/bin/backhaul',
                     'var/lib/backhaul-manager/simulation.json'):
            self.assertEqual(self.snapshot()[Path(path)], before[Path(path)])
        self.assertTrue(self.manager.service('is-active', 'legacy'))
        self.assertFalse(self.manager.state_path.exists())
        self.assertTrue(self.notice.is_file())

    def test_panel_health_failure_rolls_panel_back_before_backhaul_changes(self):
        self.owned()
        self.release_fixture()
        backhaul = self.backhaul_files()
        result = self.run_release(FAIL_HEALTH='1')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('delta.18', self.panel.read_text())
        self.assertEqual(self.panel_unit.read_text(), 'panel unit v18')
        self.assertFalse(self.panel_unit.with_suffix('.timer').exists())
        self.assertEqual(self.backhaul_files(), backhaul)
        self.assertNotIn('backhaul', self.trace.read_text().splitlines())
        self.assertNotIn(SKIP_NOTICE, result.stderr)
        self.assertFalse(self.notice.exists())

    def test_legacy_file_mode_preserves_running_backhaul_during_panel_upgrade(self):
        self.owned()
        self.manager.state_path.chmod(0o644)
        self.release_fixture()
        before = self.backhaul_files()
        result = self.run_release()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(SKIP_NOTICE, result.stdout)
        self.assertEqual(self.backhaul_files(), before)
        self.assertTrue(self.manager.service('is-active', 'owned'))

    def test_owned_backhaul_commit_runs_after_panel_health_and_clears_old_notice(self):
        self.owned()
        self.release_fixture()
        self.notice.touch()
        self.index.write_bytes(ROLLBACK_NOTICE + self.index.read_bytes())
        result = self.run_release()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        trace = self.trace.read_text().splitlines()
        self.assertLess(trace.index('health'), trace.index('backhaul'))
        self.assertEqual(trace.count('backhaul'), 1)
        self.assertEqual(self.manager.binary.read_bytes(), self.source.read_bytes())
        self.assertIn('delta.22', self.panel.read_text())
        self.assertEqual(self.panel_unit.read_text(), 'panel unit v20')
        self.assertTrue(self.manager.service('is-active', 'owned'))
        self.assertFalse(self.notice.exists())

    def ui_update_status(self):
        data = json.loads(self.status.read_text())
        # delta.19's local API reports an active oneshot updater as installing.
        if self.update_service_active.is_file():
            data['state'] = 'installing'
        return data

    def start_delta19_update_and_bootstrap(self, fail_health=False):
        self.release_fixture()
        self.panel.write_text('APP_VERSION="delta.19"\n')
        self.panel_unit.write_text('panel unit v19')
        # Model a previous interrupted bootstrap which pinned the legacy unit.
        self.update_unit.write_text('[Service]\nRemainAfterExit=yes\n')
        (self.app / 'scripts/github-update.py').write_text(
            "subprocess.run(['/bin/sh', 'update-release.sh'], timeout=1100)\n")
        # Model the installed delta.19 updater's real child deadline and its
        # post-child status write. The release driver itself is the current
        # signed delta.22 installer and must return before touching the panel.
        legacy = self.folder / 'legacy_delta19_updater.py'
        legacy.write_text(f'''import json,pathlib,re,subprocess,sys,time
driver={str(self.release_driver)!r}
status=pathlib.Path({str(self.status)!r})
panel=pathlib.Path({str(self.panel)!r})
result=subprocess.run(['/bin/sh',driver],timeout=1100,capture_output=True,text=True)
match=re.search(r'APP_VERSION="([^"]+)"',panel.read_text())
data={{'current_version':match.group(1) if match else 'delta.19',
      'latest_version':'delta.22','update_available':result.returncode != 0,
      'state':'error' if result.returncode else 'updated',
      'updated_at':int(time.time()),
      'error':(result.stderr or 'Bootstrap was queued; release completion is pending.')[-300:] if result.returncode else None}}
status.write_text(json.dumps(data))
sys.stdout.write(result.stdout)
sys.stderr.write(result.stderr)
raise SystemExit(1 if result.returncode else 0)
''')
        old = subprocess.run([sys.executable, str(legacy)], capture_output=True, text=True,
                             env=self.env | ({'FAIL_HEALTH': '1'} if fail_health else {}), timeout=30)
        self.assertEqual(old.returncode, 1, old.stdout + old.stderr)
        self.assertIn('Updater bootstrap queued.', old.stdout)
        self.assertIn('delta.19', self.panel.read_text())
        # The old process has returned; without mutating its unit or setting
        # RemainAfterExit, systemd reports it inactive while the queued runner
        # waits to start.
        self.update_service_active.unlink(missing_ok=True)
        self.assertNotIn('RemainAfterExit=yes', self.update_unit.read_text())
        self.assertEqual(self.ui_update_status()['state'], 'error')
        self.assertTrue(self.ui_update_status()['update_available'])
        command = next(line for line in self.trace.read_text().splitlines()
                       if line.startswith('systemd-run '))
        stage = Path(shlex.split(command)[-1])
        self.assertEqual(stat.S_IMODE(stage.stat().st_mode), 0o700)
        self.assertTrue((stage / 'run.sh').is_file())
        self.assertTrue((stage / 'github-update.py').is_file())

        # The trusted second-stage updater re-downloads and verifies the
        # release in production. This offline integration fixture substitutes
        # only that network boundary, then executes the real release/rollback
        # transaction in bootstrap mode.
        fake_updater = f'''import json,pathlib,re,subprocess,sys,time
driver={str(self.release_driver)!r}
status=pathlib.Path({str(self.status)!r})
panel=pathlib.Path({str(self.panel)!r})
if sys.argv[1:] == ['handoff-started']:
    data=json.loads(status.read_text())
    data.update(state='installing',update_available=True,error=None)
    status.write_text(json.dumps(data))
    raise SystemExit(0)
result=subprocess.run(['/bin/sh',driver,'update'],capture_output=True,text=True,env=__import__('os').environ.copy())
match=re.search(r'APP_VERSION="([^"]+)"',panel.read_text())
data={{'current_version':match.group(1) if match else 'delta.19',
      'latest_version':'delta.22','update_available':result.returncode != 0,
      'state':'updated' if result.returncode == 0 else 'error',
      'updated_at':int(time.time()),'error':None if result.returncode == 0 else (result.stderr or result.stdout)[-300:]}}
status.write_text(json.dumps(data))
sys.stdout.write(result.stdout)
sys.stderr.write(result.stderr)
raise SystemExit(result.returncode)
'''
        (stage / 'github-update.py').write_text(fake_updater)
        runner = subprocess.run(['/bin/sh', str(stage / 'run.sh'), str(stage)],
                                capture_output=True, text=True,
                                env=self.env | ({'FAIL_HEALTH': '1'} if fail_health else {}), timeout=30)
        return runner

    def test_delta19_ui_updater_bootstraps_to_delta22(self):
        result = self.start_delta19_update_and_bootstrap()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('delta.22', self.panel.read_text())
        self.assertEqual(self.ui_update_status()['state'], 'updated')
        self.assertEqual(self.ui_update_status()['current_version'], 'delta.22')
        self.assertFalse(self.update_service_active.exists())
        self.assertNotIn('RemainAfterExit=yes', self.update_unit.read_text())
        trace = self.trace.read_text().splitlines()
        self.assertIn('systemd-run --unit=tunnelmgr-github-update-bootstrap-', next(
            line for line in trace if line.startswith('systemd-run ')))
        self.assertIn('--property=After=tunnelmgr-github-update.service', next(
            line for line in trace if line.startswith('systemd-run ')))
        self.assertIn('systemctl stop tunnelmgr-github-update.service', trace)

    def test_delta19_bootstrap_rejects_inactive_service_before_staging(self):
        self.release_fixture()
        self.panel.write_text('APP_VERSION="delta.19"\n')
        self.update_unit.write_text('legacy updater unit\n')
        (self.app / 'scripts/github-update.py').write_text(
            "subprocess.run(['/bin/sh', 'update-release.sh'], timeout=1100)\n")
        self.update_service_active.write_text('inactive')
        before = self.snapshot()
        result = self.run_release()
        self.assertEqual(result.returncode, 1)
        self.assertIn('service is not active', result.stderr)
        self.assertEqual(self.snapshot(), before)
        self.assertNotIn('systemd-run ', self.trace.read_text())

    def test_delta19_bootstrap_staging_directory_failure_stops_before_copy(self):
        self.release_fixture()
        self.panel.write_text('APP_VERSION="delta.19"\n')
        original_unit = self.update_unit.read_bytes()
        (self.app / 'scripts/github-update.py').write_text(
            "subprocess.run(['/bin/sh', 'update-release.sh'], timeout=1100)\n")
        before_panel = self.panel.read_bytes()
        result = self.run_release(FAIL_BOOTSTRAP_MKTEMP='1')
        self.assertEqual(result.returncode, 1)
        self.assertIn('Could not create the protected updater staging directory.', result.stderr)
        self.assertEqual(self.panel.read_bytes(), before_panel)
        self.assertEqual(self.update_unit.read_bytes(), original_unit)
        trace = self.trace.read_text()
        self.assertIn('mktemp protected updater stage failure', trace)
        self.assertNotIn('systemd-run ', trace)
        self.assertFalse(any((self.root / 'run').glob('tunnelmgr-update-bootstrap.*')))

    def test_delta19_bootstrap_schedule_failure_restores_unit_and_files(self):
        self.release_fixture()
        self.panel.write_text('APP_VERSION="delta.19"\n')
        original_unit = '[Service]\nRemainAfterExit=yes\n'
        self.update_unit.write_text(original_unit)
        (self.app / 'scripts/github-update.py').write_text(
            "subprocess.run(['/bin/sh', 'update-release.sh'], timeout=1100)\n")
        before_app = self.panel.read_bytes()
        result = self.run_release(FAIL_SYSTEMD_RUN='1')
        self.assertEqual(result.returncode, 1)
        self.assertIn('Could not schedule the updater bootstrap', result.stderr)
        self.assertEqual(self.panel.read_bytes(), before_app)
        self.assertNotEqual(self.update_unit.read_text(), original_unit)
        self.assertNotIn('RemainAfterExit=yes', self.update_unit.read_text())
        self.assertEqual(self.update_unit.read_text(), '[Service]\n')
        self.assertFalse(any((self.root / 'run').glob('tunnelmgr-update-bootstrap.*')))
        self.assertNotIn('systemctl stop tunnelmgr-github-update.service', self.trace.read_text())

    def test_delta19_bootstrap_daemon_reload_failure_restores_unit_atomically(self):
        self.release_fixture()
        self.panel.write_text('APP_VERSION="delta.19"\n')
        self.update_unit.write_text('[Service]\nRemainAfterExit=yes\n')
        (self.app / 'scripts/github-update.py').write_text(
            "subprocess.run(['/bin/sh', 'update-release.sh'], timeout=1100)\n")
        result = self.run_release(FAIL_DAEMON_RELOAD_ONCE='1')
        self.assertEqual(result.returncode, 1)
        self.assertIn('Could not load the replacement updater unit.', result.stderr)
        self.assertEqual(self.update_unit.read_text(), '[Service]\n')
        self.assertNotIn('systemd-run ', self.trace.read_text())
        self.assertFalse(any((self.root / 'run').glob('tunnelmgr-update-bootstrap.*')))

    def test_delta19_bootstrap_backup_prepare_failure_leaves_original_unit_untouched(self):
        self.release_fixture()
        self.panel.write_text('APP_VERSION="delta.19"\n')
        self.update_unit.write_bytes(b'\xff')
        (self.app / 'scripts/github-update.py').write_text(
            "subprocess.run(['/bin/sh', 'update-release.sh'], timeout=1100)\n")
        result = self.run_release()
        self.assertEqual(result.returncode, 1)
        self.assertIn('Could not prepare the previous updater unit', result.stderr)
        self.assertEqual(self.update_unit.read_bytes(), b'\xff')
        self.assertNotIn('systemd-run ', self.trace.read_text())
        self.assertFalse(any((self.root / 'run').glob('tunnelmgr-update-bootstrap.*')))

    def test_delta19_bootstrap_health_failure_rolls_back_and_ui_reports_error(self):
        result = self.start_delta19_update_and_bootstrap(fail_health=True)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('delta.19', self.panel.read_text())
        self.assertEqual(self.panel_unit.read_text(), 'panel unit v19')
        status = self.ui_update_status()
        self.assertEqual(status['state'], 'error')
        self.assertEqual(status['current_version'], 'delta.19')
        self.assertTrue(status['update_available'])
        self.assertIn('health check failed', status['error'].lower())
        self.assertFalse(self.update_service_active.exists())
        self.assertNotIn('RemainAfterExit=yes', self.update_unit.read_text())
        self.assertEqual(self.update_unit.read_text(), '[Service]\n')

    def test_rollback_reports_service_restart_failure_after_restoring_files(self):
        self.owned()
        self.release_fixture()
        before_panel = self.panel.read_bytes()
        result = self.run_release(FAIL_HEALTH='1', FAIL_RESTORE_RESTART='1')
        self.assertEqual(result.returncode, 1)
        self.assertEqual(self.panel.read_bytes(), before_panel)
        self.assertIn('Rollback could not fully restore the previous panel state.', result.stderr)

    def test_health_probe_retries_transient_refusal_when_another_probe_logged_200(self):
        self.owned()
        self.release_fixture()
        result = self.run_release(HEALTH_REFUSED_ATTEMPTS='2', HEALTH_OBSERVER_200='1')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        trace = self.trace.read_text().splitlines()
        self.assertIn('observer-health-200', trace)
        self.assertEqual(trace.count('health'), 3)
        self.assertLess(trace.index('observer-health-200'), trace.index('backhaul'))
        self.assertIn('delta.22', self.panel.read_text())
        self.assertTrue(self.manager.service('is-active', 'owned'))

    def test_backhaul_failure_at_commit_rolls_back_panel_and_managed_runtime(self):
        self.owned()
        self.release_fixture()
        self.notice.touch()
        self.checker.write_text(CHECKER.replace('sys.exit(0 if', 'sys.exit(2 if'))
        stable = (self.manager.binary, self.manager.state_path, self.manager.config_path('owned'),
                  self.manager.service_path('owned'), self.manager.path('/usr/local/bin/backhaul-manager.py'),
                  self.panel, self.panel_unit, self.packages)
        before = {path: path.read_bytes() for path in stable}
        result = self.run_release(HEALTH_REFUSED_ATTEMPTS='2', HEALTH_OBSERVER_200='1')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('Backhaul core configuration check failed with exit code 2', result.stderr)
        self.assertNotIn('curl: (7)', result.stderr)
        self.assertEqual({path: path.read_bytes() for path in stable}, before)
        self.assertFalse(self.panel_unit.with_suffix('.timer').exists())
        self.assertTrue(self.manager.service('is-active', 'owned'))
        self.assertTrue(self.notice.is_file())

    def test_invalid_manifest_is_fatal_before_package_or_backhaul_changes(self):
        self.legacy(with_config=False)
        self.unmanaged_core()
        self.release_fixture()
        self.manifest.write_text(f'{"0" * 64}  bin/backhaul\n')
        before = self.backhaul_files()
        result = self.run_release()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn('bundle checksum verification failed', result.stderr)
        trace = self.trace.read_text().splitlines()
        self.assertNotIn('backhaul', trace)
        self.assertNotIn('apt update', trace)
        self.assertEqual(self.backhaul_files(), before)

    def panel_status(self, panel_path, status_path, *, installing=False, notice_path=None):
        headers, body = self.panel_get(panel_path, status_path, '/api/v1/updates',
                                       installing=installing, notice_path=notice_path)
        self.assertIn('application/json', headers['Content-Type'])
        return json.loads(body)

    def panel_get(self, panel_path, status_path, route, *, installing=False, notice_path=None):
        # Execute the installed version's real GET handler and response writer
        # without opening a listener or invoking the host service manager.
        panel = SimpleNamespace(__name__='fixture_panel', __file__=str(panel_path))
        source = panel_path.read_text().replace('/var/lib/tunnelmgr/github-update.json', str(status_path))
        source = source.replace('/opt/tunnelmgr-backhaul-upgrade-skipped', str(notice_path or self.notice))
        with patch.object(sys, 'path', [str(ROOT / 'tunnelmgr'), *sys.path]):
            exec(compile(source, str(panel_path), 'exec'), vars(panel))
        codes, headers, body = [], {}, io.BytesIO()

        def capture_handler(address, handler):
            request = SimpleNamespace(path=route, role=lambda: 'admin', send_response=codes.append,
                                      send_header=headers.__setitem__, send_hsts=lambda: None,
                                      end_headers=lambda: None, wfile=body)
            request.send = handler.send.__get__(request)
            handler.do_GET(request)
            return SimpleNamespace(serve_forever=lambda: None)

        panel.ThreadingHTTPServer = capture_handler
        panel.db = lambda: SimpleNamespace(close=lambda: None)
        panel.MeshEventCoordinator = lambda *a, **k: SimpleNamespace(start=lambda: None)
        panel.threading = SimpleNamespace(Lock=threading.Lock, Thread=lambda **k: SimpleNamespace(start=lambda: None))
        panel.BASE = status_path.parent
        service = 'active' if installing else 'inactive'
        panel.subprocess = SimpleNamespace(run=lambda *a, **k: SimpleNamespace(stdout=service + '\n'))
        with patch('builtins.print'), patch.object(sys, 'path', [str(ROOT / 'tunnelmgr'), *sys.path]), patch.dict(sys.modules, {'fixture_panel': panel}):
            panel.server('127.0.0.1', 8765)
        self.assertEqual(codes, [200])
        self.assertEqual(headers['Cache-Control'], 'no-store')
        return headers, body.getvalue()

    def run_delta18_updater(self, *, fail_after_marker=False, fail_health=False, fail_backhaul=False):
        if fail_backhaul:
            # Exercise the actual managed-runtime commit path. A legacy-only
            # host intentionally skips Backhaul, so it cannot reproduce a
            # failure inside --commit-backhaul.
            self.owned()
        else:
            self.legacy(with_config=False)
        release = self.release_fixture()
        if fail_backhaul:
            link, target = None, None
            linked_core = None
        else:
            link, target = self.link_legacy_core_to_panel_bundle()
            linked_core = target.stat()
        before = self.backhaul_files()
        original = self.folder / 'github-update-delta18.py'
        original.write_bytes(subprocess.check_output(
            ['git', 'show', DELTA18 + ':scripts/github-update.py'], cwd=ROOT))
        delta18_panel = subprocess.check_output(
            ['git', 'show', DELTA18 + ':tunnelmgr/tunnelctl.py'], cwd=ROOT)
        self.panel.write_bytes(delta18_panel)
        delta18_index = subprocess.check_output(
            ['git', 'show', DELTA18 + ':web/index.html'], cwd=ROOT)
        self.index.write_bytes(delta18_index)
        spec = importlib.util.spec_from_file_location('updater_delta18', original)
        updater = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(updater)
        payload = io.BytesIO()
        with tarfile.open(fileobj=payload, mode='w:gz') as archive:
            archive.add(release, arcname='avameshsystem-delta.22')
        with (patch.dict(os.environ, self.env),
              patch.object(updater, 'STATUS', self.status),
              patch.object(updater, 'INSTALLED_APP', self.panel),
              patch.object(updater, 'remote_release', return_value=('fixture-sha', 'delta.22')),
              patch.object(updater, 'release_archive', return_value=('archive', 'signature')),
              patch.object(updater, 'request', side_effect=[payload.getvalue(), b'fixture signature'] * 2),
              patch.object(updater, 'verify_release_archive'),
              patch.object(updater.pwd, 'getpwnam', return_value=SimpleNamespace(pw_gid=os.getegid()))):
            self.assertFalse(self.notice.exists())
            before_rollback = after_check = None
            if fail_after_marker:
                with patch.dict(os.environ, {'FAIL_NOTICE_WRITE': '1'}):
                    with self.assertRaises(RuntimeError):
                        updater.install()
                self.assertEqual(self.panel.read_bytes(), delta18_panel)
                self.assertEqual(self.panel_unit.read_text(), 'panel unit v18')
                self.assertFalse(self.panel_unit.with_suffix('.timer').exists())
                self.assertEqual(self.trace.read_text().splitlines().count('backhaul'), 1)
                status = self.panel_status(self.panel, self.status)
                self.assertEqual((status['current_version'], status['state']), ('delta.18', 'error'))
                self.assertIn('legacy notice post-write failure', status['error'])
                self.assertNotIn('backhaul_upgrade_skipped', status)
                # The candidate was serving before the first marker existed.
                self.assertTrue(self.notice.is_file())
                before_rollback = self.panel_status(self.folder / 'panel-at-health.py',
                                                    self.folder / 'status-at-health.json', installing=True,
                                                    notice_path=self.folder / 'absent-notice-at-health')
                self.assertEqual((before_rollback['current_version'], before_rollback['state']),
                                 ('delta.22', 'installing'))
                self.assertIs(before_rollback['backhaul_upgrade_skipped'], False)
                updater.check()
                after_check = self.panel_status(self.panel, self.status)
                self.assertEqual((after_check['current_version'], after_check['state'], after_check['error']),
                                 ('delta.18', 'available', None))
                self.assertNotIn('backhaul_upgrade_skipped', after_check)
                self.assertNotIn('failed_at', after_check)
                headers, rollback_index = self.panel_get(self.panel, self.status, '/')
                self.assertIn('text/html', headers['Content-Type'])
                self.assertEqual(rollback_index, ROLLBACK_NOTICE + delta18_index)
                (self.folder / 'rollback-index.html').write_bytes(rollback_index)
            else:
                if fail_health:
                    with patch.dict(os.environ, {'FAIL_HEALTH': '1', 'HEALTH_OBSERVER_200': '1'}):
                        with self.assertRaises(RuntimeError):
                            updater.install()
                    status = self.panel_status(self.panel, self.status)
                    self.assertEqual((status['current_version'], status['state']), ('delta.18', 'error'))
                    self.assertIn('curl: (7) Failed to connect to 127.0.0.1 port 8765', status['error'])
                    self.assertIn('Panel health check failed after 30 attempts.', status['error'])
                    before_rollback = self.panel_status(self.folder / 'panel-at-health.py',
                                                        self.folder / 'status-at-health.json', installing=True,
                                                        notice_path=self.folder / 'absent-notice-at-health')
                    self.assertEqual((before_rollback['current_version'], before_rollback['state']),
                                     ('delta.22', 'installing'))
                    self.assertIn('observer-health-200', self.trace.read_text().splitlines())
                    self.assertEqual(self.trace.read_text().splitlines().count('backhaul'), 0)
                elif fail_backhaul:
                    with patch.dict(os.environ, {'FAIL_CORE_VERSION': '1',
                                                  'HEALTH_REFUSED_ATTEMPTS': '2',
                                                  'HEALTH_OBSERVER_200': '1'}):
                        with self.assertRaises(RuntimeError):
                            updater.install()
                    status = self.panel_status(self.panel, self.status)
                    self.assertEqual((status['current_version'], status['state']), ('delta.18', 'error'))
                    self.assertIn('Backhaul core version check failed with exit code 1', status['error'])
                    self.assertNotIn('curl: (7)', status['error'])
                    before_rollback = self.panel_status(self.folder / 'panel-at-health.py',
                                                        self.folder / 'status-at-health.json', installing=True,
                                                        notice_path=self.folder / 'absent-notice-at-health')
                    self.assertEqual((before_rollback['current_version'], before_rollback['state']),
                                     ('delta.22', 'installing'))
                    self.assertIn('observer-health-200', self.trace.read_text().splitlines())
                    self.assertEqual(self.trace.read_text().splitlines().count('health'), 3)
                    self.assertEqual(self.trace.read_text().splitlines().count('backhaul'), 1)
                else:
                    updater.install()
                    raw = json.loads(self.status.read_text())
                    self.assertEqual((raw['current_version'], raw['state'], raw['error']), ('delta.22', 'updated', None))
                    status = self.panel_status(self.panel, self.status)
                    self.assertEqual((status['current_version'], status['state']), ('delta.22', 'updated'))
                    self.assertIs(status['backhaul_upgrade_skipped'], True)
                    updater.check()  # The scheduled version check also rewrites its JSON.
                    refreshed = self.panel_status(self.panel, self.status)
                    self.assertEqual(refreshed['state'], 'current')
                    self.assertIs(refreshed['backhaul_upgrade_skipped'], True)
            self.assertNotIn('backhaul_upgrade_skipped', json.loads(self.status.read_text()))
        after_backhaul = self.backhaul_files()
        if not fail_backhaul:
            self.assertEqual(after_backhaul, before)
            self.assertEqual(M.digest(link), M.digest(self.old_core))
            after = target.stat()
            self.assertEqual((after.st_ino, after.st_mtime_ns, after.st_ctime_ns),
                             (linked_core.st_ino, linked_core.st_mtime_ns, linked_core.st_ctime_ns))
            self.assertTrue(self.manager.service('is-active', 'legacy'))
        else:
            state_rel = Path('var/lib/backhaul-manager/state.json')
            self.assertEqual(M.digest(self.manager.binary), M.digest(self.old_core))
            for path, old in before.items():
                if path not in (state_rel, Path('var/lib/backhaul-manager/simulation.json')):
                    self.assertIn(path, after_backhaul)
                    self.assertEqual(after_backhaul[path][2], old[2], str(path))
            self.assertTrue(self.manager.service('is-active', 'owned'))
        self.assertEqual(self.notice.is_file(), not fail_health and not fail_backhaul)
        return status, before_rollback, after_check

    def test_delta18_updater_preserves_legacy_and_delta22_panel_displays_notice(self):
        status, _, _ = self.run_delta18_updater(fail_after_marker=False)
        self.assert_panel_notice(status)

    def test_delta18_ui_updater_rolls_back_after_backhaul_commit_failure(self):
        status, before_rollback, _ = self.run_delta18_updater(fail_backhaul=True)
        self.assertEqual((status['current_version'], status['state']), ('delta.18', 'error'))
        self.assertEqual((before_rollback['current_version'], before_rollback['state']),
                         ('delta.22', 'installing'))
        self.assert_panel_update_rollback(status)

    def test_marker_survives_failure_and_rollback_and_open_panel_displays_notice(self):
        status, before_rollback, after_check = self.run_delta18_updater(fail_after_marker=True)
        self.assert_panel_notice(status, run_update=True, before_rollback=before_rollback,
                                 after_check=after_check)

    def test_open_panel_keeps_backhaul_warning_on_update_failure(self):
        status = {'state': 'error', 'current_version': 'delta.18', 'error': 'synthetic rollback',
                  'backhaul_upgrade_skipped': True, 'checked_at': 2}
        self.assert_panel_notice(status, run_update=True)

    def assert_panel_notice(self, status, *, run_update=False, before_rollback=None, after_check=None):
        built = self.folder / 'github.mjs'
        subprocess.run([str(ROOT / 'node_modules/.bin/esbuild'), 'web/src/panel/github.ts',
                        '--bundle', '--platform=node', '--format=esm', f'--outfile={built}', '--log-level=error'],
                       cwd=ROOT, check=True, timeout=10)
        test = self.folder / 'panel-test.mjs'
        test.write_text(r"""
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGithubFeatures } from './github.mjs';
const ids = ['#githubUpdateState', '#githubUpdateMessage', '#githubUpdateButton',
             '#panelUpdateNotice', '#panelUpdateNoticeText', '#panelUpdateNoticeButton', '#globalError'];
const nodes = Object.fromEntries(ids.map((id) => [id, {
    hidden: true, textContent: '', addEventListener() {},
}]));
globalThis.document = { querySelector: (id) => nodes[id] ?? null, querySelectorAll: () => [] };
globalThis.window = { confirm: () => true };
globalThis.setTimeout = (fn) => { fn(); };
const { status, runUpdate, beforeRollback, afterCheck } = JSON.parse(process.argv[2]);
let servedIndex;
let htmlReads = 0;
globalThis.fetch = async (route, options) => {
    assert.equal(route, '/');
    assert.equal(options.cache, 'no-store');
    htmlReads += 1;
    if (servedIndex === undefined) throw new TypeError('Fixture panel is reconnecting');
    return new Response(servedIndex, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
};
const available = { state: 'available', current_version: 'delta.18', latest_version: 'delta.22',
    checked_at: 1, update_available: true };
const responses = [available, { ...available, checked_at: 2 }];
if (beforeRollback) responses.push(beforeRollback);
responses.push(status);
const actions = [];
let current = status;
const adminState = () => ({role: 'admin', page: 'settings', panelUpdateStatus: null});
const state = adminState();
const api = async (route, options) => {
    assert.equal(route, '/api/v1/updates');
    if (options?.method === 'POST') actions.push(JSON.parse(options.body).action);
    else return runUpdate && responses.length ? responses.shift() : { ...current };
};
const update = createGithubFeatures({state, api, panelVersion: () => status.current_version});
if (runUpdate) {
    await update.runPanelUpdate();
    assert.deepEqual(actions, ['check', 'apply']);
    assert.equal(state.panelUpdateStatus.state, 'error');
    assert.equal(state.panelUpdateStatus.backhaul_upgrade_skipped, true);
    const diagnostic = beforeRollback ? 'legacy notice post-write failure' : status.error;
    assert.ok(nodes['#globalError'].textContent.includes(diagnostic));
    assert.match(nodes['#globalError'].textContent, /Backhaul/);
} else {
    await update.loadGithubUpdate();
}
assert.equal(nodes['#panelUpdateNotice'].hidden, false);
assert.equal(nodes['#panelUpdateNoticeButton'].hidden, true);
assert.match(nodes['#panelUpdateNoticeText'].textContent, /Backhaul.*مالکیت/);
assert.match(nodes['#githubUpdateMessage'].textContent, /Backhaul/);
if (beforeRollback) {
    servedIndex = readFileSync(new URL('./rollback-index.html', import.meta.url), 'utf8');
    // This tab sees the candidate installing and then the first restored
    // status, obtained after the real delta.18 check has erased the error.
    const openedState = adminState();
    const openedDuringInstall = createGithubFeatures({state: openedState, api});
    current = beforeRollback;
    await openedDuringInstall.loadGithubUpdate();
    assert.equal(nodes['#panelUpdateNotice'].hidden, true);
    current = afterCheck;
    await openedDuringInstall.loadGithubUpdate();
    assert.equal(openedState.panelUpdateStatus.backhaul_upgrade_skipped, true);
    assert.equal(nodes['#panelUpdateNotice'].hidden, false);
    assert.equal(nodes['#panelUpdateNoticeButton'].hidden, false);
    assert.match(nodes['#panelUpdateNoticeText'].textContent, /Backhaul.*مالکیت/);

    // The polling tab also ends the attempt without seeing an error state.
    const racedState = adminState();
    responses.push(available, { ...available, checked_at: 2 }, beforeRollback, afterCheck);
    actions.length = 0;
    await createGithubFeatures({state: racedState, api, panelVersion: () => 'delta.22'}).runPanelUpdate();
    assert.deepEqual(actions, ['check', 'apply']);
    assert.equal(responses.length, 0);
    assert.equal(racedState.panelUpdateStatus.backhaul_upgrade_skipped, true);
    assert.equal(nodes['#githubUpdateButton'].disabled, false);
    assert.match(nodes['#panelUpdateNoticeText'].textContent, /Backhaul.*مالکیت/);
    assert.match(nodes['#globalError'].textContent, /delta\.18.*Backhaul/);

    // A tab signing in after the check can also read the durable notice.
    const reauthenticated = createGithubFeatures({
        state: adminState(),
        api: async (route, options) => {
            assert.equal(route, '/api/v1/updates');
            if (options?.method === 'POST') {
                assert.equal(JSON.parse(options.body).action, 'check');
                current = { ...afterCheck, checked_at: afterCheck.checked_at + 1 };
            } else return { ...current };
        },
    });
    current = afterCheck;
    await reauthenticated.checkPanelGithubUpdate();
    assert.match(nodes['#panelUpdateNoticeText'].textContent, /Backhaul.*مالکیت/);
    const beforeExplicitStatus = htmlReads;
    current = { ...afterCheck, backhaul_upgrade_skipped: false, state: 'current', update_available: false };
    await openedDuringInstall.loadGithubUpdate();
    assert.equal(htmlReads, beforeExplicitStatus);
    assert.equal(nodes['#panelUpdateNotice'].hidden, true);
} else {
    delete status.backhaul_upgrade_skipped;
    await update.loadGithubUpdate();
    assert.equal(nodes['#panelUpdateNotice'].hidden, false);
    status.backhaul_upgrade_skipped = false;
    await update.loadGithubUpdate();
    assert.equal(nodes['#panelUpdateNotice'].hidden, true);
}
""")
        fixtures = dict(status=status, runUpdate=run_update, beforeRollback=before_rollback, afterCheck=after_check)
        subprocess.run(['node', str(test), json.dumps(fixtures)],
                       check=True, timeout=10)

    def assert_panel_update_rollback(self, status):
        built = self.folder / 'github-rollback.mjs'
        subprocess.run([str(ROOT / 'node_modules/.bin/esbuild'), 'web/src/panel/github.ts',
                        '--bundle', '--platform=node', '--format=esm', f'--outfile={built}', '--log-level=error'],
                       cwd=ROOT, check=True, timeout=10)
        test = self.folder / 'panel-rollback-test.mjs'
        test.write_text(r"""
import assert from 'node:assert/strict';
import { createGithubFeatures } from './github-rollback.mjs';
const ids = ['#githubUpdateState', '#githubUpdateMessage', '#githubUpdateButton',
             '#panelUpdateNotice', '#panelUpdateNoticeText', '#panelUpdateNoticeButton', '#globalError'];
const nodes = Object.fromEntries(ids.map((id) => [id, {
    hidden: true, textContent: '', disabled: false, addEventListener() {},
}]));
globalThis.document = { querySelector: (id) => nodes[id] ?? null, querySelectorAll: () => [] };
globalThis.window = { confirm: () => true };
globalThis.setTimeout = (fn) => { fn(); };
globalThis.fetch = async (route, options) => {
    assert.equal(route, '/');
    assert.equal(options.cache, 'no-store');
    return new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
};
const { status, errorMessage } = JSON.parse(process.argv[2]);
const available = { state: 'available', current_version: 'delta.18', latest_version: 'delta.22',
    checked_at: 1, update_available: true };
const checked = { ...available, checked_at: 2 };
const installing = { ...available, current_version: 'delta.22', state: 'installing', error: null };
const responses = [available, checked, installing, status];
const actions = [];
const state = { role: 'admin', page: 'settings', panelUpdateStatus: null };
const api = async (_route, options) => {
    if (options?.method === 'POST') { actions.push(JSON.parse(options.body).action); return { ok: true }; }
    return responses.shift();
};
await createGithubFeatures({state, api, panelVersion: () => 'delta.18'}).runPanelUpdate();
assert.deepEqual(actions, ['check', 'apply']);
assert.equal(state.panelUpdateStatus.state, 'error');
assert.equal(state.panelUpdateStatus.current_version, 'delta.18');
assert.ok(nodes['#globalError'].textContent.includes(errorMessage));
assert.equal(nodes['#githubUpdateButton'].disabled, false);
""")
        fixtures = {'status': status, 'errorMessage': status['error']}
        subprocess.run(['node', str(test), json.dumps(fixtures)], check=True, timeout=10)

if __name__ == '__main__':
    unittest.main(verbosity=2)
