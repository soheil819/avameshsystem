#!/usr/bin/env python3
"""Exercise the actual HTTPS Mini App HTTP surface with synthetic identities and domains."""
import contextlib
import hashlib
import hmac
from http.cookies import SimpleCookie
import http.client
import json
from pathlib import Path
import runpy
import ssl
import subprocess
import tempfile
import time
from unittest.mock import patch
from urllib.parse import urlencode

fixture = runpy.run_path(str(Path(__file__).with_name('check-panel-auth-policy.py')))
panel = fixture['panel']
import ava_billing
import ava_mmd_billing
import ava_mmd_provider
import ava_mmd_representative
import ava_subscriptions
import telegram_miniapp as tg

ROOT = tg.SERVICE_ROOT
INV = 'A' * 32
BOT = 'fixture-bot-signing-secret'
NOW = int(time.time())


def telegram_init(user, stamp=NOW, bot=BOT):
    fields = {'auth_date': str(stamp), 'user': json.dumps({'id': user, 'first_name':'Fixture'})}
    data = '\n'.join(f'{key}={value}' for key,value in sorted(fields.items()))
    key = hmac.new(b'WebAppData', bot.encode(), hashlib.sha256).digest()
    return urlencode(dict(fields, hash=hmac.new(key, data.encode(), hashlib.sha256).hexdigest()))


