#!/usr/bin/env python3
"""Test the real panel HTTP handlers with temporary state and no managed servers."""
import contextlib
import http.client
import json
import os
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tunnelmgr'))
import tunnelctl as panel

PASSWORD = 'test-only-password'


@contextlib.contextmanager
def running_panel(https=None, force_totp=None, remote=True):
    instances = []

    class TestServer(ThreadingHTTPServer):
        def finish_request(self, request, client_address):
            if remote:
                client_address = ('198.51.100.10', client_address[1])
            return super().finish_request(request, client_address)

    def capture(address, handler):
        httpd = TestServer(address, handler)
        instances.append(httpd)
        return type('CapturedServer', (), {'serve_forever': lambda self: None})()

    env = {k: v for k, v in os.environ.items() if k not in
           ('TUNNELMGR_REQUIRE_HTTPS', 'TUNNELMGR_REQUIRE_ADMIN_TOTP')}
    if https is not None:
        env['TUNNELMGR_REQUIRE_HTTPS'] = https
    if force_totp is not None:
        env['TUNNELMGR_REQUIRE_ADMIN_TOTP'] = force_totp
    with patch.dict(os.environ, env, clear=True), \
         patch.object(panel, 'ThreadingHTTPServer', side_effect=capture), \
         patch.object(panel, 'MeshEventCoordinator'), \
         patch.object(threading.Thread, 'start'):
        panel.server('127.0.0.1', 0)
    httpd = instances[0]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield httpd.server_port
    finally:
        httpd.shutdown()
        thread.join()
        httpd.server_close()


def request(port, path, payload=None, *, tls=False, cookie=None, host='panel.test:8765'):
    if tls:
        # Pin the ephemeral fixture certificate; don't disable trust checks on a live host.
        context = ssl.create_default_context(cafile=str(panel.PANEL_TLS_DIR / 'fullchain.pem'))
        context.check_hostname = False  # The loopback socket is standing in for panel.test.
        client = http.client.HTTPSConnection('127.0.0.1', port, context=context, timeout=5)
    else:
        client = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
    headers = {'Host': host, 'Connection': 'close'}
    if cookie:
        headers['Cookie'] = cookie
    body = None
    if payload is not None:
        headers['Content-Type'] = 'application/json'
        body = json.dumps(payload)
    try:
        client.request('POST' if payload is not None else 'GET', path, body, headers)
        response = client.getresponse()
        raw = response.read()
        data = json.loads(raw) if 'application/json' in response.getheader('Content-Type', '') else raw
        return response.status, dict(response.getheaders()), data
    finally:
        client.close()


