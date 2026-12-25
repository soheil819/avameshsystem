"""Opt-in parity gate for the Go read-only migration.

The reference result remains authoritative. Never invoke the helper on a
production host unless the administrator explicitly enables the pilot and
installs a trusted binary. No live installation is part of this phase.
"""
import json
import logging
import os
from pathlib import Path
import stat
import subprocess
import threading

BINARY = Path("/opt/tunnelmgr/libexec/avamesh-readonly")
LOG = logging.getLogger(__name__)
# Emit exactly one positive signal per operation/process for deployment checks,
# without leaking versions, addresses or the input configuration.
LOG.setLevel(logging.INFO)
LOG.addHandler(logging.StreamHandler())
LOG.propagate = False
_MATCHED = set()
_MATCH_LOCK = threading.Lock()


def _trusted_binary():
    # Reject symlinks, non-root ownership and untrusted writable ancestors.
    for path in (BINARY, *BINARY.parents):
        try:
            info = path.lstat()
        except OSError:
            return False
        expected = stat.S_ISREG if path == BINARY else stat.S_ISDIR
        if not expected(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
            return False
    return True


def compare(reference, operation, *, input_text="", arguments=()):
    if os.environ.get("AVAMESH_GO_READONLY_SHADOW") != "1":
        return reference
    if not _trusted_binary():
        return reference
    try:
        # Fixed, root-owned executable. No shell, no config paths, no credentials,
        # no inherited environment, bounded runtime. Only matching results pass.
        process = subprocess.run(
            [str(BINARY), operation, *arguments],
            input=input_text.encode("utf-8"), stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, timeout=1, check=True,
            env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
        )
        if len(process.stdout) > 2_000_000:
            raise ValueError("oversized result")
        native = json.loads(process.stdout)
        # Compare serialized values to distinguish booleans from integers.
        if json.dumps(native, sort_keys=True) == json.dumps(reference, sort_keys=True):
            with _MATCH_LOCK:
                if operation not in _MATCHED:
                    LOG.info("Go read-only shadow verified (%s)", operation)
                    _MATCHED.add(operation)
            return native
        LOG.warning("Go read-only parity mismatch (%s); retaining Python result", operation)
    except (OSError, ValueError, subprocess.SubprocessError, UnicodeError):
        LOG.warning("Go read-only helper unavailable (%s); retaining Python result", operation)
    return reference
