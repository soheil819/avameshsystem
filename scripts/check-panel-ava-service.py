#!/usr/bin/env python3
"""Exercise the actual credential endpoint with synthetic data and temporary state."""
import contextlib
import http.client
import io
import json
from pathlib import Path
import runpy
import ssl
import stat
import subprocess
import tempfile
from threading import Event, Thread
from unittest.mock import patch

fixture = runpy.run_path(str(Path(__file__).with_name('check-panel-auth-policy.py')))
panel = fixture['panel']
import ava_service
running_panel = fixture['running_panel']
path = '/api/v1/settings/ava-service/pasarguard'
sentinel = 'synthetic-only-ava-service-api-key'
origin = 'https://panel.test:8765'
upstream_url = 'https://pasarguard.example.com'


def run():
    with tempfile.TemporaryDirectory() as root, contextlib.ExitStack() as stack:
        base = Path(root)
        for k, v in {'BASE': base, 'DB': base/'test.sqlite3', 'PANEL_TLS_DIR': base, 'SESSIONS': {}}.items():
            stack.enter_context(patch.object(panel, k, v))
        probe = stack.enter_context(patch.object(ava_service, '_probe', return_value='connected'))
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

        update = {'action':'set','key':sentinel,'panel_url':upstream_url + '/dashboard/'}
        with running_panel(https='0') as port:
            assert req(port, auth=None)[0] == 401
            assert req(port, update, auth=viewer)[0] == 403
            assert req(port, update, tls=False)[0] == 403
            assert req(port, update, source='https://other.invalid')[0] == 403
            assert req(port, update, source=None)[0] == 403
            rows.return_value = []
            assert req(port, update)[0] == 404
            rows.return_value = [{'id':'test-node'}]
            for bad in ('http://example.com','https://user@example.com','https://panel.example.com?key=x'):
                assert req(port, {**update,'panel_url':bad})[0] == 400
            assert not req(port)[1]['configured']
            probe.assert_not_called()
            code, result = req(port, update)
            assert code == 200 and result['configured'] and result['panel_url'] == upstream_url
            assert result['connection'] == 'connected' and result['checked_at']
            probe.assert_called_once_with(upstream_url,sentinel)
            assert req(port)[1] == result
            probe.return_value = 'denied'
            assert req(port, {'action':'check'})[1]['connection'] == 'denied'
            assert req(port, {'action':'clear'})[1]['connection'] == 'not_configured'
            assert req(port, {'action':'check'})[0] == 400
            probe.return_value = 'connected'
            assert req(port, update)[1]['configured']
            probe.return_value = 'denied'
            rejected = req(port, {**update, 'key': 'irrelevant-second-key-not-valid'})[1]
            assert rejected['save_error'] == 'denied' and rejected['configured']
        private = base/'pasarguard-private'
        blob, wrapping = private/'credential.enc', private/'wrapping.key'
        assert stat.S_IMODE(private.stat().st_mode) == 0o700
        assert all(stat.S_IMODE(p.stat().st_mode) == 0o600 for p in (blob, wrapping))
        assert sentinel.encode() not in blob.read_bytes()
        assert upstream_url.encode() not in blob.read_bytes()
        with running_panel(https='0') as port:
            restored = req(port)[1]
            assert restored == {'configured':True, 'panel_url':upstream_url, 'connection':'unchecked', 'checked_at':None}
            probe.return_value = 'connected'
            assert req(port, {'action':'check'})[1]['connection'] == 'connected'
            probe.assert_called_with(upstream_url, sentinel)
            with patch.object(ava_service.CredentialStore, 'save', side_effect=OSError):
                assert req(port, update)[0] == 503
            assert req(port)[1]['configured']
        original = blob.read_bytes()
        wrapping.unlink()
        with running_panel(https='0') as port:
            assert req(port)[1]['connection'] == 'storage_error'
            assert req(port, update)[0] == 503
            assert blob.read_bytes() == original and not wrapping.exists()
            assert req(port, {'action':'clear'})[1]['connection'] == 'not_configured'
            assert not blob.exists()
            assert req(port, update)[1]['configured']
            blob.chmod(0o644)
        with running_panel(https='0') as port:
            assert req(port)[1]['connection'] == 'storage_error'
            assert req(port, {'action':'clear'})[0] == 200
        with running_panel(https='0') as port:
            assert req(port)[1]['connection'] == 'not_configured'
        assert all(sentinel.encode() not in p.read_bytes() for p in base.glob('test.sqlite3*'))
    print('Ava Service: role, TLS, origin, topology, status, encryption, atomic save errors, safe restart and clear passed')


def check_transport():
    class FakeResponse(io.BytesIO):
        status = 200
        def getheader(self, _key, _default): return "application/json"

    with patch.object(ava_service, '_PinnedHttps') as connection:
        conn = connection.return_value
        conn.getresponse.return_value = FakeResponse(b'{"username":"fixture"}')
        assert ava_service._probe(upstream_url, sentinel) == 'connected'
        conn.request.assert_called_once_with('GET', '/api/admin',
            headers={'X-Api-Key': sentinel, 'Accept':'application/json'})
        conn.reset_mock()
        conn.getresponse.return_value.status = 302
        assert ava_service._probe(upstream_url, sentinel) == 'unavailable'
        assert conn.request.call_count == 1
        conn.getresponse.return_value.status = 401
        assert ava_service._probe(upstream_url, sentinel) == 'denied'
        conn.getresponse.side_effect = ssl.SSLCertVerificationError('fixture')
        assert ava_service._probe(upstream_url, sentinel) == 'tls_error'

    import socket
    for addr in ('127.0.0.1','169.254.169.254','10.0.0.1','224.0.0.1','::ffff:8.8.8.8'):
        with patch.object(socket,'getaddrinfo',return_value=[(socket.AF_INET,0,0,'',(addr,443))]):
            try:
                ava_service._public_address('pasarguard.example.com',443)
            except ValueError:
                continue
            raise AssertionError('unsafe destination accepted')


def check_pending_set_cannot_restore_deleted_key():
    began, release = Event(), Event()

    def probe(_origin, _key):
        began.set()
        assert release.wait(5)
        return 'connected'

    with tempfile.TemporaryDirectory() as root, patch.object(ava_service, '_probe', side_effect=probe):
        credential = ava_service.PasarGuardCredential(root)
        outcomes = []
        task = Thread(target=lambda: outcomes.append(credential.update(
            {'action':'set','key':sentinel,'panel_url':upstream_url})), daemon=True)
        task.start()
        try:
            assert began.wait(5)
            assert not credential.update({'action':'clear'})['configured']
        finally:
            release.set()
            task.join(5)
        assert not task.is_alive() and len(outcomes) == 1 and not outcomes[0]['configured']
        assert not ava_service.PasarGuardCredential(root).status()['configured']


if __name__ == '__main__':
    check_transport()
    check_pending_set_cannot_restore_deleted_key()
    run()
