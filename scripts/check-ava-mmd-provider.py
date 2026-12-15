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
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs

fixture=runpy.run_path(str(Path(__file__).with_name('check-panel-auth-policy.py')))
panel=fixture['panel']
import ava_mmd_provider as provider
import ava_mmd_representative as representative

ADMIN='https://admin.example.net:8443'
SUB='https://sub.example.net'
PRIVATE_ADMIN_PATH='/private-provider-route'
SESSION='fixture-only-vpn-ui-signed-session'
PANEL_PASS='fixture-only-pass%&+ ی'
PANEL_OTP='028163'
REP_COOKIE='fixture-only-vpn-ui-representative'
REP_PASS='fixture-only-representative-pass'
rep_roster={'id':321,'username':'fixture-rep','enable':True}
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
owners={'alice':0,'bob':321}


def fake_request(origin,path,accept,limit,*,session=None,form=None):
    calls.append((origin,path,accept))
    if origin==ADMIN and path==PRIVATE_ADMIN_PATH+'/login':
        if form['username']=='fixture-rep':
            assert session is None and form['password']==REP_PASS
            if 'twoFactorCode' not in form:
                return b'{"success":false,"obj":{"twoFactorRequired":true}}','application/json',[]
            assert form['twoFactorCode']==PANEL_OTP
            return b'{"success":true}','application/json',['vpn-ui='+REP_COOKIE+'; HttpOnly; Secure']
        assert session is None and form['username']=='fixture-admin' and form['password']==PANEL_PASS
        if 'twoFactorCode' not in form and 'requires_otp' in blocked:
            return b'{"success":false,"obj":{"twoFactorRequired":true}}','application/json',[]
        if 'twoFactorCode' in form:
            assert form['twoFactorCode']==PANEL_OTP
        blocked.discard('expired')
        cookie='vpn-ui='+SESSION+'; Path=/private-provider-route/; HttpOnly; Secure'
        return b'{"success":true}', 'application/json', [cookie]
    if origin==ADMIN and path==PRIVATE_ADMIN_PATH+'/panel/resellers/list':
        assert session==SESSION and form is None
        return json.dumps({'success':True,'obj':[rep_roster]}).encode(),'application/json'
    if origin==ADMIN and path==PRIVATE_ADMIN_PATH+'/panel/api/inbounds/resellerBalance':
        assert session in (SESSION,REP_COOKIE) and form is None
        return json.dumps({'success':True,'obj':{'isReseller':session==REP_COOKIE and 'rep_expired' not in blocked}}).encode(),'application/json'
    if origin==ADMIN and path.startswith(PRIVATE_ADMIN_PATH+'/panel/api/clients/list?'):
        assert session in (SESSION,REP_COOKIE) and form is None
        name=parse_qs(path.split('?',1)[1])['search'][0]
        if 'owners_unavailable' in blocked:
            raise provider.MmdError(502,'fixture owner API unavailable')
        user=DATA[name]
        rows=[{'email':name,'id':user['id']+1000,'subId':user['subId']}]
        if name in owners:
            rows[0]['ownedByReseller']=owners[name]
        if 'owner_mismatch' in blocked:
            rows[0]['subId']=SOURCE2 if name=='alice' else SOURCE1
        if 'owner_duplicate' in blocked:
            rows.append({**rows[0],'email':name.upper()})
        return json.dumps({'success':True,'obj':{'page':1,'total':len(rows),'rows':rows}}).encode(),'application/json'
    if origin==ADMIN:
        assert session in (SESSION,REP_COOKIE) and path.startswith(PRIVATE_ADMIN_PATH+'/panel/api/inbounds/')
        suffix=path.rsplit('/',1)[1]
        if 'expired' in blocked:
            raise provider.MmdError(409,'session expired')
        if suffix=='list':
            if 'unavailable' in blocked:
                raise provider.MmdError(502,'fixture offline')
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


