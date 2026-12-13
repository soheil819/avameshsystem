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
def running_panel(https=None, force_totp=None, remote=True, ava_sync=False):
    instances = []
    original_start=threading.Thread.start
    def start_fixture_thread(thread):
        if ava_sync and thread.name == 'ava-pasarguard-sync':
            return original_start(thread)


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
         patch.object(threading.Thread, 'start',start_fixture_thread):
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

        with running_panel(https='0') as port:
            remembered={**credentials,'remember_device':True}
            assert 'device_key' not in request(port,auth+'login',remembered)[2]
            status,headers,info=request(port,auth+'login',remembered,tls=True)
            assert status==200 and len(info['device_key'])==43
            assert 'Max-Age' not in headers['Set-Cookie'] and '; Secure' in headers['Set-Cookie']
            key=info['device_key']; payload={'device_key':key}
            with panel.db() as db:
                stored=db.execute('SELECT token_hash FROM mobile_admin_devices').fetchone()[0]
                assert stored!=key and len(stored)==64
            panel.SESSIONS.clear()  # A panel process restart loses web sessions but not device grants.
            assert request(port,auth+'device/resume',payload)[0]==403
            status,headers,resumed=request(port,auth+'device/resume',payload,tls=True)
            assert status==200 and resumed=={'ok':True,'username':'admin','role':'admin'}
            cookie=headers['Set-Cookie'].split(';')[0]
            assert request(port,'/api/v1/mobile/outages',tls=True)[0]==401
            assert request(port,'/api/v1/mobile/outages',cookie=cookie)[0]==403
            assert request(port,'/api/v1/mobile/outages?after=abc',cookie=cookie,tls=True)[0]==400
            assert request(port,'/api/v1/mobile/outages',cookie=cookie,tls=True)[0]==200
            assert request(port,auth+'logout',{},cookie=cookie,tls=True)[0]==200
            assert request(port,auth+'device/resume',payload,tls=True)[0]==401
            key=request(port,auth+'login',remembered,tls=True)[2]['device_key']
            payload={'device_key':key}
            assert request(port,auth+'device/revoke',payload,tls=True)[0]==200
            assert request(port,auth+'device/resume',payload,tls=True)[0]==401
            key=request(port,auth+'login',remembered,tls=True)[2]['device_key']
            with panel.db() as db:
                db.execute('UPDATE accounts SET digest=? WHERE name=?',(panel.password_digest(PASSWORD),'admin'))
            assert request(port,auth+'device/resume',{'device_key':key},tls=True)[0]==401
            key=request(port,auth+'login',remembered,tls=True)[2]['device_key']
            with panel.db() as db:
                db.execute("UPDATE accounts SET role='viewer' WHERE name='admin'")
                db.execute("UPDATE accounts SET role='admin' WHERE name='admin'")
            assert request(port,auth+'device/resume',{'device_key':key},tls=True)[0]==401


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

        managed = [
            {'id':'edge-1','host':'192.0.2.1','user':'root','identity':'fixture-private-key','location':'iran'},
            {'id':'edge-2','host':'192.0.2.2','user':'root','identity':'fixture-private-key','location':'abroad'},
        ]
        monitored = [
            {'id':'local','reachable':True,'services':['active','active']},
            {'id':'edge-1','reachable':True,'services':['active','active'],'app_version':'gamma.19',
             'tunnels':[{'id':'public-count-only','metadata':{'private_key':'fixture-private-key'}}]},
            {'id':'edge-2','reachable':False,'error':'fixture-private-error'},
        ]
        with patch.object(panel, 'server_rows', return_value=managed), patch.object(panel, 'MONITOR_SERVERS', monitored):
            snapshot = panel.shared_mesh_view_snapshot()
            assert len(snapshot['nodes']) == 3
            assert [(n['id'],n['panel_active'],n['tunnel_count']) for n in snapshot['nodes']] == [
                ('local',True,0),('edge-1',True,1),('edge-2',None,None)]
            assert 'fixture-private' not in json.dumps(snapshot)
            with running_panel(https='0') as port:
                status, headers, _ = request(port, auth+'login', credentials)
                assert status == 200
                cookie = headers['Set-Cookie'].split(';')[0]
                assert request(port,'/api/v1/mesh/shared-view',cookie=cookie)[2] == {'available':False,'reason':'central'}
                assert len(request(port,'/api/v1/servers',cookie=cookie)[2]['items']) == 2
                for route in ('/api/v1/tunnels/snapshot','/api/v1/servers/status'):
                    status,_,monitor_snapshot=request(port,route,cookie=cookie)
                    assert status == 200 and monitor_snapshot['monitor_epoch'] == panel.MONITOR_EPOCH
                    assert type(monitor_snapshot['revision']) is int and monitor_snapshot['revision'] >= 0
                cached={'nodes':[{'id':'local'}],'links':[]}
                with patch.object(panel,'SHARED_MESH_STATUS',cached), \
                     patch.object(panel,'SHARED_MESH_STATUS_UPDATED_AT',int(time.time())):
                    status,_,envelope=request(port,'/api/v1/mesh/routed-status',cookie=cookie)
                    assert status==200 and envelope['status']==cached and envelope['stale'] is False
                with patch.object(panel,'SHARED_MESH_STATUS',cached), \
                     patch.object(panel,'SHARED_MESH_STATUS_UPDATED_AT',0), \
                     patch.object(panel,'request_mesh_status_refresh',return_value={'state':'queued','id':'fixture'}):
                    status,_,envelope=request(port,'/api/v1/mesh/routed-status',cookie=cookie)
                    assert status==200 and envelope['status']==cached and envelope['stale'] is True
                    assert envelope['refreshing'] is True and envelope['refresh']['id']=='fixture'
                assert request(port,'/api/v1/servers/self-route',cookie=cookie)[2] == {'managed':False,'available':False}

        (base / 'shared-mesh-view.json').write_text(json.dumps({**snapshot,'recipient_id':'edge-1'}))
        with patch.object(panel, 'server_rows', return_value=[]), running_panel(https='0') as port:
            assert request(port,'/api/v1/mesh/shared-view')[0] == 401
            status, headers, _ = request(port, auth+'login', credentials)
            assert status == 200
            cookie = headers['Set-Cookie'].split(';')[0]
            status, _, shown = request(port,'/api/v1/mesh/shared-view',cookie=cookie)
            assert status == 200 and shown['available'] is True
            assert shown['snapshot']['recipient_id'] == 'edge-1'
            assert [n['id'] for n in shown['snapshot']['nodes']] == ['local','edge-1','edge-2']
            assert request(port,'/api/v1/servers',cookie=cookie)[2]['items'] == []
            assert request(port,'/api/v1/servers/edge-2/install',{},cookie=cookie)[0] == 404
            url='/api/v1/servers/self-route'
            assert request(port,url)[0] == 401
            assert request(port,url,cookie=cookie)[2]['available'] is False
            assert request(port,url,cookie=cookie)[2]['managed'] is True
            offer=panel.mesh_self_route.make_offer(managed[0],managed,['fixture-line'])
            panel.mesh_self_route.exchange(base,offer,None)
            offer_view=request(port,url,cookie=cookie)[2]
            assert offer_view['offer']['options']==['direct','jump:edge-2','outbound:fixture-line']
            assert request(port,url,{'route':'direct','node':'edge-2'},cookie=cookie)[0] == 400
            status,_,queued=request(port,url,{'route':'jump:edge-2'},cookie=cookie)
            assert status==202 and queued['pending']['node']=='edge-1'
            assert request(port,url,{'route':'direct'},cookie=cookie)[0] == 400
            result={'id':queued['pending']['id'],'ok':True,'message':'fixture success'}
            panel.mesh_self_route.exchange(base,{**offer,'current':'jump:edge-2'},result)
            assert request(port,url,cookie=cookie)[2]['result']==result
            with panel.db() as db:
                db.execute('INSERT INTO accounts(name,role,digest) VALUES(?,?,?)',
                           ('viewer','viewer',panel.password_digest('fixture-viewer-password')))
            status,viewer_headers,_=request(port,auth+'login',{'username':'viewer','password':'fixture-viewer-password'})
            assert status==200
            viewer_cookie=viewer_headers['Set-Cookie'].split(';')[0]
            assert request(port,'/api/v1/mobile/outages',cookie=viewer_cookie,tls=True)[0]==403
            assert request(port,'/api/v1/mesh/shared-view',cookie=viewer_cookie)[0]==200
            assert request(port,url,cookie=viewer_cookie)[0]==403
            assert request(port,url,{'route':'direct'},cookie=viewer_cookie)[0]==403


    print('Panel HTTPS and TOTP policy checks: PASS')


if __name__ == '__main__':
    main()
