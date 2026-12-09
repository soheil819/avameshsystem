#!/usr/bin/env python3
"""Exercise MMD management session, per-user subscription gateway and lifecycle via HTTPS."""
import base64
import contextlib
import http.client
import io
import json
from pathlib import Path
import runpy
import ssl
import subprocess
import tempfile
from unittest.mock import patch

fixture=runpy.run_path(str(Path(__file__).with_name('check-panel-auth-policy.py')))
panel=fixture['panel']
import ava_mmd_provider as provider

ADMIN='https://admin.example.net:8443'
SUB='https://sub.example.net'
PRIVATE_ADMIN_PATH='/private-provider-route'
SESSION='fixture-only-vpn-ui-signed-session'
SOURCE1='private-upstream-sub-alice'
SOURCE2='private-upstream-sub-bob'
ADMIN_VPN_PASS='synthetic-inbound-password'
DATA={
    'alice':{'id':11,'email':'alice','enable':True,'subId':SOURCE1},
    'bob':{'id':12,'email':'bob','enable':True,'subId':SOURCE2},
}
FILES1=('wgc-5-0','ovpn-7-udp','ovpn-7-tcp','awg-9-0')
FILES2=('wgc-5-1',)
HIDDEN_PASSWORD='synthetic-own-password'
RAW=base64.b64encode(('trojan://synthetic-own-password@vpn.example.net:2083#OpenConnect%20user%3Da%20pass%3Dsynthetic-own-password\n').encode())
OVPN=b'client\nproto tcp-client\nremote vpn.example.net 1194\nremote-cert-tls server\n<ca>\nSYNTHETIC\n</ca>\nauth-user-pass\n'
WG=b'[Interface]\nPrivateKey = synthetic-own-key\nDNS = 1.1.1.1\n[Peer]\nPublicKey = synthetic-public-key\nAllowedIPs = 0.0.0.0/0\nPersistentKeepalive = 25\n'
calls=[]
blocked=set()


def fake_request(origin,path,accept,limit,*,session=None):
    calls.append((origin,path,accept))
    if origin==ADMIN:
        assert session==SESSION and path.startswith(PRIVATE_ADMIN_PATH+'/panel/api/inbounds/')
        suffix=path.rsplit('/',1)[1]
        if 'expired' in blocked:
            raise provider.MmdError(409,'session expired')
        if suffix=='list':
            value=[{'id':91,'settings':{'password':ADMIN_VPN_PASS},'clientStats':list(DATA.values())}]
        else:
            assert '/getClientTraffics/' in path
            value=DATA.get(suffix)
        return json.dumps({'success':True,'obj':value}).encode(),'application/json'
    assert origin==SUB and session is None
    elements=path.split('/')
    assert len(elements) in (4,6) and elements[:3]==['','prefix','sub']
    source=elements[3]
    assert source in (SOURCE1,SOURCE2)
    if len(elements)==6:
        assert elements[4]=='configs'
        assert elements[5] in (FILES1 if source==SOURCE1 else FILES2)
        return (OVPN,'application/x-openvpn-profile') if elements[5].startswith('ovpn-') else (WG,'application/x-wireguard-profile')
    if accept=='text/html':
        files=FILES1 if source==SOURCE1 else FILES2
        html=f'<template id="subscription-data" data-sid="{source}" data-sub-url="{SUB}{path}"></template>'
        html+=''.join(f'<a href="{path}/configs/{key}" class="sub-config-btn">private</a>' for key in files)
        html+=f'<a href="https://attacker.example.net{path}/configs/ovpn-110-tcp" class="sub-config-btn">unsafe</a>'
        html+='<script src="https://attacker.example.net/foreign-script"></script>'
        return html.encode(),'text/html'
    return RAW,'text/plain'


