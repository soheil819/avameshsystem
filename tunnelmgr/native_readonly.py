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
import time

BINARY = Path("/opt/tunnelmgr/libexec/avamesh-readonly")
LOG = logging.getLogger(__name__)
# Emit exactly one positive signal per operation/process for deployment checks,
# without leaking versions, addresses or the input configuration.
LOG.setLevel(logging.INFO)
LOG.addHandler(logging.StreamHandler())
LOG.propagate = False
_MATCHED = set()
_MATCH_LOCK = threading.Lock()
_MATCH_COUNTS = {}
_LAST_REPORT = {}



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
    if os.environ.get("AVAMESH_GO_READONLY_SHADOW") != "1" or primary_enabled(operation):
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
                _MATCH_COUNTS[operation] = _MATCH_COUNTS.get(operation, 0) + 1
                now = time.monotonic()
                if operation not in _MATCHED:
                    LOG.info("Go read-only shadow verified (%s)", operation)
                    _MATCHED.add(operation)
                    _LAST_REPORT[operation] = now
                elif operation.startswith("traffic-") and now - _LAST_REPORT.get(operation, 0) >= 60:
                    LOG.info("Go traffic shadow samples (%s) matched=%d", operation, _MATCH_COUNTS[operation])
                    _LAST_REPORT[operation] = now
            return native
        LOG.warning("Go read-only parity mismatch (%s); retaining Python result", operation)
    except (OSError, ValueError, subprocess.SubprocessError, UnicodeError):
        LOG.warning("Go read-only helper unavailable (%s); retaining Python result", operation)
    return reference

def traffic_enabled():
    return (os.environ.get("AVAMESH_GO_READONLY_SHADOW") == "1"
            and os.environ.get("AVAMESH_GO_TRAFFIC_SHADOW") == "1")


def traffic_compare(reference, operation, payload):
    """Separate opt-in; production counters remain Python-authoritative."""
    if not traffic_enabled():
        return reference
    try:
        # Keep payloads bounded and preserve exact integer JSON values.
        raw = json.dumps(payload, separators=(",", ":"), allow_nan=False)
        if len(raw.encode("utf-8")) > 2_000_000:
            return reference
    except (ValueError, TypeError, UnicodeError):
        return reference
    return compare(reference, operation, input_text=raw)

def primary_enabled(operation):
    return (os.environ.get("AVAMESH_GO_NATIVE_PRIMARY") == "1"
            and os.environ.get("AVAMESH_GO_READONLY_SHADOW") == "1"
            and (not operation.startswith("traffic-") or traffic_enabled()))


def primary(operation, *, input_text="", arguments=(), validate=lambda value: False):
    """Native-first path, with an explicit emergency fallback instead of dual run."""
    if not primary_enabled(operation) or not _trusted_binary():
        return None
    try:
        # Keep the SQLite transaction wait bounded for sample preparation.
        timeout = .25 if operation == "traffic-tunnels" else 1
        process = subprocess.run([str(BINARY), operation, *arguments],
            input=input_text.encode("utf-8"), stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, timeout=timeout, check=True,
            env={"PATH":"/usr/bin:/bin","LC_ALL":"C"})
        if len(process.stdout)>2_000_000:raise ValueError("oversized result")
        value=json.loads(process.stdout)
        if not validate(value):raise ValueError("invalid native result")
        with _MATCH_LOCK:
            key="primary:"+operation
            if key not in _MATCHED:
                LOG.info("Go native primary verified (%s)",operation)
                _MATCHED.add(key)
        return value
    except (OSError,ValueError,TypeError,subprocess.SubprocessError,UnicodeError):
        LOG.warning("Go native primary fallback (%s)", operation)
        return None


def traffic_primary(operation, payload, validate):
    if not primary_enabled(operation):return None
    try:
        raw=json.dumps(payload,separators=(",",":"),allow_nan=False)
        if len(raw.encode("utf-8"))>2_000_000:return None
    except (TypeError,ValueError,UnicodeError):return None
    return primary(operation,input_text=raw,validate=validate)


def valid_counter(value):
    return type(value) is int and value>=0


def valid_samples(rows):
    return (isinstance(rows,list) and all(isinstance(row,list) and len(row)==8
            and all(isinstance(x,str) for x in row[:3])
            and all(valid_counter(x) and x<2**63 for x in row[3:])
            and row[3:5]==row[5:7] for row in rows))
