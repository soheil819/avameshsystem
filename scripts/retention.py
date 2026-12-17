#!/usr/bin/env python3
"""Maintain AvaMesh rollback copies and retained logs; no live log truncation."""
import pathlib
import re
import shutil
import stat
import subprocess
import sys
import os

SNAPSHOTS = pathlib.Path('/var/backups/tunnelmgr')
LOGS = pathlib.Path('/var/log')
SNAPSHOT_NAME = re.compile(r'release\.[A-Za-z0-9]{6}\Z')
VERSION = re.compile(r'^APP_VERSION="([a-z0-9][a-z0-9.\-]{0,63})"$', re.MULTILINE)
ROTATED = re.compile(r'haproxy\.log\.[0-9]+(?:\.(?:gz|xz|zst))?\Z')
MiB = 1024**2


def safe_stat(path, kind):
    s = path.lstat()
    if not kind(s.st_mode) or s.st_uid != os.geteuid() or s.st_mode & 0o022:
        raise RuntimeError(f'Unsafe rollback path: {path}')
    return s


def inspect_snapshot(path):
    s = safe_stat(path, stat.S_ISDIR)
    safe_stat(path / 'ready', stat.S_ISREG)
    safe_stat(path / 'app', stat.S_ISDIR)
    safe_stat(path / 'app/tunnelmgr', stat.S_ISDIR)
    source = path / 'app/tunnelmgr/tunnelctl.py'
    safe_stat(source, stat.S_ISREG)
    match = VERSION.search(source.read_text(encoding='utf-8'))
    if not match:
        raise RuntimeError(f'Cannot identify rollback version: {path.name}')
    return (s.st_mtime_ns, path, match[1])


def snapshots(root):
    if not root.exists() and not root.is_symlink():
        return []
    safe_stat(root, stat.S_ISDIR)
    result = []
    for p in root.iterdir():
        if not SNAPSHOT_NAME.fullmatch(p.name):
            continue
        try:
            result.append(inspect_snapshot(p))
        except (OSError, RuntimeError, UnicodeError) as exc:
            print(f'Skipping unverified backup {p.name}: {exc}', file=sys.stderr)
    return sorted(result, reverse=True)


def resolve_snapshot(root, name):
    # Preserve the documented absolute path form but reject all other paths.
    name = str(name)
    leaf = pathlib.Path(name).name
    if not SNAPSHOT_NAME.fullmatch(leaf) or name not in (leaf, str(root / leaf)):
        raise RuntimeError('Choose a release ID from the backups list')
    safe_stat(root, stat.S_ISDIR)
    return inspect_snapshot(root / leaf)


def prune_snapshots(root):
    keep = set()
    candidates = []
    for _, p, version in snapshots(root):
        if version not in keep and len(keep) < 2:
            keep.add(version)
        else:
            candidates.append(p)
    # Never traverse a mounted volume inside a rollback copy.
    mounts = [line.split()[4] for line in pathlib.Path('/proc/self/mountinfo').read_text().splitlines()] if sys.platform == 'linux' else []
    for p in candidates:
        if any(m == str(p) or m.startswith(str(p) + '/') for m in mounts):
            raise RuntimeError(f'Refusing to prune mounted rollback path: {p}')
    for p in candidates:
        shutil.rmtree(p)


def prune_haproxy(logs, budget=256 * MiB):
    def allocation(s):
        return s.st_blocks * 512
    active = logs / 'haproxy.log'
    active_stats = active.lstat() if active.exists() else None
    total = allocation(active_stats) if active_stats and stat.S_ISREG(active_stats.st_mode) else 0
    files = []
    for p in logs.iterdir():
        if ROTATED.fullmatch(p.name):
            s = p.lstat()
            if stat.S_ISREG(s.st_mode) and s.st_nlink == 1:
                files.append((s.st_mtime_ns, p, s))
                total += allocation(s)
    for _, p, s in sorted(files):
        if total <= budget:
            break
        current = p.lstat()
        if (current.st_dev, current.st_ino, current.st_nlink) != (s.st_dev, s.st_ino, 1):
            continue
        p.unlink()
        total -= allocation(s)
    return total


def restore_app(source, destination):
    protected = {"update-release.sh", "retention.py", "install-log-retention.sh"}
    for item in source.iterdir():
        if item.name == 'scripts':
            safe_stat(item, stat.S_ISDIR)
            scripts = destination / 'scripts'
            safe_stat(scripts, stat.S_ISDIR)
            for script in item.iterdir():
                if script.name not in protected:
                    subprocess.run(['/bin/cp', '-a', '--', str(script), str(scripts) + '/'], check=True)
        else:
            subprocess.run(['/bin/cp', '-a', '--', str(item), str(destination) + '/'], check=True)


def main():
    if os.geteuid() != 0:
        raise RuntimeError('Run AvaMesh maintenance as root')
    op, *args = sys.argv[1:]
    if op == 'list' and not args:
        for _, path, version in snapshots(SNAPSHOTS):
            print(f'{path.name}\t{version}')
    elif op == 'check' and len(args) == 1:
        _, path, version = resolve_snapshot(SNAPSHOTS, args[0])
        print(f'{path}\n{version}')
    elif op == 'prune' and not args:
        prune_snapshots(SNAPSHOTS)
    elif op == 'restore-app' and len(args) == 2:
        restore_app(*map(pathlib.Path, args))
    elif op == 'logs' and not args:
        subprocess.run(['/usr/bin/journalctl', '--vacuum-size=768M'], check=True)
        prune_haproxy(LOGS)
    else:
        raise RuntimeError('Invalid maintenance command')


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)
