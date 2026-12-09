#!/usr/bin/env python3
"""Exercise the actual central HTTPS MMD inventory route with synthetic upstream fixtures."""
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
from urllib.parse import quote

fixture=runpy.run_path(str(Path(__file__).with_name('check-panel-auth-policy.py')))
panel=fixture['panel']
import ava_mmd as mmd
import ava_service

PROVIDER='https://mmd.example.com:8443'
TOKEN='sample-subscriber-private-token'
SUB='/prefix/sub/'+TOKEN
PW='sample% private pass'
LOGIN='private-login'
PSK='private-psk'


def wrapper(label,sep='|',before=True,*,password=PW):
    details=f'{label} user={LOGIN}'
    if password is not None:
        details+=f' pass={password}'
    if label=='L2TP/IPsec':
        details+=f' psk={PSK}'
    shown=f'MMD sample{sep}{details}{sep}14D' if before else f'{details}{sep}MMD sample'
    return f'trojan://{quote(password or LOGIN,safe="")}@vpn.example.com:8443#{quote(shown,safe="")}'


HTML='<!doctype html><meta charset="utf-8">'+''.join(
    f'<a class="ant-btn sub-config-btn" download="user-conf" href="{SUB}/configs/{key}">Private label {PW}</a>'
    for key in ('wgc-5-0','ovpn-7-udp','ovpn-7-tcp','awg-9-0','ovpn-7-tcp')
)+f"""
<template id="subscription-data" data-sid="{TOKEN}" data-sub-url="{PROVIDER}{SUB}"></template>
<a class="sub-config-btn" href="https://attacker.example.com{SUB}/configs/ovpn-999-tcp">unrelated</a>
<a class="sub-config-btn" href="{SUB}/configs/wgc-5-1?extra=1">unrelated</a>
<a class="sub-config-btn" href="{SUB}/configs/%77gc-99-0">unrelated</a>
<a class="sub-config-btn" href="{SUB}/configs/foo-21-2">unrelated</a>
<a class="sub-config-btn" href="/prefix/sub/unrelated/configs/ovpn-999-tcp">another subscriber</a>
"""
RECORDS=[
    wrapper('OpenConnect','-'),
    wrapper('OpenVPN','_'),
    wrapper('L2TP/IPsec',':'),
    wrapper('SSTP','|',False),
    'ssh://'+base64.urlsafe_b64encode(b'{"password":"native-only-private"}').decode(),
    wrapper('SSH','|'),
    wrapper('IKEv2','|',password=None),
    'wireguard://private-key@vpn.example.com:8443?publickey=public-key#alias',
    'trojan://synthetic-real@vpn.example.com:443?security=tls#OpenVPN%20user%3Da%20pass%3Dsynthetic-real',
    'trojan://synthetic-other@vpn.example.com:443#OpenConnect',
    'trojan://different@vpn.example.com:443#OpenConnect%20user%3Da%20pass%3Dsome-other',
]


