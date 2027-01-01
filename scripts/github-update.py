#!/usr/bin/env python3
"""Check and install verified avameshsystem updates from GitHub releases."""
import argparse
import json
import os
import pathlib
import pwd
import re
import shutil
import signal
import stat
import subprocess
import tarfile
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

OWNER = 'soheil819'
REPOSITORY = 'avameshsystem'
REF = 'latest-release'
API = f'https://api.github.com/repos/{OWNER}/{REPOSITORY}'
STATUS = pathlib.Path('/var/lib/tunnelmgr/github-update.json')
CHANNEL_FILE = pathlib.Path('/etc/tunnelmgr/update-channel')
# The signed archives and their expanded trees can exceed a small /run tmpfs.
# /var/cache is normally disk-backed; validate every ancestor before use.
UPDATE_STAGING_PARENT = pathlib.Path('/var/cache')
UPDATE_STAGING_RESERVE_BYTES = 16 * 1024 * 1024
INSTALLED_APP = pathlib.Path('/opt/tunnelmgr/tunnelmgr/tunnelctl.py')
TOKEN_FILE = pathlib.Path('/var/lib/tunnelmgr/github-dashboard-token.enc')
TOKEN_KEY = pathlib.Path('/var/lib/tunnelmgr/mfa.key')
ALLOWED_SIGNERS = pathlib.Path('/opt/tunnelmgr/packaging/avaTUN-release-allowed-signers')
USER_AGENT = 'avaTUN-update-checker'
ROLLBACK_COMPLETED_MARKER = 'AVATUN_ROLLBACK_COMPLETED'
# systemd bounds the complete updater run. Its stop timeout is separate so
# update-release.sh can restore the snapshot after systemd sends SIGTERM.
UPDATE_START_TIMEOUT_SECONDS = 2700
UPDATE_STOP_TIMEOUT_SECONDS = 900
GITHUB_REQUEST_TIMEOUT_SECONDS = 20
MAX_ANNOTATED_TAG_DEPTH = 4
UPDATE_METADATA_REQUEST_LIMIT = 1 + 2 * (2 + MAX_ANNOTATED_TAG_DEPTH)
RELEASE_ARCHIVE_DOWNLOAD_TIMEOUT_SECONDS = 180
RELEASE_SIGNATURE_DOWNLOAD_TIMEOUT_SECONDS = 60
RELEASE_SIGNATURE_VERIFY_TIMEOUT_SECONDS = 30
VERSION_PHASES = ('alpha','beta','gamma','delta','epsilon','zeta','eta','theta','iota','kappa',
                  'lambda','mu','nu','xi','omicron','pi','rho','sigma','tau','upsilon','phi','chi','psi','omega')
VERSION_PATTERN = r'(?:\d+(?:\.\d+){2,3}|(?:'+'|'.join(VERSION_PHASES)+r')\.\d{2})'
VERSION_RE = re.compile(r'^APP_VERSION\s*=\s*[\'\"]('+VERSION_PATTERN+r')[\'\"]', re.M)
SIGNER_IDENTITY = 'release@avameshsystem'
SIGNATURE_NAMESPACE = 'avaTUN-release@avameshsystem'


def github_token():
    # The release repository is public. A configured token is an optional
    # allowance for the GitHub API rate limit, not a prerequisite.
    if not TOKEN_FILE.is_file() or not TOKEN_KEY.is_file():
        return ''
    try:
        from cryptography.fernet import Fernet
        return Fernet(TOKEN_KEY.read_bytes()).decrypt(TOKEN_FILE.read_text().strip().encode()).decode().strip()
    except Exception:
        return ''


class GitHubRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        old=urllib.parse.urlsplit(request.full_url);new=urllib.parse.urlsplit(new_url)
        host=(new.hostname or '').lower()
        trusted=host in ('api.github.com','github.com') or host.endswith('.githubusercontent.com')
        if new.scheme!='https' or not trusted or new.username or new.password:
            raise urllib.error.URLError('GitHub returned an untrusted release download redirect.')
        redirected=super().redirect_request(request,response,code,message,headers,new_url)
        if redirected and old.hostname!=new.hostname:
            redirected.remove_header('Authorization')
        return redirected


