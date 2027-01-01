"""One fixed WireGuard opt-in RPC behind privd's existing SO_PEERCRED check."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import secrets
import sys
import threading
import time

if __name__ == '__main__':
    # Invoked with -IB under the service account, never a shell payload.
    sys.path.insert(0, '/opt/tunnelmgr/tunnelmgr')

import mesh_wg_profile as profile

PROTOCOL = 1
VERSION = re.search(r'^APP_VERSION="([^"]+)"', Path(__file__).with_name(
    'tunnelctl.py').read_text(encoding='utf8'), re.M).group(1)
_LOCK = threading.Lock()
_PERMITS = {}
TTL = 180
_HEX = re.compile('[0-9a-f]{64}')


def request(action, generation, challenge=None):
    body = dict(op='mesh-wg-consent', id='mesh', action=action, protocol=PROTOCOL,
                version=VERSION, generation=generation)
    if challenge is not None:
        body['challenge'] = challenge
    return body


def validate(body):
    if not isinstance(body, dict):
        raise ValueError('Invalid consent message')
    action = body.get('action')
    generation = body.get('generation')
    challenge = body.get('challenge')
    if (action not in ('inspect', 'prepare', 'enable')
            or not isinstance(generation, str) or not _HEX.fullmatch(generation)
            or type(body.get('protocol')) is not int
            or (action == 'enable' and not (isinstance(challenge, str) and _HEX.fullmatch(challenge)))
            or (action != 'enable' and 'challenge' in body)
            or body != request(action, generation, challenge)):
        raise ValueError('Invalid consent message')


def state():
    try:
        profile.require_mesh_tools()
    except ValueError:
        return 'tools'
    try:
        if not profile._safe_directory(profile._GATE.parent.lstat()):
            return 'unsafe'
        try:
            profile._GATE.lstat()
        except FileNotFoundError:
            return 'disabled'
        profile.require_lab_opt_in()
        return 'enabled'
    except (OSError, ValueError):
        return 'unsafe'


def handle(body):
    validate(body)
    if os.geteuid() != 0:
        raise PermissionError('Root required')
    action, generation = body['action'], body['generation']
    reply = dict(protocol=PROTOCOL, version=VERSION, generation=generation)
    with _LOCK:
        if action != 'inspect':
            now = time.monotonic()
            for key, (_, deadline) in list(_PERMITS.items()):
                if deadline <= now:
                    del _PERMITS[key]
        if action == 'enable':
            permit = _PERMITS.pop(body['challenge'], None)
            if not permit or permit[0] != generation:
                raise ValueError('Invalid or expired consent')
        status = state()
        if status == 'disabled' and action == 'prepare':
            if len(_PERMITS) >= 32:
                raise ValueError('Too many outstanding requests')
            key = secrets.token_hex(32)
            _PERMITS[key] = (generation, now + TTL)
            reply['challenge'] = key
        if status == 'disabled' and action == 'enable':
            status = 'created' if profile.enable_local_gate() else 'enabled'
        return dict(reply, state=status)


def relay():
    """The remote entry point accepts exactly one bounded typed request."""
    if os.geteuid() == 0:
        raise PermissionError('Service account required')
    raw = sys.stdin.buffer.read(1025)
    if len(raw) > 1024:
        raise ValueError('Oversized request')
    body = json.loads(raw)
    removal=isinstance(body,dict) and body.get('op')=='mesh-removal'
    if removal:
        import mesh_removal
        mesh_removal.validate(body)
    else:
        validate(body)
    from tunnelctl import privileged
    print(json.dumps(privileged(body, timeout=240 if removal else 6)))


if __name__ == '__main__':
    relay()