def main():
    conf = {'bot_token':BOT,'admins':[101,102],'viewers':[201,202]}
    grants = {'directory_ids':[101,201], 'billing_ids':[101]}
    calls = []

    def directory(_self, kind, offset, sort='username', direction='asc'):
        calls.append(('directory', kind, offset, sort, direction))
        return {'state':'connected','next_offset':25,'items':[
            {'id':4,'username':'sample','status':'active','wallet':{'secret':'never-share'},
             'subscription_url':'never-share'}]}

    def configured_mmd(_self,offset=0):
        calls.append(('mmd_users', offset))
        return {'configured':True,'subscription_base':'never-share','admin_base':'never-share',
                'sync_problem':'never-share','next_offset':None,'users':[{'id':9,'name':'sample2',
                'revoked':False,'enabled':True,'upstream_cookie':'never-share'}]}

    def portal(owner):
        assert owner is None
        return {'requests':[{'id':INV,'username':'sample','status':'review','receipt':True,
                'manual_plan':{'expiry_after_ms':123,'quota_after_bytes':456,'secret':'never-share'}}],
                'card':'never-share','holder':'never-share','session':'never-share'}

    def mmd_manage(_self,owner,payload):
        assert owner is None
        calls.append(('mmd_manage', owner, payload))
        return {'image':'Zml4dHVyZQ==','session':'never-share'} if payload['action']=='receipt' else {'status':'review'}

    def pg_manage(_self,owner,actor,payload):
        assert owner is None
        calls.append(('pg_manage', owner, actor, payload))
        return {'status':'approved','session':'never-share'}

    def priv(request, **_kwargs):
        calls.append(('privileged',request))
        if request['action']=='ava-service-save':
            new = tg.validate_service_grant_membership(conf, request['grants'])
            grants.update(new)
        return {'ok':True,**grants}

    with tempfile.TemporaryDirectory() as directory_path, contextlib.ExitStack() as stack:
        path=Path(directory_path)
        for key,value in {'BASE':path,'DB':path/'state.sqlite3','PANEL_TLS_DIR':path,'SESSIONS':{}}.items():
            stack.enter_context(patch.object(panel,key,value))
        stack.enter_context(patch.object(panel,'server_rows',return_value=[{'id':'synthetic'}]))
        stack.enter_context(patch.object(panel,'load_telegram_miniapp_config',side_effect=lambda:dict(conf)))
        stack.enter_context(patch.object(tg,'load_service_grants',side_effect=lambda:dict(grants)))
        stack.enter_context(patch.object(panel,'privileged',side_effect=priv))
        stack.enter_context(patch.object(ava_subscriptions.AvaSubscriptions,'directory',directory))
        stack.enter_context(patch.object(ava_mmd_provider.MmdProvider,'status',configured_mmd))
        stack.enter_context(patch.object(ava_mmd_billing.MmdBilling,'portal',lambda _,owner:portal(owner)))
        stack.enter_context(patch.object(ava_billing.Billing,'portal',lambda _,owner:portal(owner)))
        stack.enter_context(patch.object(ava_mmd_billing.MmdBilling,'manage',mmd_manage))
        stack.enter_context(patch.object(ava_billing.Billing,'manage',pg_manage))
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
            '-subj','/CN=panel.test','-keyout',str(path/'privkey.pem'),'-out',str(path/'fullchain.pem')],
            check=True,capture_output=True)
        with panel.db() as c:
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('web-owner','admin','fixture')")
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('avatun-telegram','admin','fixture-bot')")
        owner=panel._new_session('web-owner','admin')
        bot_account=panel._new_session('avatun-telegram','admin')
        ctx=ssl.create_default_context(cafile=str(path/'fullchain.pem'))
        ctx.check_hostname=False
        with fixture['running_panel'](https='0') as port:
            def call(path,payload=None,*,auth=None,origin='https://panel.test:8765',tls=True, capture=False):
                client=(http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=5) if tls else
                        http.client.HTTPConnection('127.0.0.1',port,timeout=5))
                headers={'Host':'panel.test:8765','Connection':'close','Content-Type':'application/json'}
                if origin is not None:headers['Origin']=origin
                if auth:headers['Cookie']='tunnelmgr_session='+auth
                try:
                    client.request('GET' if payload is None else 'POST',path,
                                   None if payload is None else json.dumps(payload),headers)
                    reply=client.getresponse();raw=reply.read()
                    cookie=reply.getheader('Set-Cookie')
                    assert reply.getheader('Cache-Control')=='no-store', (path,reply.status,raw)
                    assert 'never-share' not in raw.decode()
                    data=json.loads(raw)
                    return (reply.status,data,cookie) if capture else (reply.status,data)
                finally:client.close()

            def login(user, stamp=NOW, expected=200):
                code,data,cookie=call('/api/v1/telegram/miniapp/auth',{'init_data':telegram_init(user,stamp)},capture=True)
                assert code==expected,(code,data)
                if expected==200:
                    assert all(key in cookie for key in ('HttpOnly','Secure','SameSite=Strict'))
                    return SimpleCookie(cookie)['tunnelmgr_session'].value

            granted=login(101); ungranted=login(102); viewer=login(201); viewer_disabled=login(202)
            old=login(101,NOW-tg.SERVICE_MAX_AGE-10)
            assert login(303,expected=403) is None
            assert call('/api/v1/telegram/snapshot')[0] == 401
            panel.store_mesh_layout({'positions':{'local':{'x':367,'y':440},'synthetic':{'x':1189,'y':345}}})
            status,display=call('/api/v1/telegram/snapshot',auth=viewer)
            assert status == 200 and display['topology']['positions']['synthetic']=={'x':1189,'y':345}, (status,display)
            assert display['topology']['nodes'][1]['id']=='synthetic'
            assert 'identity' not in display['topology']['nodes'][1]
            assert call(ROOT+'/capabilities',auth=granted)[1]=={'ok':True,'directory':True,'billing':True}
            for session in (ungranted,viewer_disabled,old):
                assert call(ROOT+'/capabilities',auth=session)[1]=={'ok':True,'directory':False,'billing':False}
                assert call(ROOT+'/directory/pasarguard/users',auth=session)[0]==403
                assert call(ROOT+'/directory/mmd/users',auth=session)[0]==403
                assert call(ROOT+'/billing/pasarguard',auth=session)[0]==403
                assert call(ROOT+'/billing/mmd',{'action':'receipt','id':INV},auth=session)[0]==403
            assert call(ROOT+'/capabilities',auth=viewer)[1]=={'ok':True,'directory':True,'billing':False}
            for route in ('pasarguard','mmd'):
                assert call(ROOT+'/billing/'+route,auth=viewer)[0]==403
                assert call(ROOT+'/billing/'+route,{'action':'receipt','id':INV},auth=viewer)[0]==403
            assert call(ROOT+'/directory/pasarguard/users',auth=None)[0]==401
            assert call(ROOT+'/directory/pasarguard/users',auth=owner)[0]==401
            assert call(ROOT+'/directory/mmd/users',auth=granted,tls=False)[0]==403
            assert not calls, calls

            assert call(ROOT+'/directory/pasarguard/users?offset=25&sort=usage&direction=desc',auth=viewer)[1]=={
                'state':'connected','next_offset':25,'items':[{'id':4,'username':'sample','status':'active'}]}
            assert ('directory','users',25,'usage','desc') in calls
            assert call(ROOT+'/directory/pasarguard/admins?offset=0',auth=granted)[0]==200
            assert call(ROOT+'/directory/mmd/users?offset=0',auth=granted)[1]=={
                'configured':True,'next_offset':None,'stale':True,
                'users':[{'id':9,'name':'sample2','enabled':True,'revoked':False}]}
            for query in ('offset=-1','offset=1&offset=2','provider=mmd','sort=bad','direction=SIDEWAYS'):
                assert call(ROOT+'/directory/pasarguard/users?'+query,auth=granted)[0]==400
            assert call(ROOT+'/directory/mmd/users?sort=expire',auth=viewer)[0]==400
            assert call(ROOT+'/directory/pasarguard/users',{},auth=viewer)[0]==404

            assert call(ROOT+'/billing/mmd',auth=granted)[1]=={'requests':[{
                'id':INV,'username':'sample','status':'review','receipt':True,
                'manual_plan':{'expiry_after_ms':123,'quota_after_bytes':456}}]}
            assert call(ROOT+'/billing/pasarguard',auth=granted)[1]=={'requests':[{
                'id':INV,'username':'sample','status':'review','receipt':True}]}
            for origin in ('https://unrelated.invalid',None):
                assert call(ROOT+'/billing/mmd',{'action':'receipt','id':INV},auth=granted,origin=origin)[0]==403
            for body in ({'action':'settings','card':'fixture'}, {'action':'receipt','id':INV,'owner':0},
                         {'action':'approve','id':INV,'provider':'another'},
                         {'action':'confirm_manual','id':INV,'expected':{'expiry':1}},
                         {'action':'reject','id':INV,'reason':''},
                         {'action':['receipt'],'id':INV}):
                assert call(ROOT+'/billing/mmd',body,auth=granted)[0]==400,(body,calls)
            assert call(ROOT+'/billing/pasarguard',{'action':'billing_card','card':'fixture'},auth=granted)[0]==400
            assert call(ROOT+'/billing/pasarguard',{'action':'billing_accept','id':INV,'scope':'representative'},auth=granted)[0]==400
            assert call(ROOT+'/billing/mmd?offset=1',{'action':'receipt','id':INV},auth=granted)[0]==400
            assert not [c for c in calls if c[0].endswith('manage')],calls

            receipt={'action':'receipt','id':INV}
            mmd={'action':'confirm_manual','id':INV}
            pg={'action':'billing_accept','id':INV}
            assert call(ROOT+'/billing/mmd',receipt,auth=granted)[1]=={'image':'Zml4dHVyZQ=='}
            assert call(ROOT+'/billing/mmd',mmd,auth=granted)[1]=={'status':'review'}
            assert call(ROOT+'/billing/pasarguard',pg,auth=granted)[1]=={'status':'approved'}
            assert ('mmd_manage',None,receipt) in calls
            assert ('mmd_manage',None,mmd) in calls
            assert ('pg_manage',None,'telegram:101',pg) in calls

            # Optional cross-language smoke test for the UI's actual adapter.
            if '--with-ui' in __import__('sys').argv:
                subprocess.run(['node', str(Path(__file__).with_name('check-telegram-ava-service-adapter.mjs')),
                    str(port), str(path/'fullchain.pem'), granted, viewer],
                    cwd=Path(__file__).resolve().parents[1], check=True, timeout=30)

            # Mini App authority cannot cross into web admin, provider configuration,
            # representative scope, or change the credentials used for authorization.
            for path in (ava_subscriptions.ADMIN,ava_mmd_provider.ROUTE,ava_mmd_billing.ADMIN):
                assert call(path,auth=granted)[0] == 403
            assert call(ava_mmd_representative.ROOT+'/session',auth=granted)[0] in (401,403)
            assert call('/api/v1/settings/telegram',{'admin_ids':[101],'bot_token':'fixture'},auth=granted)[0]==403
            assert call('/api/v1/admin/accounts',{'action':'create','name':'x','role':'admin','password':'only-a-fixture'},auth=granted)[0]==403
            assert call(tg.SERVICE_SETTINGS,auth=granted)[0]==403
            assert call(tg.SERVICE_SETTINGS,auth=bot_account)[0]==403
            assert call(tg.SERVICE_SETTINGS,{'billing_ids':[201],'directory_ids':[201]},auth=granted)[0]==403
            assert call(tg.SERVICE_SETTINGS,{'billing_ids':[201],'directory_ids':[201]},auth=owner)[0]==400
            assert call(tg.SERVICE_SETTINGS,{'billing_ids':[],'directory_ids':[]},auth=owner,origin='https://outside.invalid')[0]==403
            assert call(tg.SERVICE_SETTINGS,auth=owner)[1]=={'ok':True,**grants}
            assert call(tg.SERVICE_SETTINGS,{'billing_ids':[],'directory_ids':[]},auth=owner)[0]==200
            assert call(ROOT+'/billing/mmd',mmd,auth=granted)[0]==403
            assert call(ROOT+'/directory/mmd/users',auth=viewer)[0]==403

            grants.update({'directory_ids':[101], 'billing_ids':[101]})
            conf['bot_token']='fixture-rotated-token'
            assert call(ROOT+'/capabilities',auth=granted)[1]=={'ok':True,'directory':False,'billing':False}
            assert call(ROOT+'/billing/mmd',mmd,auth=granted)[0]==403
            conf['bot_token']=BOT;conf['admins']=[102]
            assert call(ROOT+'/capabilities',auth=granted)[0]==401
    print('Telegram Ava Service: scoped HTTPS capabilities, redaction, revocation, billing/receipt ownership, and privileged settings passed')


if __name__=='__main__':
    main()