HTTP=urllib.request.build_opener(GitHubRedirectHandler())


def version_tuple(value):
    value=str(value)
    match=re.fullmatch(r'([a-z]+)\.(\d{2})',value)
    if match and match.group(1) in VERSION_PHASES:
        return (1,VERSION_PHASES.index(match.group(1)),int(match.group(2)))
    legacy=re.fullmatch(r'(\d+(?:\.\d+){2,3})',value)
    if legacy:return (0,*map(int,legacy.group(1).split('.')))
    raise ValueError('Invalid avameshsystem version string.')


def request(url, accept='application/vnd.github+json', timeout=GITHUB_REQUEST_TIMEOUT_SECONDS):
    headers={'Accept': accept, 'User-Agent': USER_AGENT}
    if urllib.parse.urlsplit(url).hostname=='api.github.com':
        headers['X-GitHub-Api-Version']='2026-03-10'
        token=github_token()
        if token:headers['Authorization']='Bearer '+token
    req = urllib.request.Request(url, headers=headers)
    previous_handler = signal.getsignal(signal.SIGALRM)
    previous_timer = signal.getitimer(signal.ITIMER_REAL)
    if previous_timer[0] > 0:
        raise RuntimeError('Cannot start a bounded GitHub request while another process alarm is active.')
    started = time.monotonic()

    def deadline_expired(_signum, _frame):
        raise TimeoutError(f'GitHub request exceeded its {timeout}s total deadline.')

    signal.signal(signal.SIGALRM, deadline_expired)
    signal.setitimer(signal.ITIMER_REAL, timeout)
    try:
        try:
            with HTTP.open(req, timeout=timeout) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if 'Authorization' not in headers or error.code not in (401,403,404):
                raise
            # A revoked, expired or restricted optional token must not make
            # public release metadata unavailable. Retry within the same alarm.
            error.close()
            headers.pop('Authorization')
            remaining=max(0.001, timeout-(time.monotonic()-started))
            with HTTP.open(urllib.request.Request(url, headers=headers), timeout=remaining) as response:
                return response.read()
    except urllib.error.HTTPError as error:
        # urllib raises HTTPError before returning a response. Capture the
        # small rate-limit body while the same total deadline is still active.
        if error.code == 403:
            try:
                error._github_error_body = error.read(4096)
            except TimeoutError:
                error.close()
                raise
            except Exception:
                error._github_error_body = b''
            finally:
                error.close()
        raise
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous_handler)
        if previous_timer[0] > 0:
            remaining = max(0.000001, previous_timer[0] - (time.monotonic() - started))
            signal.setitimer(signal.ITIMER_REAL, remaining, previous_timer[1])


def is_github_rate_limit(error):
    if not isinstance(error, urllib.error.HTTPError) or error.code != 403:
        return False
    detail = getattr(error, '_github_error_body', b'').decode('utf-8', 'replace').lower()
    return 'rate limit' in detail


def installed_version():
    source = INSTALLED_APP.read_text()
    match = VERSION_RE.search(source)
    if not match:
        raise ValueError('Installed avameshsystem version could not be read.')
    return match.group(1)


def configured_channel():
    try:
        return 'beta' if CHANNEL_FILE.read_text().strip() == 'beta' else 'stable'
    except OSError:
        return 'stable'


def beta_release(release):
    # Pilot releases are not offered to general beta-channel users.
    return (release.get('prerelease') is True and not release.get('draft')
            and release.get('name') == f"avameshsystem {release.get('tag_name')} (Beta)")


