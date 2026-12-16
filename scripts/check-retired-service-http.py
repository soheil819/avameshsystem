#!/usr/bin/env python3
"""Retired provider surfaces stay unavailable even on an upgraded Core."""
import contextlib
from pathlib import Path
import runpy
import sqlite3
import tempfile
from unittest.mock import patch

fixture = runpy.run_path(str(Path(__file__).with_name('check-panel-auth-policy.py')))
panel, request = fixture['panel'], fixture['request']
routes = [
    '/api/v1/auth/pasarguard',
    '/api/v1/settings/ava-service/pasarguard',
    '/api/v1/settings/ava-service/directory/users/search',
    '/api/v1/settings/ava-service/mmd',
    '/api/v1/settings/ava-service/mmd-provider',
    '/api/v1/settings/ava-service/subscriptions?billing=1',
    '/api/v1/settings/ava-service/wallets?topups=1',
    '/api/v1/settings/ava-service/mmd-billing',
    '/api/v1/ava-service/manager',
    '/api/v1/ava-service/customer',
    '/api/v1/ava-service/mmd/representative/login',
    '/api/v1/ava-service/mmd/customer',
    '/api/v1/telegram/ava-service/capabilities',
    '/api/v1/telegram/ava-service/billing/pasarguard',
    '/api/v1/telegram/ava-service/billing/mmd',
    '/api/v1/settings/telegram/ava-service',
    '/ava/sub/' + 'X' * 43,
    '/ava/mmd/sub/' + 'Y' * 43,
]

with tempfile.TemporaryDirectory() as directory, contextlib.ExitStack() as stack:
    base = Path(directory)
    for name, value in [('BASE', base), ('DB', base / 'test.db'), ('SESSIONS', {})]:
        stack.enter_context(patch.object(panel, name, value))
    stack.enter_context(patch.object(panel, 'server_rows', return_value=[{'id': 'fixture'}]))
    secret = base / 'pasarguard-private' / 'credential.enc'
    secret.parent.mkdir()
    secret.write_bytes(b'legacy fixture only')
    with sqlite3.connect(panel.DB) as db:
        db.execute('CREATE TABLE ava_renewal_requests(id INTEGER, state TEXT)')
        db.execute("INSERT INTO ava_renewal_requests VALUES(1, 'review')")
    with panel.db() as db:
        db.execute('INSERT INTO accounts(name,role,digest) VALUES(?,?,?)',
                   ('admin', 'admin', panel.password_digest(fixture['PASSWORD'])))
    with fixture['running_panel'](https='0', force_totp='0', remote=False) as port:
        status, headers, _ = request(port, '/api/v1/auth/login',
                                     {'username': 'admin', 'password': fixture['PASSWORD']})
        assert status == 200
        cookie = headers['Set-Cookie'].split(';')[0]
        assert request(port, '/api/v1/auth/session', cookie=cookie)[2]['role'] == 'admin'
        assert request(port, '/api/v1/servers', cookie=cookie)[2]['items'][0]['id'] == 'fixture'
        for path in routes:
            for payload in (None, {'action': 'billing_accept', 'id': 1}):
                status, _, body = request(port, path, payload, cookie=cookie)
                assert status == 404, (path, payload, status, body)
    assert secret.read_bytes() == b'legacy fixture only'
    with sqlite3.connect(panel.DB) as db:
        assert db.execute('SELECT * FROM ava_renewal_requests').fetchall() == [(1, 'review')]
print('Retired provider links, login, billing, and receipts return 404; native login and inventory remain available.')