def main():
    wire=base64.b64encode(('\n'.join(RECORDS)).encode()).decode()
    upstream_calls=[]
    def fetch(origin,path,accept):
        upstream_calls.append((origin,path,accept))
        assert origin==PROVIDER and path==SUB
        return HTML if accept=='text/html' else wire
    class Redirect:
        def __init__(self,*args,**kwargs): self.calls=0
        def request(self,method,path,**kwargs):
            self.calls+=1
            assert method=='GET' and path==SUB
            assert 'Authorization' not in kwargs['headers'] and 'X-Api-Key' not in kwargs['headers']
        def getresponse(self):
            assert self.calls==1
            return type('Response',(), {'status':302,'getheader':lambda self, key, default=None:
                'https://127.0.0.1/' if key=='Location' else 'text/plain'})()
        def close(self): pass

    with patch.object(mmd,'_PinnedHttps',Redirect):
        try:
            mmd._fetch(PROVIDER,SUB,'text/plain')
        except mmd.MmdError as error:
            assert error.status==502
        else:
            raise AssertionError('redirect was not blocked')
    with patch.object(ava_service.socket,'getaddrinfo',return_value=[
        (2,1,6,'',('8.8.8.8',443)),(2,1,6,'',('127.0.0.1',443))
    ]):
        try:
            ava_service._public_address('mixed.example.com',443)
        except ValueError:
            pass
        else:
            raise AssertionError('private DNS record was not blocked')
    assert mmd._kind(wrapper('OpenConnect'),mmd_artifacts=False)=='trojan'
    with patch.object(mmd,'_fetch',return_value=HTML.replace('id="subscription-data"','id="not-mmd"')):
        try:
            mmd.inspect(PROVIDER,SUB)
        except mmd.MmdError as error:
            assert error.status==502
        else:
            raise AssertionError('missing official MMD template marker was accepted')

    with tempfile.TemporaryDirectory() as directory,contextlib.ExitStack() as stack:
        root=Path(directory)
        for key,value in {'BASE':root,'DB':root/'state.sqlite3','PANEL_TLS_DIR':root,'SESSIONS':{}}.items():
            stack.enter_context(patch.object(panel,key,value))
        stack.enter_context(patch.object(panel,'server_rows',return_value=[{'id':'synthetic'}]))
        stack.enter_context(patch.object(mmd,'_fetch',side_effect=fetch))
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
            '-subj','/CN=panel.test','-keyout',str(root/'privkey.pem'),'-out',str(root/'fullchain.pem')],
            check=True,capture_output=True)
        with panel.db() as c:
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('admin','admin','fixture')")
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('viewer','viewer','fixture-viewer')")
        session=panel._new_session('admin','admin')
        view=panel._new_session('viewer','viewer')
        ctx=ssl.create_default_context(cafile=str(root/'fullchain.pem'))
        ctx.check_hostname=False
        logs=io.StringIO()
        with contextlib.redirect_stderr(logs),fixture['running_panel'](https='0') as port:
            def call(payload=None, *, auth=session, origin='https://panel.test:8765'):
                client=http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=10)
                headers={'Host':'panel.test:8765','Origin':origin,'Connection':'close',
                         'Content-Type':'application/json'}
                if auth:headers['Cookie']='tunnelmgr_session='+auth
                try:
                    client.request('GET' if payload is None else 'POST',mmd.ROUTE,
                        None if payload is None else json.dumps(payload),headers)
                    resp=client.getresponse()
                    assert resp.getheader('Cache-Control')=='no-store'
                    return resp.status,json.loads(resp.read())
                finally:
                    client.close()
            assert call(auth=view)[0]==403
            assert call({'action':'set_origin','origin':PROVIDER},auth=None)[0]==403
            assert call({'action':'set_origin','origin':PROVIDER},origin='https://other.invalid')[0]==403
            assert call({'action':'set_origin','origin':'https://127.0.0.1'})[0]==400
            assert call({'action':'set_origin','origin':PROVIDER+'/dashboard'})[0]==400
            assert call()[1]=={'origin':None,'checked_at':None,'profiles':[]}
            assert call({'action':'set_origin','origin':PROVIDER})[1]['origin']==PROVIDER
            request={'action':'inspect','subscription_url':PROVIDER+SUB}
            assert call({**request,'subscription_url':'https://wrong.example.com'+SUB})[0]==400
            assert call({**request,'subscription_url':PROVIDER+SUB+'/configs/ovpn-7-tcp'})[0]==400
            assert call({**request,'subscription_url':PROVIDER+'/prefix/../sub/'+TOKEN})[0]==400
            assert call({**request,'subscription_url':PROVIDER+SUB+'?auth=raw'})[0]==400
            assert not upstream_calls
            code,preview=call(request)
            assert code==200
            assert call()[1]['profiles']==[]
            rows=preview['profiles']
            types=[x['protocol'] for x in rows]
            assert types==['wireguard','openvpn-udp','openvpn-tcp','amneziawg','openconnect','l2tp',
                          'sstp','ssh','ikev2','trojan','trojan','trojan'],types
            assert {r['protocol'] for r in rows if r['state']=='unsupported'}=={'l2tp','ssh'}
            assert [r['name'] for r in rows[:4]]==['WireGuard','OpenVPN UDP','OpenVPN TCP','AmneziaWG']
            assert all(set(r)=={'name','protocol','source','state'} for r in rows)
            code,imported=call({**request,'action':'import'})
            assert code==200 and call()[1]==imported and imported['profiles']==preview['profiles']
            assert mmd.MmdInventory(root).status()==imported
            assert call({'action':'set_origin','origin':PROVIDER})[1]==imported
            path=root/'ava-mmd-private'/'inventory.json'
            assert path.stat().st_mode & 0o777==0o600
            contents=path.read_text()+json.dumps([preview,imported])+logs.getvalue()
            for secret in (TOKEN,PW,LOGIN,PSK,'private-key','native-only-private'):
                assert secret not in contents
            assert call({'action':'clear'})[1]=={'origin':None,'checked_at':None,'profiles':[]}
    print('Ava MMD: HTTPS administrator-only import, variant identification, Trojan preservation, secret redaction, and upstream policy passed')


if __name__=='__main__':
    main()