def remote_release(channel='stable'):
    # The stable channel never looks at prereleases. Beta can pick a more
    # recent explicitly public beta, falling back to the current stable.
    release = json.loads(request(f'{API}/releases/latest'))
    version = release.get('tag_name', '')
    try:
        stable_order = version_tuple(version)
    except ValueError as error:
        raise ValueError('GitHub latest release has an unsupported avameshsystem version tag.') from error
    if release.get('draft') or release.get('prerelease'):
        raise ValueError('GitHub latest release is not a published stable release.')
    if channel == 'beta':
        candidates = []
        for item in json.loads(request(f'{API}/releases?per_page=30')):
            if beta_release(item):
                try:
                    order = version_tuple(item.get('tag_name', ''))
                except ValueError:
                    continue
                if order > stable_order:
                    candidates.append((order, item['tag_name']))
        if candidates:
            version = max(candidates)[1]
    tag_url = f'{API}/git/ref/tags/{urllib.parse.quote(version, safe="")}'
    target = json.loads(request(tag_url)).get('object', {})
    for _ in range(MAX_ANNOTATED_TAG_DEPTH):
        if target.get('type') == 'commit':
            break
        if target.get('type') != 'tag' or not re.fullmatch(r'[0-9a-f]{40}', target.get('sha', '')):
            raise ValueError('GitHub release tag does not point to a commit.')
        target = json.loads(request(f'{API}/git/tags/{target["sha"]}')).get('object', {})
    commit = target.get('sha', '')
    if target.get('type') != 'commit' or not re.fullmatch(r'[0-9a-f]{40}', commit):
        raise ValueError('GitHub returned an invalid release commit ID.')
    return commit, version


def release_archive(version, expected_commit, channel='stable'):
    tag_url = f'{API}/git/ref/tags/{urllib.parse.quote(version, safe="")}'
    target = json.loads(request(tag_url)).get('object', {})
    for _ in range(MAX_ANNOTATED_TAG_DEPTH):
        if target.get('type') == 'commit':
            break
        if target.get('type') != 'tag' or not re.fullmatch(r'[0-9a-f]{40}', target.get('sha', '')):
            raise ValueError('GitHub release tag does not point to a commit.')
        target = json.loads(request(f'{API}/git/tags/{target["sha"]}')).get('object', {})
    if target.get('type') != 'commit' or target.get('sha') != expected_commit:
        raise ValueError('GitHub release tag does not match the checked release commit.')
    release = json.loads(request(f'{API}/releases/tags/{urllib.parse.quote(version, safe="")}'))
    if release.get('draft') or release.get('tag_name') != version:
        raise ValueError('A published GitHub release is not available for this version.')
    if release.get('prerelease') and not (channel == 'beta' and beta_release(release)):
        raise ValueError('Release does not belong to the selected update channel.')
    assets = {asset.get('name'): asset for asset in release.get('assets', [])}
    # Public release download URLs do not require a GitHub access token.
    # Construct only exact known filenames on the project's own GitHub path.
    urls=[]
    for suffix in ('','.sig'):
        asset=next((assets.get(f'{prefix}-{version}.tar.gz{suffix}')
                    for prefix in ('avameshsystem','avaTUN')
                    if f'{prefix}-{version}.tar.gz{suffix}' in assets), None)
        if not isinstance(asset,dict):
            raise ValueError('The signed public GitHub release files are not available yet.')
        parsed=urllib.parse.urlsplit(asset.get('url') or '')
        if parsed.scheme!='https' or parsed.hostname!='api.github.com' or not re.fullmatch(
                f'/repos/{OWNER}/{REPOSITORY}/releases/assets/[0-9]+',parsed.path):
            raise ValueError('GitHub returned an invalid release asset.')
        public_url=f'https://github.com/{OWNER}/{REPOSITORY}/releases/download/{urllib.parse.quote(version,safe="")}/{urllib.parse.quote(asset["name"],safe="")}'
        if asset.get('browser_download_url') and asset['browser_download_url']!=public_url:
            raise ValueError('GitHub returned an unexpected public release download URL.')
        urls.append(public_url)
    return tuple(urls)