def main():
    with tempfile.TemporaryDirectory() as root,contextlib.ExitStack() as stack:
        root=Path(root)
        for key,value in {'BASE':root,'DB':root/'state.sqlite3','PANEL_TLS_DIR':root,'SESSIONS':{}}.items():
            stack.enter_context(patch.object(panel,key,value))
        stack.enter_context(patch.object(panel,'server_rows',return_value=[{'id':'synthetic'}]))
        stack.enter_context(patch.object(provider,'_request',side_effect=fake_request))
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
            '-subj','/CN=panel.test','-keyout',str(root/'privkey.pem'),'-out',str(root/'fullchain.pem')],
            check=True,capture_output=True)
        with panel.db() as c:
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('admin','admin','fixture')")
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('viewer','viewer','fixture-viewer')")
        admin=panel._new_session('admin','admin')
        viewer=panel._new_session('viewer','viewer')
        ctx=ssl.create_default_context(cafile=str(root/'fullchain.pem'))
        ctx.check_hostname=False
        logs=io.StringIO()
        with contextlib.redirect_stderr(logs),fixture['running_panel'](https='0') as port:
            def call(path,payload=None,*,auth=admin,origin='https://panel.test:8765',accept='text/plain'):
                client=http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=10)
                headers={'Host':'panel.test:8765','Origin':origin,'Connection':'close','Accept':accept,
                         'Content-Type':'application/json'}
                if auth:headers['Cookie']='tunnelmgr_session='+auth
                try:
                    client.request('GET' if payload is None else 'POST',path,
                        None if payload is None else json.dumps(payload),headers)
                    resp=client.getresponse()
                    assert resp.getheader('Cache-Control')=='no-store'
                    raw=resp.read()
                    return resp.status,json.loads(raw) if 'application/json' in resp.getheader('Content-Type','') else raw
                finally:
                    client.close()
            route=provider.ROUTE
            configure={'action':'configure','admin_base':ADMIN+PRIVATE_ADMIN_PATH,
                       'subscription_base':SUB+'/prefix/sub','session':SESSION}
            assert call(route,auth=viewer)[0]==403
            assert call(route,configure,auth=None)[0]==403
            assert call(route,configure,origin='https://unrelated.test')[0]==403
            assert call(route,{**configure,'admin_base':'http://admin.example.net'})[0]==400
            assert call(route,{**configure,'subscription_base':'https://[::1]/sub'})[0]==400
            assert not calls
            assert call(route)[1]['configured'] is False
            assert call(route,configure)==(200,{'ok':True,'count':2})
            status=call(route)[1]
            identities={row['name']:row['id'] for row in status['users']}
            assert set(identities)=={'alice','bob'}
            def action(kind,name):
                return call(route,{'action':kind,'id':identities[name]})
            alink=action('reveal','alice')[1]['path']
            blink=action('reveal','bob')[1]['path']
            assert alink.startswith(provider.PUBLIC) and len(alink.rsplit('/',1)[1])==43 and alink!=blink
            assert call(alink,auth=None)==(200,RAW)
            code,html=call(alink,auth=None,accept='text/html')
            assert code==200
            assert ('data-sub-url="https://panel.test:8765'+alink+'"').encode() in html
            for key in FILES1:
                assert (alink+'/configs/'+key).encode() in html
            for secret in (SOURCE1,SESSION,'foreign-script','attacker.example.net',HIDDEN_PASSWORD):
                assert secret.encode() not in html
            assert call(alink+'/configs/ovpn-7-tcp',auth=None)==(200,OVPN)
            assert call(alink+'/configs/awg-9-0',auth=None)==(200,WG)
            assert call(blink+'/configs/ovpn-7-tcp',auth=None)[0]==404
            assert call(alink+'/configs/ovpn-110-tcp',auth=None)[0]==404
            assert call(alink+'?url=https://elsewhere.test',auth=None)[0]==404
            assert call(route,{'action':'sync'})==(200,{'ok':True,'count':2})
            assert action('reveal','alice')[1]['path']==alink
            source=DATA['alice']['subId']
            DATA['alice']['subId']=SOURCE2
            assert call(alink,auth=None)[0]==404 # revalidate live mapping before serving; no cross-user reuse
            assert call(route,{'action':'sync'})[0]==502 # ambiguous snapshot never replaces valid inventory
            DATA['alice']['subId']=source
            assert call(alink,auth=None)[0]==200
            assert action('revoke','alice')[0]==200
            assert call(alink,auth=None)[0]==404
            assert call(route,{'action':'sync'})[0]==200
            assert action('reveal','alice')[0]==409
            replacement=action('rotate','alice')[1]['path']
            assert replacement!=alink and call(replacement,auth=None)[0]==200
            blocked.add('expired')
            assert call(route,{'action':'sync'})[0]==409
            assert call(replacement,auth=None)[0]==404
            blocked.remove('expired')
            assert call(replacement,auth=None)[0]==200
            assert call(blink,auth=None)[0]==200
            existing=provider.MmdProvider(panel.db,root)
            assert existing.status()['configured'] is True
            response_views=json.dumps([status,existing.status()]).encode()
            files=(root/'state.sqlite3').read_bytes()+(root/'ava-mmd-provider-private'/'credential.enc').read_bytes()
            for secret in (SESSION,SOURCE1,SOURCE2,ADMIN_VPN_PASS,HIDDEN_PASSWORD,alink,blink,replacement):
                assert secret.encode() not in files+response_views+logs.getvalue().encode()
            assert call(route,{'action':'clear'})[0]==200
            assert call(replacement,auth=None)[0]==404
    print('MMD provider: authenticated projection, mixed facade, isolated artifacts, live revalidation, private storage, revocation and log redaction passed')


if __name__=='__main__':
    main()
