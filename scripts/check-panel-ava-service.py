#!/usr/bin/env python3
"""Exercise the actual credential endpoint with synthetic data and temporary state."""
import contextlib
import http.client
import json
from pathlib import Path
import runpy
import ssl
import subprocess
import tempfile
from unittest.mock import patch

fixture = runpy.run_path(str(Path(__file__).with_name('check-panel-auth-policy.py')))
panel = fixture['panel']
running_panel = fixture['running_panel']
path = '/api/v1/settings/ava-service/pasarguard'
sentinel = 'synthetic-only-ava-service-api-key'
origin = 'https://panel.test:8765'


def run():
    with tempfile.TemporaryDirectory() as root, contextlib.ExitStack() as stack:
        base = Path(root)
        for k, v in {'BASE': base, 'DB': base/'test.sqlite3', 'PANEL_TLS_DIR': base, 'SESSIONS': {}}.items():
            stack.enter_context(patch.object(panel, k, v))
        rows = stack.enter_context(patch.object(panel, 'server_rows', return_value=[{'id': 'test-node'}]))
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
                        '-days', '1', '-subj', '/CN=panel.test', '-keyout', str(base/'privkey.pem'),
                        '-out', str(base/'fullchain.pem')], check=True, capture_output=True)
        with panel.db() as db:
            db.executemany('INSERT INTO accounts(name,role,digest) VALUES(?,?,?)',
                           [('admin','admin','fixture'), ('viewer','viewer','viewer-fixture')])
        admin = panel._new_session('admin','admin')
        viewer = panel._new_session('viewer','viewer')
        ctx = ssl.create_default_context(cafile=str(base/'fullchain.pem'))
        ctx.check_hostname = False  # Local fixture only, while still pinning the fixture certificate.

        def req(port, payload=None, *, auth=admin, source=origin, tls=True):
            c = (http.client.HTTPSConnection('127.0.0.1', port, context=ctx, timeout=5) if tls else
                 http.client.HTTPConnection('127.0.0.1', port, timeout=5))
            h = {'Host':'panel.test:8765', 'Connection':'close', 'Content-Type':'application/json'}
            if source is not None: h['Origin'] = source
            if auth: h['Cookie'] = 'tunnelmgr_session=' + auth
            try:
                c.request('POST' if payload is not None else 'GET', path,
                          json.dumps(payload) if payload is not None else None, h)
                resp = c.getresponse()
                data = resp.read()
                assert sentinel.encode() not in data
                assert resp.getheader('Cache-Control') == 'no-store'
                return resp.status, json.loads(data)
            finally: c.close()

        update = {'action':'set','key':sentinel}
        with running_panel(https='0') as port:
            assert req(port, auth=None)[0] == 401
            assert req(port, update, auth=viewer)[0] == 403
            assert req(port, update, tls=False)[0] == 403
            assert req(port, update, source='https://other.invalid')[0] == 403
            assert req(port, update, source=None)[0] == 403
            rows.return_value = []
            assert req(port, update)[0] == 404
            rows.return_value = [{'id':'test-node'}]
            assert req(port, {'action':'set','key':'bad'})[0] == 400
            assert req(port) == (200, {'configured': False})
            assert req(port, update) == (200, {'configured': True})
            assert req(port) == (200, {'configured': True})
            assert req(port, {'action':'clear'}) == (200, {'configured': False})
            assert req(port, update) == (200, {'configured': True})
        with running_panel(https='0') as port:
            assert req(port) == (200, {'configured': False})
        assert all(sentinel.encode() not in p.read_bytes() for p in base.glob('test.sqlite3*'))
    print('Ava Service: role, TLS, origin, topology, status, clear and restart passed')


if __name__ == '__main__':
    run()