def verify_release_archive(archive, signature):
    if not ALLOWED_SIGNERS.is_file():
        raise RuntimeError('The pinned avameshsystem release signing key is missing; update the panel installation first.')
    verifier=shutil.which('ssh-keygen')
    if not verifier:
        raise RuntimeError('OpenSSH ssh-keygen is required to verify the release signature.')
    result=subprocess.run([verifier,'-Y','verify','-f',str(ALLOWED_SIGNERS),'-I',SIGNER_IDENTITY,
                          '-n',SIGNATURE_NAMESPACE,'-s',str(signature)],
                         input=archive.read_bytes(),capture_output=True,text=False,
                         timeout=RELEASE_SIGNATURE_VERIFY_TIMEOUT_SECONDS)
    if result.returncode:
        raise RuntimeError('Release signature verification failed; the archive was not installed.')


def read_status():
    try:
        return json.loads(STATUS.read_text())
    except (OSError, ValueError):
        return {}


def write_status(data):
    STATUS.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=STATUS.name + '.', dir=STATUS.parent)
    temp = pathlib.Path(temp_name)
    try:
        try:
            os.fchown(fd, os.geteuid(), pwd.getpwnam('tunnelmgr').pw_gid)
        except (PermissionError, KeyError):
            pass
        os.fchmod(fd, 0o640)
        with os.fdopen(fd, 'w') as stream:
            fd = -1
            json.dump(data, stream, ensure_ascii=False, separators=(',', ':'))
            stream.write('\n')
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, STATUS)
    finally:
        if fd >= 0:
            os.close(fd)
        temp.unlink(missing_ok=True)


def cached_release_after_rate_limit(previous, current, error, channel='stable'):
    """Reuse a recently checked release only when GitHub applies its API limit."""
    if not isinstance(error, urllib.error.HTTPError) or error.code != 403:
        return None
    detail = getattr(error, '_github_error_body', b'').decode('utf-8', 'replace').lower()
    if 'rate limit' not in detail:
        return None
    try:
        latest = previous.get('latest_version')
        version_tuple(latest)
        checked_at = float(previous.get('checked_at', 0))
        commit = previous.get('latest_commit', '')
        archive = previous.get('archive_url', '')
        signature = previous.get('signature_url', '')
        commit_url = previous.get('commit_url', '')
        update_available = previous.get('update_available') is True
        version_is_usable = (
            version_tuple(latest) > version_tuple(current) if update_available
            else version_tuple(latest) == version_tuple(current)
        )
        valid = (
            previous.get('repository') == f'{OWNER}/{REPOSITORY}'
            and previous.get('ref') == REF
            and previous.get('channel', 'stable') == channel
            and isinstance(previous.get('update_available'), bool)
            and previous.get('current_version') == current
            and version_is_usable
            and time.time() - checked_at <= 6 * 60 * 60
            and re.fullmatch(r'[0-9a-f]{40}', commit)
            and commit_url == f'https://github.com/{OWNER}/{REPOSITORY}/commit/{commit}'
            and (not update_available or (
                (archive in tuple(f'https://github.com/{OWNER}/{REPOSITORY}/releases/download/{latest}/{p}-{latest}.tar.gz' for p in ('avameshsystem','avaTUN'))
                 and signature in tuple(f'https://github.com/{OWNER}/{REPOSITORY}/releases/download/{latest}/{p}-{latest}.tar.gz.sig' for p in ('avameshsystem','avaTUN')))
                or (urllib.parse.urlsplit(archive).hostname=='api.github.com'
                    and urllib.parse.urlsplit(signature).hostname=='api.github.com'
                    and urllib.parse.urlsplit(archive).path.startswith(f'/repos/{OWNER}/{REPOSITORY}/releases/assets/')
                    and urllib.parse.urlsplit(signature).path.startswith(f'/repos/{OWNER}/{REPOSITORY}/releases/assets/'))
            ))
        )
    except (TypeError, ValueError):
        valid = False
    if not valid:
        return None
    return {
        **previous, 'current_version': current,
        'state': 'available' if update_available else 'current',
        'checked_at': time.time(), 'error': None, 'stale': True,
        'check_note': 'Using a recently verified release because GitHub API rate limit was reached.',
    }