def main():
    auth = '/api/v1/auth/'
    credentials = {'username': 'admin', 'password': PASSWORD}

    with tempfile.TemporaryDirectory() as directory, contextlib.ExitStack() as stack:
        base = Path(directory)
        stack.enter_context(patch.object(panel, 'BASE', base))
        stack.enter_context(patch.object(panel, 'DB', base / 'test.sqlite3'))
        stack.enter_context(patch.object(panel, 'PANEL_TLS_DIR', base))
        stack.enter_context(patch.object(panel, 'SESSIONS', {}))
        stack.enter_context(patch.object(panel, 'PENDING_LOGINS', {}))
        # Test enrollment state and real TOTP validation without OS crypto/QR packages.
        stack.enter_context(patch.object(panel, '_mfa_seal', side_effect=lambda s: 'fixture:' + s))
        stack.enter_context(patch.object(panel, '_mfa_open', side_effect=lambda s: s.partition(':')[2]))
        stack.enter_context(patch.object(panel, '_qr_svg', return_value='fixture'))
        step = int(time.time()) // 30
        match_totp = panel._totp_match
        stack.enter_context(patch.object(panel, '_totp_match', side_effect=
                                          lambda *args: match_totp(*args, now=step*30)))
        stack.enter_context(patch.object(panel, 'privileged', return_value={'state':'ready'}))
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
                        '-days', '1', '-subj', '/CN=panel.test', '-keyout',
                        str(base / 'privkey.pem'), '-out', str(base / 'fullchain.pem')],
                       check=True, capture_output=True)
        with panel.db() as db:
            db.execute('INSERT INTO accounts(name,role,digest) VALUES(?,?,?)',
                       ('admin', 'admin', panel.password_digest(PASSWORD)))

        with running_panel() as port:
            status, headers, _ = request(port, '/health?check=1')
            assert status == 308 and headers['Location'] == 'https://panel.test:8765/health?check=1'
            assert request(port, '/health', host='bad host')[0] == 400
            status, headers, _ = request(port, '/health', tls=True)
            assert status == 200 and headers['Strict-Transport-Security'] == 'max-age=15552000'
            status_file = base / 'panel-tls-status.json'
            status_file.write_text('{"state":"working"}')
            assert request(port, '/health')[0] == 308
            status_file.write_text('{"state":"ready","domain":"valid.example","port":8877}')
            assert request(port, '/health')[1]['Location'] == 'https://valid.example:8877/health'

        with running_panel(remote=False) as port:
            assert request(port, '/health')[0] == 200

        with running_panel(https='0') as port:
            status, headers, data = request(port, auth+'login', credentials)
            assert status == 200 and data['role'] == 'admin' and not data['mfa_setup_required']
            http_cookie = headers['Set-Cookie'].split(';')[0]
            assert 'HttpOnly' in headers['Set-Cookie'] and '; Secure' not in headers['Set-Cookie']
            assert request(port, auth+'mfa', cookie=http_cookie)[2]['required'] is False
            assert request(port, '/api/v1/settings/panel-tls', cookie=http_cookie)[2]['require_https'] is False
            assert request(port, auth+'mfa', {'action':'begin','current_password':PASSWORD}, cookie=http_cookie)[0] == 400
            status, headers, _ = request(port, '/health', tls=True)
            assert status == 200 and headers['Strict-Transport-Security'] == 'max-age=0'
            status, headers, _ = request(port, auth+'login', credentials, tls=True)
            assert status == 200 and '; Secure' in headers['Set-Cookie']
            tls_cookie = headers['Set-Cookie'].split(';')[0]
            assert request(port, auth+'mfa', {'action':'begin','current_password':'wrong'}, tls=True, cookie=tls_cookie)[0] == 400
            status, _, data = request(port, auth+'mfa', {'action':'begin','current_password':PASSWORD}, tls=True, cookie=tls_cookie)
            assert status == 200, data
            secret = data['secret']
            # Confirm with the preceding accepted step, leaving a fresh code for login.
            status, _, data = request(port, auth+'mfa', {'action':'confirm','code':panel._totp(secret, step-1)}, tls=True, cookie=tls_cookie)
            assert status == 200 and data['enabled'], data
            assert request(port, auth+'login', credentials)[0] == 400
            status, headers, data = request(port, auth+'login', credentials, tls=True)
            assert status == 200 and data['mfa_required'] and 'Set-Cookie' not in headers
            challenge = data['challenge']
            assert request(port, auth+'mfa/verify', {'challenge':challenge,'code':'invalid'}, tls=True)[0] == 401
            status, _, _ = request(port, auth+'mfa/verify', {'challenge':challenge,'code':panel._totp(secret, step)}, tls=True)
            assert status == 200
            fresh_code = panel._totp(secret, step+1)
            status, _, _ = request(port, auth+'mfa', {'action':'disable','current_password':'wrong','code':fresh_code}, tls=True, cookie=tls_cookie)
            assert status == 400
            status, _, data = request(port, auth+'mfa', {'action':'disable','current_password':PASSWORD,'code':fresh_code}, tls=True, cookie=tls_cookie)
            assert status == 200 and not data['enabled'], data
            assert request(port, auth+'session', cookie=http_cookie)[2]['ok'] is False

        with running_panel(https='0', force_totp='1') as port:
            status, headers, data = request(port, auth+'login', credentials)
            assert status == 200 and data['role'] == 'mfa_setup' and data['mfa_setup_required']
            cookie = headers['Set-Cookie'].split(';')[0]
            assert request(port, auth+'mfa', cookie=cookie)[2]['required'] is True
            assert request(port, '/api/v1/settings/theme', cookie=cookie)[0] == 403
            assert request(port, '/api/v1/settings/panel-tls', cookie=cookie)[0] == 200

    print('Panel HTTPS and TOTP policy checks: PASS')


if __name__ == '__main__':
    main()