def check_login_transport():
    ok=MagicMock(status=200)
    ok.getheader.return_value='application/json'
    ok.getheaders.return_value=[('Set-Cookie','vpn-ui='+SESSION+'; HttpOnly; Secure')]
    ok.read.return_value=b'{"success":true}'
    redirected=MagicMock(status=307)
    redirected.getheader.side_effect=lambda name, default: 'https://unrelated.test/login' if name=='Location' else default
    conn=MagicMock()
    with patch.object(provider,'_PinnedHttps',return_value=conn) as secure:
        conn.getresponse.side_effect=[ok]
        assert provider._login(ADMIN,PRIVATE_ADMIN_PATH,'fixture-admin',PANEL_PASS,PANEL_OTP)==SESSION
        (login,)=conn.request.call_args_list
        assert login.args==('POST',PRIVATE_ADMIN_PATH+'/login')
        assert parse_qs(login.kwargs['body'].decode())=={'username':['fixture-admin'],'password':[PANEL_PASS],'twoFactorCode':[PANEL_OTP]}
        assert 'Cookie' not in login.kwargs['headers']
        for call in secure.call_args_list:
            ctx=call.kwargs['context']
            assert ctx.check_hostname and ctx.verify_mode==ssl.CERT_REQUIRED
        conn.reset_mock()
        conn.getresponse.side_effect=[redirected]
        try:
            provider._login(ADMIN,PRIVATE_ADMIN_PATH,'fixture-admin',PANEL_PASS)
        except provider.MmdError as error:
            assert error.status==502 and PANEL_PASS not in str(error)
        else:
            raise AssertionError('redirect was treated as successful MMD login')
        assert conn.request.call_count==1