def check(save=True):
    channel = configured_channel()
    previous = read_status()
    if previous.get("channel", "stable") != channel:
        previous = {}
    current = installed_version()
    try:
        commit, latest = remote_release(channel)
        newer = version_tuple(latest) > version_tuple(current)
        archive_url,signature_url = release_archive(latest, commit, channel) if newer else (None,None)
        status = {
            'repository': f'{OWNER}/{REPOSITORY}', 'ref': REF, 'channel': channel,
            'current_version': current, 'latest_version': latest,
            'latest_commit': commit,
            'archive_url': archive_url,
            'signature_url': signature_url,
            'commit_url': f'https://github.com/{OWNER}/{REPOSITORY}/commit/{commit}',
            'update_available': newer,
            'state': 'available' if newer else 'current',
            'checked_at': time.time(), 'error': None,
        }
    except Exception as error:
        status = cached_release_after_rate_limit(previous, current, error, channel)
        if status is None:
            status = {
            **previous, 'channel': channel, 'current_version': current, 'checked_at': time.time(),
            'state': 'error', 'error': f'{type(error).__name__}: {str(error)[:300]}',
            }
    if save:
        write_status(status)
    return status


def check_staging_space(directory, required_bytes):
    free = shutil.disk_usage(directory).free
    required = required_bytes + UPDATE_STAGING_RESERVE_BYTES
    if free < required:
        mib = 1024 * 1024
        raise RuntimeError(f'Insufficient update staging space on {UPDATE_STAGING_PARENT}: '
                           f'{free // mib} MiB available; at least {(required + mib - 1) // mib} MiB required. '
                           'No installer was started.')


def safe_extract(archive, destination):
    root = pathlib.Path(destination).resolve()
    with tarfile.open(archive, 'r:gz') as bundle:
        members = bundle.getmembers()
        for member in members:
            name = pathlib.PurePosixPath(member.name)
            if name.is_absolute() or '..' in name.parts or member.issym() or member.islnk():
                raise ValueError('GitHub archive contains an unsafe path.')
        for member in members:
            target = (root / member.name).resolve()
            if target != root and root not in target.parents:
                raise ValueError('GitHub archive path leaves the update directory.')
        # The archive has already passed signature verification in install().
        # Check the unpacked size before writing files or starting the installer.
        check_staging_space(root, sum(member.size for member in members if member.isfile()))
        bundle.extractall(root)


def root_only_staging_parent():
    # lstat rejects symlinks. Check the entire chain so an unprivileged user
    # cannot redirect or replace the verified payload through a writable parent.
    for directory in (*reversed(UPDATE_STAGING_PARENT.parents), UPDATE_STAGING_PARENT):
        try:
            metadata = directory.lstat()
        except OSError as error:
            raise RuntimeError('Root-only update staging directory is unavailable.') from error
        if (not stat.S_ISDIR(metadata.st_mode) or metadata.st_uid != 0 or
                metadata.st_mode & 0o022):
            raise RuntimeError('Update staging directory and ancestors must be non-writable root-owned directories.')
    return str(UPDATE_STAGING_PARENT)


def run_release_installer(installer):
    termination_requested = []

    def defer_sigterm(signum, _frame):
        # The shell installer inherits the default disposition after exec and
        # can run its TERM/EXIT rollback traps. Keep this parent alive until
        # that child reports the rollback.
        termination_requested.append(signum)

    previous_sigterm = signal.signal(signal.SIGTERM, defer_sigterm)
    try:
        update = subprocess.run(['/bin/sh', str(installer)], capture_output=True, text=True)
    finally:
        signal.signal(signal.SIGTERM, previous_sigterm)
    detail = (update.stderr or update.stdout or 'Release installer returned an error.')[-900:]
    if termination_requested:
        if (update.returncode == 143 and
                ROLLBACK_COMPLETED_MARKER in update.stdout.splitlines()):
            raise RuntimeError(f'Update installer was interrupted; rollback completed. {detail}')
        raise RuntimeError(f'Update installer was interrupted; rollback completion could not be confirmed. {detail}')
    if update.returncode:
        raise RuntimeError(detail)
    return update


def install():
    status = check(save=False)
    if status.get('state') == 'error':
        write_status(status)
        raise RuntimeError(status['error'])
    if not status.get('update_available'):
        status['state'] = 'current'
        write_status(status)
        print('No newer avameshsystem version is available.')
        return

    status['state'] = 'installing'
    status['started_at'] = int(time.time())
    write_status(status)
    try:
        # This process runs as root. Keep the verified archive and extracted
        # installer in a private directory on the validated root-owned disk
        # path so tunnelmgr cannot replace files between verification and root execution.
        with tempfile.TemporaryDirectory(prefix='avatun-github-update-',
                                          dir=root_only_staging_parent()) as tmp:
            work = pathlib.Path(tmp)
            archive = work / 'source.tar.gz'
            archive_bytes = request(status['archive_url'], 'application/octet-stream',
                                    timeout=RELEASE_ARCHIVE_DOWNLOAD_TIMEOUT_SECONDS)
            check_staging_space(work, len(archive_bytes))
            archive.write_bytes(archive_bytes)
            del archive_bytes
            signature = work / 'source.tar.gz.sig'
            signature.write_bytes(request(status['signature_url'], 'application/octet-stream',
                                          timeout=RELEASE_SIGNATURE_DOWNLOAD_TIMEOUT_SECONDS))
            verify_release_archive(archive, signature)
            extract = work / 'source'
            extract.mkdir(mode=0o700)
            safe_extract(archive, extract)
            roots = [path for path in extract.iterdir() if path.is_dir()]
            source = next((path for path in roots if (path / 'scripts/update-release.sh').is_file()), None)
            if source is None:
                raise ValueError('GitHub archive is missing its update installer.')
            source_version = VERSION_RE.search((source / 'tunnelmgr/tunnelctl.py').read_text())
            if not source_version or source_version.group(1) != status['latest_version']:
                raise ValueError('Downloaded source version does not match the checked GitHub version.')
            # Do not impose subprocess.run(timeout=...): on POSIX it kills the
            # installer, which prevents its EXIT trap from rolling back. At
            # the systemd start deadline, let the shell receive SIGTERM and
            # roll back while this parent waits for it to finish.
            if status.get('channel', 'stable') != configured_channel():
                raise RuntimeError('Update channel changed before installation; check again.')
            update = run_release_installer(source / 'scripts/update-release.sh')
            for line in update.stdout.splitlines():
                if line.startswith('Backhaul upgrade skipped:'):
                    print(line)
        current = installed_version()
        status.update({'current_version': current, 'latest_version': current,
                       'update_available': False, 'state': 'updated',
                       'updated_at': int(time.time()), 'error': None})
        write_status(status)
        print(f'Updated avameshsystem to {current}.')
    except Exception as error:
        status.update({'state': 'error', 'error': f'{type(error).__name__}: {str(error)[:300]}',
                       'failed_at': int(time.time())})
        write_status(status)
        raise


def mark_bootstrap_handoff_started():
    status = read_status()
    status.update({'current_version': installed_version(),
                   'state': 'installing', 'update_available': True,
                   'started_at': int(time.time()), 'error': None})
    write_status(status)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=('check', 'install', 'handoff-started'))
    args = parser.parse_args()
    if args.action == 'check':
        print(json.dumps(check(), ensure_ascii=False))
    elif args.action == 'install':
        install()
    else:
        mark_bootstrap_handoff_started()


if __name__ == '__main__':
    main()