def main():
    check_login_transport()
    with tempfile.TemporaryDirectory() as root,contextlib.ExitStack() as stack:
        root=Path(root)
        for key,value in {'BASE':root,'DB':root/'state.sqlite3','PANEL_TLS_DIR':root,'SESSIONS':{}}.items():
            stack.enter_context(patch.object(panel,key,value))
        stack.enter_context(patch.object(panel,'server_rows',return_value=[{'id':'synthetic'}]))
        stack.enter_context(patch.object(provider,'_request',side_effect=fake_request))
        stack.enter_context(patch.object(representative,'_request',side_effect=fake_request))
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
            '-subj','/CN=panel.test','-keyout',str(root/'privkey.pem'),'-out',str(root/'fullchain.pem')],
            check=True,capture_output=True)
        with panel.db() as c:
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('admin','admin','fixture')")
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('viewer','viewer','fixture-viewer')")
        # Rehearse upgrading the pre-billing schema without losing existing accounts.
        with panel.db() as c:
            c.execute('DROP TABLE ava_mmd_invoices')
            c.execute('DROP TABLE ava_mmd_billing_settings')
            c.execute('PRAGMA user_version=13')
        with panel.db() as c:
            assert c.execute('PRAGMA user_version').fetchone()[0]==panel.DB_SCHEMA_VERSION
            assert c.execute('SELECT count(*) FROM accounts').fetchone()[0]==2
            assert c.execute('SELECT count(*) FROM ava_mmd_invoices').fetchone()[0]==0
        admin=panel._new_session('admin','admin')
        viewer=panel._new_session('viewer','viewer')
        ctx=ssl.create_default_context(cafile=str(root/'fullchain.pem'))
        ctx.check_hostname=False
        logs=io.StringIO()
        with contextlib.redirect_stderr(logs),fixture['running_panel'](https='0') as port:
            def call(path,payload=None,*,auth=admin,origin='https://panel.test:8765',accept='text/plain',bearer=None,rep_token=None,cookies=None):
                client=http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=10)
                headers={'Host':'panel.test:8765','Origin':origin,'Connection':'close','Accept':accept,
                         'Content-Type':'application/json'}
                if bearer:headers['Authorization']='Bearer '+bearer
                if auth:headers['Cookie']='tunnelmgr_session='+auth
                if rep_token:headers['Cookie']=(headers.get('Cookie','')+'; ' if 'Cookie' in headers else '')+representative.COOKIE+'='+rep_token
                try:
                    client.request('GET' if payload is None else 'POST',path,
                        None if payload is None else json.dumps(payload),headers)
                    resp=client.getresponse()
                    if cookies is not None:cookies.extend(value for key,value in resp.getheaders() if key.lower()=='set-cookie')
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
            login={key:value for key,value in configure.items() if key!='session'}
            login.update(action='login',username='fixture-admin',password=PANEL_PASS,code=PANEL_OTP)
            assert call(route,login,auth=viewer)[0]==403
            assert call(route,login,origin='https://unrelated.test')[0]==403
            assert call(route,{**login,'code':'x'})[0]==400
            assert not calls
            blocked.add('requires_otp')
            bad_status,bad_reply=call(route,{**login,'code':''})
            assert bad_status==409 and 'دومرحله‌ای' in bad_reply['error']
            assert [url for _,url,_ in calls]==[PRIVATE_ADMIN_PATH+'/login']
            assert call(route)[1]['configured'] is False
            assert call(route,login)==(200,{'ok':True,'count':2})
            config=provider.MmdProvider(panel.db,root)._config()
            assert config['session']==SESSION and config['login']=={
                'username':'fixture-admin','password':PANEL_PASS,'used_2fa':True}
            assert PANEL_OTP not in json.dumps(config,ensure_ascii=False)
            blocked.add('expired')
            calls.clear()
            assert call(route,{'action':'sync'})[0]==409
            assert not any(url==PRIVATE_ADMIN_PATH+'/login' for _,url,_ in calls)
            blocked.difference_update(('expired','requires_otp'))
            assert call(route,{**login,'code':''})==(200,{'ok':True,'count':2})
            restarted=provider.MmdProvider(panel.db,root)._config()
            assert restarted['login']=={'username':'fixture-admin','password':PANEL_PASS,'used_2fa':False}
            blocked.add('expired')
            calls.clear()
            assert call(route,{'action':'sync'})==(200,{'ok':True,'count':2})
            assert sum(url==PRIVATE_ADMIN_PATH+'/login' for _,url,_ in calls)==1
            assert call(route,configure)==(200,{'ok':True,'count':2})
            assert 'login' not in provider.MmdProvider(panel.db,root)._config()
            # Search the entire current snapshot, not just the first 75 rows.
            scope=provider.MmdProvider(panel.db,root)._config()['scope']
            with panel.db() as c:
                c.executemany("""INSERT INTO ava_mmd_accounts
                  (scope,upstream_id,name,enabled,seen,source_hash,source_cipher)
                  VALUES(?,?,?,?,?,'synthetic-hash',x'00')""",
                  [(scope,1000+i,f'fixture-row-{i:03d}',1,1) for i in range(80)]+[
                   (scope,2000,'zz-MiXeD_۱۲3',0,1),
                   (scope,2001,'zz-MiXeDx123',1,1),
                   (scope,2002,'zz-MiXeD_123-missing',1,0),
                   ('other-scope',2003,'zz-MiXeD_123-hidden',1,1)])
            search_route=route+'/users/search'
            q={'offset':0,'search':'mixed_١٢۳'}
            before=len(calls)
            unfiltered=call(route)[1]
            assert len(unfiltered['users'])==75 and all(not u['name'].startswith('zz-') for u in unfiltered['users'])
            for access in ({'auth':None},{'auth':viewer},{'origin':'https://other.test'}):
                assert call(search_route,q,**access)[0]==403
            for bad in ({'offset':True},{'offset':-1},{'search':['mixed']},{'search':'a'*256}):
                assert call(search_route,{**q,**bad})[0]==400
            code,result=call(search_route,q)
            assert code==200 and result['total']==1 and result['next_offset'] is None
            found,=result['users']
            assert found['name']=='zz-MiXeD_۱۲3' and not found['enabled']
            assert set(found)=={'id','name','enabled','revoked','used_bytes','quota_bytes','expiry_ms'}
            assert call(search_route,{**q,'search':'%'})[1]['total']==0
            assert call(search_route,{**q,'search':'غیرفعال'})[1]['users']==[found]
            first=call(search_route,{**q,'search':'fixture-row-'})[1]
            second=call(search_route,{'offset':first['next_offset'],'search':'fixture-row-'})[1]
            assert first['total']==second['total']==80 and len(first['users'])==75 and len(second['users'])==5
            assert first['users'][-1]['name']=='fixture-row-074' and second['users'][0]['name']=='fixture-row-075'
            assert second['next_offset'] is None and len(calls)==before
            assert q['search'] not in logs.getvalue()
            with panel.db() as c:
                c.execute('DELETE FROM ava_mmd_accounts WHERE upstream_id>=1000')
            root_rep=representative.ROOT
            login_rep={'username':'fixture-rep','password':REP_PASS,'code':PANEL_OTP}
            assert call(root_rep+'/session',auth=None)[0]==401
            assert call(root_rep+'/login',login_rep,auth=None,origin='https://elsewhere.test')[0]==403
            assert call(root_rep+'/login',{**login_rep,'code':''},auth=None)[0]==409
            assert call(root_rep+'/login',{'username':'fixture-admin','password':PANEL_PASS},auth=None)[0]==401
            got=[]
            assert call(root_rep+'/login',login_rep,auth=None,cookies=got)==(200,{'ok':True,'role':'mmd_representative','username':'fixture-rep'})
            assert len(got)==1 and 'Secure' in got[0] and 'HttpOnly' in got[0] and 'SameSite=Strict' in got[0]
            assert REP_COOKIE not in got[0]
            rt=got[0].split(';',1)[0].split('=',1)[1]
            assert call(root_rep+'/session',auth=None,rep_token=rt)==(200,{'role':'mmd_representative','username':'fixture-rep'})
            assert call(route,{'action':'clear'},auth=None,rep_token=rt)[0]==403
            assert call(root_rep+'/logout',{},auth=None,rep_token=rt)[0]==200
            assert call(root_rep+'/session',auth=None,rep_token=rt)[0]==401
            got.clear()
            assert call(root_rep+'/login',login_rep,auth=None,cookies=got)[0]==200
            rt=got[0].split(';',1)[0].split('=',1)[1]
            rep_roster['enable']=False
            assert call(root_rep+'/session',auth=None,rep_token=rt)[0]==401
            rep_roster['enable']=True
            assert call(root_rep+'/session',auth=None,rep_token=rt)[0]==401

            status=call(route)[1]
            identities={row['name']:row['id'] for row in status['users']}
            assert set(identities)=={'alice','bob'}
            def action(kind,name):
                return call(route,{'action':kind,'id':identities[name]})
            alink=action('reveal','alice')[1]['path']
            blink=action('reveal','bob')[1]['path']
            assert alink.startswith(provider.PUBLIC) and len(alink.rsplit('/',1)[1])==43 and alink!=blink
            customer='/api/v1/ava-service/mmd/customer'
            astat=alink.rsplit('/',1)[1]
            bstat=blink.rsplit('/',1)[1]
            assert call(customer,auth=None)[0]==404
            assert call(customer,auth=None,bearer='a'*43)[0]==404
            gate=provider.MmdProvider(panel.db,root)
            direct=gate.billing_subject(astat)
            rep=gate.billing_subject(bstat)
            assert direct.direct and direct.upstream_owner_id==0 and direct.upstream_account_id==1011
            assert not rep.direct and rep.upstream_owner_id==321 and rep.upstream_account_id==1012
            assert astat not in repr(direct) and SOURCE1 not in repr(direct)
            owners['bob']=444
            assert gate.billing_subject(bstat).upstream_owner_id==444 # same link, live ownership reassignment
            del owners['bob']
            def owner_denied(token,status):
                try:
                    gate.billing_subject(token)
                except provider.MmdError as error:
                    assert error.status==status and token not in str(error)
                else:
                    raise AssertionError('unverified ownership accepted')
            owner_denied(bstat,409) # missing owner is never treated as the direct admin
            owners['bob']=321
            for problem,code in (('owners_unavailable',503),('owner_mismatch',409),('owner_duplicate',409)):
                blocked.add(problem)
                owner_denied(astat,code)
                blocked.remove(problem)

            assert call(customer+'?token=forbidden',auth=None,bearer=astat)[0]==404
            DATA['alice'].update(up=10,down=20,total=100,expiryTime=-3*86400000)
            DATA['bob'].update(up=10,down=12,total=0,expiryTime=0)
            assert call(route,{'action':'sync'})==(200,{'ok':True,'count':2})
            assert call(customer,auth=None,bearer=astat)==(200,{
                'username':'alice','status':'on_hold','used_bytes':30,'limit_bytes':100,
                'expires_at':None,'expiry_unlimited':False,'first_connection_days':3,'renewal':None})
            assert call(customer,auth=None,bearer=bstat)==(200,{
                'username':'bob','status':'active','used_bytes':22,'limit_bytes':0,
                'expires_at':None,'expiry_unlimited':True,'first_connection_days':None,'renewal':None})
            DATA['alice'].update(expiryTime=1000,enable=False)
            assert call(route,{'action':'sync'})==(200,{'ok':True,'count':2})
            assert call(customer,auth=None,bearer=astat)[1]['status']=='expired'
            assert call(alink,auth=None)[0]==404
            DATA['alice'].update(expiryTime=-3*86400000,enable=True)
            assert call(route,{'action':'sync'})==(200,{'ok':True,'count':2})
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
            # End-to-end invoice + private receipt + explicit, read-only manual confirmation.
            direct_billing='/api/v1/settings/ava-service/mmd-billing'
            rep_billing=root_rep+'/billing'
            got.clear()
            assert call(root_rep+'/login',login_rep,auth=None,cookies=got)[0]==200
            rt=got[0].split(';',1)[0].split('=',1)[1]
            settings={'action':'settings','card':'1234123412341234','holder':'Fixture Seller','day':1200,'gb':800}
            assert call(rep_billing,settings,auth=None,rep_token=rt,origin='https://unrelated.test')[0]==403
            assert call(rep_billing,settings,auth=None,rep_token=rt)==(200,{'ok':True})
            assert call(direct_billing,settings,auth=None,rep_token=rt)[0]==403
            free={**settings,'card':'','holder':'','day':0,'gb':0}
            assert call(direct_billing,free)==(200,{'ok':True})
            DATA['bob'].update(total=20*2**30,expiryTime=1900000000000)
            assert call(route,{'action':'sync'})==(200,{'ok':True,'count':2})
            billed=call(customer,auth=None,bearer=bstat)[1]
            assert billed['username']=='bob' and billed['billing']['invoice'] is None
            body={'action':'invoice','days':3,'gb':1}
            code,pay=call(customer,body,auth=None,bearer=bstat)
            assert code==200 and pay['invoice']['status']=='awaiting_receipt'
            assert pay['invoice']['total_toman']==4400 and pay['invoice']['card']==settings['card']
            bid=pay['invoice']['id']
            assert call(customer,body,auth=None,bearer=bstat)==(200,pay)
            assert call(customer,{**body,'gb':2},auth=None,bearer=bstat)[0]==409
            photo=base64.b64encode(bytes.fromhex('ffd8 ffc0 000b 08 0001 0001 01 011100 ffda 0008 01 0100 003f00 12 ffd9')).decode()
            submit={'action':'receipt','id':bid,'image':photo}
            assert call(customer,submit,auth=None,bearer=astat)[0]==404
            assert call(customer,{**submit,'image':'not-jpeg'},auth=None,bearer=bstat)[0]==400
            code,paid=call(customer,submit,auth=None,bearer=bstat)
            assert code==200 and paid['invoice']['status']=='pending' and paid['invoice']['card'] is None
            assert call(customer,submit,auth=None,bearer=bstat)==(200,paid)
            assert call(direct_billing,{'action':'receipt','id':bid})[0]==404
            assert call(rep_billing,{'action':'receipt','id':bid},auth=None,rep_token=rt)==(200,{'image':photo})
            owners['bob']=444
            assert call(rep_billing,{'action':'receipt','id':bid},auth=None,rep_token=rt)[0]==404
            assert call(customer,auth=None,bearer=bstat)[1]['billing']['invoice']['status']=='review'
            owners['bob']=321
            approve={'action':'approve','id':bid}
            assert call(rep_billing,approve,auth=None,rep_token=rt)==(200,{'status':'review'})
            manual={'action':'confirm_manual','id':bid}
            assert call(rep_billing,manual,auth=None,rep_token=rt)[0]==409
            plan=call(rep_billing,auth=None,rep_token=rt)[1]['requests'][0]['manual_plan']
            assert plan=={'expiry_after_ms':1900000000000+3*86400000,'quota_after_bytes':21*2**30}
            DATA['bob'].update(expiryTime=plan['expiry_after_ms'],total=plan['quota_after_bytes'])
            assert call(rep_billing,approve,auth=None,rep_token=rt)==(200,{'status':'review'})
            assert call(rep_billing,manual,auth=None,rep_token=rt)==(200,{'status':'approved'})
            assert call(rep_billing,manual,auth=None,rep_token=rt)==(200,{'status':'approved'})
            assert call(customer,auth=None,bearer=bstat)[1]['billing']['history'][0]['status']=='approved'
            assert call(customer+'?history_before=1',auth=None,bearer=bstat)[1]['billing']['history']==[]
            free_invoice=call(customer,body,auth=None,bearer=astat)[1]['invoice']
            assert free_invoice['status']=='pending' and free_invoice['total_toman']==0
            direct_reject={'action':'reject','id':free_invoice['id'],'reason':'Fixture refusal'}
            assert call(rep_billing,direct_reject,auth=None,rep_token=rt)[0]==404
            assert call(direct_billing,direct_reject)==(200,{'status':'rejected'})
            last=call(customer,auth=None,bearer=astat)[1]['billing']['history'][0]
            assert last['status']=='rejected' and last['rejection_reason']=='Fixture refusal'
            stored_db=(root/'state.sqlite3').read_bytes()
            assert settings['card'].encode() not in stored_db and base64.b64decode(photo) not in stored_db
            source=DATA['alice']['subId']
            DATA['alice']['subId']=SOURCE2
            assert call(alink,auth=None)[0]==404 # revalidate live mapping before serving; no cross-user reuse
            assert call(route,{'action':'sync'})[0]==502 # ambiguous snapshot never replaces valid inventory
            DATA['alice']['subId']=source
            assert call(alink,auth=None)[0]==200
            assert action('revoke','alice')[0]==200
            owner_denied(astat,404)
            with panel.db() as c:
                try:
                    gate.check_billing_subject(c,direct)
                except provider.MmdError as error:
                    assert error.status==404
                else:
                    raise AssertionError('old billing subject survived revocation')

            assert call(customer,auth=None,bearer=astat)[0]==404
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
            assert call(blink,auth=None)==(200,RAW)
            DATA['bob']['enable']=False
            assert call(route,{'action':'sync'})==(200,{'ok':True,'count':2})
            assert action('reveal','bob')==(200,{'path':blink})
            assert call(route,{'action':'reveal','id':identities['bob']},auth=viewer)[0]==403
            assert action('rotate','bob')[0]==409
            assert call(blink,auth=None)[0]==404
            DATA['bob']['enable']=True
            assert call(route,{'action':'sync'})==(200,{'ok':True,'count':2})
            assert call(blink,auth=None)==(200,RAW)
            existing=provider.MmdProvider(panel.db,root)
            assert existing.status()['configured'] is True
            response_views=json.dumps([status,existing.status()]).encode()
            files=(root/'state.sqlite3').read_bytes()+(root/'ava-mmd-provider-private'/'credential.enc').read_bytes()
            for secret in (SESSION,PANEL_PASS,PANEL_OTP,REP_PASS,REP_COOKIE,SOURCE1,SOURCE2,ADMIN_VPN_PASS,HIDDEN_PASSWORD,alink,blink,replacement):
                assert secret.encode() not in files+response_views+logs.getvalue().encode()
            # Use two background snapshots without any HTTP request from an admin.
            worker=provider.MmdProvider(panel.db,root)
            class EndSchedule(Exception):
                pass
            def cycles(count,central=True):
                delays=[]
                def wait(delay):
                    delays.append(delay)
                    if len(delays)>count:
                        raise EndSchedule()
                try:
                    worker.sync_loop(lambda:central,wait=wait)
                except EndSchedule:
                    pass
                return delays
            calls.clear()
            assert cycles(1,False)==[60,60] and not calls
            before=worker.status()
            bob=DATA.pop('bob')
            DATA['carol']={'id':13,'email':'carol','enable':True,'subId':'private-upstream-sub-carol'}
            DATA['alice'].update(up=10,down=20,total=200,expiryTime=1900000000000)
            blocked.add('unavailable')
            assert cycles(1)==[60,120]
            after_failed=worker.status()
            assert after_failed['users']==before['users'] and after_failed['sync_problem']=='unavailable'
            blocked.remove('unavailable')
            assert cycles(1)==[60,60]
            live=worker.status()
            users={row['name']:row for row in live['users']}
            assert set(users)=={'alice','carol'} and live['sync_problem'] is None
            assert users['alice']['used_bytes']==30 and users['alice']['quota_bytes']==200
            assert users['alice']['expiry_ms']==1900000000000
            assert worker.update({'action':'reveal','id':users['alice']['id']})['path']==replacement
            assert call(blink,auth=None)[0]==404
            DATA['alice']['total']=0
            DATA['alice']['expiryTime']=-2592000000
            assert cycles(1)==[60,60]
            alice=next(row for row in worker.status()['users'] if row['name']=='alice')
            assert alice['quota_bytes']==0 and alice['expiry_ms']==-2592000000
            DATA['bob']=bob
            DATA.pop('carol')
            assert call(route,{'action':'clear'})[0]==200
            assert call(replacement,auth=None)[0]==404
    print('MMD provider: authenticated projection, mixed facade, isolated artifacts, live revalidation, private storage, revocation, log redaction and continuous sync passed')


if __name__=='__main__':
    main()
