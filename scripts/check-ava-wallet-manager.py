#!/usr/bin/env python3
"""Exercise scoped renewal, Toman ledger, idempotency and uncertain provider writes over HTTPS."""
import contextlib
from datetime import timedelta
import http.client
import io
import json
from pathlib import Path
import runpy
import ssl
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from urllib.parse import parse_qs,urlsplit

module=runpy.run_path(str(Path(__file__).with_name('check-ava-subscription-flow.py')))
panel,subs,service=module['panel'],module['subs'],module['ava_service']
fixture=module['fixture']
PROVIDER=module['provider']
CENTRAL=module['secret']
ORIGIN=module['origin']
NOW=module['now']
GIB=1024**3
KEYS={100:'pg_key_00000000-0000-4000-8000-000000000100',
      200:'pg_key_00000000-0000-4000-8000-000000000200',
      300:'pg_key_00000000-0000-4000-8000-000000000300'}
admins={n:{'id':n,'username':f'admin{n}','status':'active','role':{
    'is_owner':False,'permissions':{'users':{'read':{'scope':1},'update':{'scope':1 if n!=300 else 2}}}}} for n in KEYS}
root_admin={"id":999,"username":"owner","status":"active","role":{"is_owner":True}}
users={n:{'id':n,'username':f'user{n}','created_at':NOW.isoformat(),'status':'active',
          'expire':(NOW+timedelta(days=10)).isoformat(),'data_limit':5*GIB,
          'used_traffic':123,'lifetime_used_traffic':123,'admin':{'id':100 if n!=2 else 200,'username':'owner'}}
       for n in range(1,7)}
writes=[]
failure={}
blocked=set()

def upstream(url,method='GET',data=None,key=None,max_bytes=0):
    p=urlsplit(url)
    assert 'https://'+p.netloc==PROVIDER
    owner=next((k for k,v in KEYS.items() if v==key),None)
    assert owner or key==CENTRAL
    def encoded(obj):return json.dumps(obj).encode()
    if owner in blocked:
        raise subs.Failure(502,'Provider rejected',upstream_status=401)
    if p.path=='/api/admin':
        return encoded(admins[owner] if owner else root_admin)
    query=parse_qs(p.query)
    if p.path=='/api/admins':
        assert key==CENTRAL
        rows=[r for r in admins.values() if (not query.get('username') or r['username'] in query['username'])
              and (not query.get('ids') or str(r['id']) in query['ids'])]
        return encoded({'admins':rows,'total':len(rows)})
    if p.path=='/api/users':
        rows=[u for u in users.values() if (not owner or u['admin']['id']==owner)]
        if query.get('ids'):rows=[u for u in rows if str(u['id']) in query['ids']]
        if query.get('admin_ids'):rows=[u for u in rows if str(u['admin']['id']) in query['admin_ids']]
        offset=int(query.get('offset',['0'])[0]);limit=int(query.get('limit',['50'])[0])
        return encoded({'users':rows[offset:offset+limit],'total':len(rows)})
    if p.path.startswith('/api/user/by-id/'):
        ident=int(p.path.rsplit('/',1)[1]);u=users[ident]
        if owner and u['admin']['id']!=owner:raise subs.Failure(502,'Provider rejected',upstream_status=403)
        if method=='PUT':
            assert (owner or u['admin']['id']==root_admin['id']) and data.keys()<={'expire','data_limit'}
            writes.append((owner,ident,dict(data)))
            if failure.get(ident)!='not_applied':u.update(data)
            if ident in failure:raise subs.Failure(502,'Uncertain result')
        return encoded(u)
    raise AssertionError('unexpected upstream destination')

def main():
 with tempfile.TemporaryDirectory() as root,contextlib.ExitStack() as stack:
    base=Path(root)
    for k,v in {'BASE':base,'DB':base/'test.sqlite3','PANEL_TLS_DIR':base,'SESSIONS':{}}.items():
        stack.enter_context(patch.object(panel,k,v))
    stack.enter_context(patch.object(panel,'server_rows',return_value=[{'id':'synthetic'}]))
    stack.enter_context(patch.object(service,'_probe',return_value='connected'))
    stack.enter_context(patch.object(subs,'_https',side_effect=upstream))
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
        '-subj','/CN=panel.test','-keyout',str(base/'privkey.pem'),'-out',str(base/'fullchain.pem')],check=True,capture_output=True)
    with panel.db() as c:
        c.execute("INSERT INTO accounts(name,role,digest) VALUES('admin','admin','fixture')")
    root_session=panel._new_session('admin','admin')
    ctx=ssl.create_default_context(cafile=str(base/'fullchain.pem'));ctx.check_hostname=False
    logs=io.StringIO()
    with contextlib.redirect_stderr(logs),fixture['running_panel'](https='0') as port:
        def request(path,payload=None,session=None,csrf=ORIGIN,tls=True):
            c=http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=10) if tls else http.client.HTTPConnection('127.0.0.1',port,timeout=10)
            hdr={'Host':'panel.test:8765','Origin':csrf,'Content-Type':'application/json','Connection':'close'}
            if session:hdr['Cookie']='tunnelmgr_session='+session
            try:
                c.request('POST' if payload is not None else 'GET',path,json.dumps(payload) if payload is not None else None,hdr)
                r=c.getresponse()
                assert r.getheader('Cache-Control')=='no-store'
                body=json.loads(r.read())
                cookie=(r.getheader('Set-Cookie') or '').split(';')[0].removeprefix('tunnelmgr_session=')
                return r.status,body,cookie
            finally:c.close()
        def central(x):return request(subs.MANAGER_WALLETS,x,root_session)
        def app(x=None,session=None):return request(subs.MANAGER_PORTAL,x,session or manager)
        def actions(id,expected=31_000):return {'action':'approve','id':id,'days':2,'gb':3,'expected':expected}

        assert request('/api/v1/settings/ava-service/pasarguard',{'action':'set','panel_url':PROVIDER,'key':CENTRAL},root_session)[0]==200
        code,issue,_=request(subs.ADMIN,{'action':'issue'},root_session)
        assert code==200 and len(issue['issued'])==6
        with panel.db() as c:
            c.execute("INSERT INTO ava_renewals(id,sub_id,status) SELECT user_id,id,'pending' FROM ava_subscriptions")
        assert request(subs.MANAGER_LOGIN,{'key':KEYS[100]},csrf='https://other.invalid')[0]==403
        assert request(subs.MANAGER_LOGIN,{'key':KEYS[100]},tls=False)[0]==403
        assert request(subs.MANAGER_LOGIN,{'key':KEYS[300]})[0]==403
        code,identity,manager=request(subs.MANAGER_LOGIN,{'key':KEYS[100]})
        assert code==200 and manager and identity=={'ok':True,'role':'ava_manager','username':'admin100'}
        code,_,other=request(subs.MANAGER_LOGIN,{'key':KEYS[200]})
        assert code==200 and other
        for path in ('/api/v1/servers','/api/v1/tunnels','/api/v1/settings/ava-service/pasarguard',subs.ADMIN,subs.DIRECTORY+'/users',subs.MANAGER_WALLETS):
            assert request(path,session=manager)[0]==403
        assert request('/api/v1/admin/accounts',{'action':'list'},manager)[0]==403
        assert request(subs.ADMIN,{'action':'reveal','id':1},manager)[0]==403
        assert request(subs.MANAGER_PORTAL,{'action':'reject','id':1},manager,csrf='https://other.invalid')[0]==403
        assert {u['id'] for u in app()[1]['renewals']}=={1,3,4,5,6}
        assert {u['id'] for u in app(session=other)[1]['renewals']}=={2}
        assert app({'action':'reject','id':2})[0]==404
        assert app(actions(2))[0]==404
        assert app(actions(1))[0]==409  # no base rate
        assert central({'action':'rates','gb':9000,'day':2000})[0]==200
        sale={'action':'sales','retail_gb':15000,'retail_day':4500}
        assert app({**sale,'reseller_gb':1,'reseller_day':1})[0]==400
        assert app({**sale,'retail_gb':8999})[0]==409
        assert app({**sale,'retail_day':0})[0]==409
        assert app(sale)[0]==200
        assert app({'action':'quote','id':2,'days':2,'gb':3})[0]==404
        assert app({'action':'quote','id':1,'days':2,'gb':3,'market':'reseller'})[0]==400
        assert app({'action':'quote','id':1,'days':2,'gb':3})[1]=={'charge':31000,'quote':54000,'balance':0}
        assert app(actions(1))[0]==409 and not writes
        credit={'action':'credit','username':'admin100','amount':100000,'reference':'fixture-topup-1'}
        assert central(credit)[1]['balance']==100000
        assert central(credit)[1]['balance']==100000
        assert central({**credit,'amount':999})[0]==409
        assert app(session=other)[1]['wallet']['balance']==0
        assert app(actions(1,expected=5))[0]==409 and not writes
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(lambda _:app(actions(1))[0],range(2)))
        assert sorted(outcomes)==[200,409]
        assert len(writes)==1 and writes[0][:2]==(100,1) and users[1]['data_limit']==8*GIB and users[1]['used_traffic']==123
        assert app()[1]['wallet']['balance']==69000
        assert request(subs.ADMIN,{'action':'approve','id':5,'days':3},root_session)[0]==409
        # Both outcomes of an interrupted provider write; never retry the write automatically.
        failure[3]='not_applied';failure[4]='applied'
        assert app(actions(3))[0]==502 and app(actions(4))[0]==502
        assert app()[1]['wallet']['balance']==7000 and app()[1]['wallet']['held']==62000
        assert app(actions(3))[0]==409  # duplicate did not reach provider
        assert central({'action':'capture','id':3})[0]==409
        assert central({'action':'refund','id':4})[0]==409
        assert central({'action':'refund','id':3})[0]==200
        assert central({'action':'capture','id':4})[0]==200
        assert central({'action':'refund','id':3})[0]==404
        assert app()[1]['wallet']['balance']==38000 and app()[1]['wallet']['held']==0
        users[5]['admin']={'id':200,'username':'owner'}
        assert 5 not in {u['id'] for u in app()[1]['renewals']}
        assert app({'action':'reject','id':5})[0]==404
        assert app({'action':'reject','id':5},other)[0]==200
        assert len(writes)==3
        config={'action':'configure_admin','id':100,'username':'admin100','target':19000,'expected':38000,
                'rates':{'gb':16000,'day':6000},'expected_rates':None,'reference':'fixture-wallet-edit-1'}
        assert app(config)[0]==400
        assert central({**config,'username':'admin200'})[0]==404
        assert central(config)[1]['balance']==19000
        assert central(config)[1]['balance']==19000
        assert central({**config,'target':18000})[0]==409
        assert central({**config,'reference':'fixture-wallet-edit-stale'})[0]==409
        assert central({**config,'expected':19000,'reference':'fixture-wallet-rates-stale'})[0]==409
        assert app({'action':'quote','id':6,'days':1,'gb':1})[0]==409 # stale below-cost sale config
        assert app({**sale,'retail_gb':16000,'retail_day':6000})[0]==200
        assert app({'action':'quote','id':6,'days':1,'gb':1})[1]['charge']==22000
        admins_page=request(subs.DIRECTORY+'/admins',session=root_session)[1]['items']
        assert next(row for row in admins_page if row['id']==100)['wallet']['balance']==19000
        assert app()[1]['wallet']['sale']=={'retail_gb':16000,'retail_day':6000}
        zero={**config,'id':200,'username':'admin200','target':0,'expected':0,'rates':{'gb':0,'day':500},
              'reference':'fixture-wallet-edit-2'}
        assert central(zero)[0]==200
        assert app({'action':'sales','retail_gb':0,'retail_day':499},other)[0]==409
        assert app({'action':'sales','retail_gb':0,'retail_day':500},other)[0]==200
        free=app({'action':'quote','id':2,'days':0,'gb':1},other)
        assert free[0]==200 and free[1]=={'charge':0,'quote':0,'balance':0}
        assert app({'action':'approve','id':2,'days':0,'gb':1,'expected':0},other)[0]==200
        assert users[2]['data_limit']==6*GIB and app(session=other)[1]['wallet']['balance']==0
        assert app()[1]['wallet']['rates']=={'gb':16000,'day':6000}
        assert central({**config,'target':19000,'expected':19000,'rates':None,'expected_rates':config['rates'],
                         'reference':'fixture-wallet-edit-3'})[0]==200
        assert central(config)[1]['rates']=={'gb':9000,'day':2000} # replay cannot restore obsolete override
        # Direct manager controls: only own users, exact quotes and no duplicate debit.
        listing=request(subs.MANAGER_USERS,session=manager)[1]
        assert {u['id'] for u in listing['items']}=={1,3,4,6}
        assert request(subs.MANAGER_USERS,session=root_session)[0]==403
        assert request(subs.MANAGER_USERS+'?admin=200',session=manager)[0]==400
        assert app({'action':'quote_adjust','id':2,'days':1,'gb':1,'direction':'add'})[0]==404
        def direct(id,direction,days=1,gb=1,tag='fixture-direct-nonce-01'):
            draft={'id':id,'direction':direction,'days':days,'gb':gb}
            status, quote, _=app({'action':'quote_adjust',**draft})
            if status!=200:
                return status,quote,None
            approved={'action':'apply_adjust',**draft,'nonce':tag,'anchor':quote['anchor'],'check':quote['check']}
            return status,quote,approved
        assert direct(6,'remove')[0]==409  # legacy entitlements cannot create wallet credit
        _,quote,confirm=direct(6,'add')
        assert quote['amount']==11000 and quote['balance']==19000
        assert app({**confirm,'check':'f'*64})[0]==409 and len(writes)==4
        assert app(confirm)[1]=={'status':'applied','amount':11000}
        assert app(confirm)[1]=={'status':'applied','amount':11000}
        assert len(writes)==5 and app()[1]['wallet']['balance']==8000
        assert users[6]['data_limit']==6*GIB and users[6]['used_traffic']==123
        # A rate change does not inflate the value of previously bought entitlements.
        assert central({'action':'rates','gb':10000,'day':3000})[0]==200
        users[6]['status']='expired'
        assert direct(6,'remove')[0]==409
        users[6]['status']='active'
        users[6]['used_traffic']=users[6]['data_limit']
        assert direct(6,'remove',gb=0)[0]==409
        users[6]['used_traffic']=123
        old_expire=users[6]['expire']
        users[6]['expire']=(NOW-timedelta(days=1)).isoformat()
        assert direct(6,'remove',days=0)[0]==409
        users[6]['expire']=old_expire
        # Consumed quota may have reset to zero, but lifetime counters prevent refunding it.
        users[6]['lifetime_used_traffic']=5*GIB+124
        assert direct(6,'remove',days=0)[0]==409
        users[6]['lifetime_used_traffic']=123
        _,quote,confirm=direct(6,'remove',tag='fixture-direct-nonce-02')
        assert quote['amount']==-11000
        assert app(confirm)[1]=={'status':'applied','amount':-11000}
        assert app(confirm)[1]=={'status':'applied','amount':-11000}
        assert app()[1]['wallet']['balance']==19000 and users[6]['data_limit']==5*GIB
        assert direct(6,'remove')[0]==409
        # An unknown result blocks other writes; reconcile against a fresh provider read.
        failure[6]='not_applied'
        _,quote,confirm=direct(6,'add',tag='fixture-direct-nonce-03')
        assert quote['amount']==13000 and app(confirm)[0]==502
        assert app()[1]['wallet']['balance']==6000 and app()[1]['wallet']['held']==13000
        assert direct(6,'add')[0]==409
        pending=central(None)[1]['adjustments']
        assert len(pending)==1 and pending[0]['amount']==13000
        assert central({'action':'adjust_capture','id':pending[0]['id']})[0]==409
        assert central({'action':'adjust_reverse','id':pending[0]['id']})[0]==200
        assert app()[1]['wallet']['balance']==19000
        # Direct-owned retail pricing is independent of every reseller wallet and rate.
        for ident in (7,8):
            users[ident]={**users[1],'id':ident,'username':f'user{ident}',
                          'admin':{'id':999,'username':'owner'}}
        assert request(subs.ADMIN,{'action':'issue'},root_session)[0]==200
        with panel.db() as c:
            c.execute("INSERT INTO ava_renewals(id,sub_id,status) SELECT user_id,id,'pending' FROM ava_subscriptions WHERE user_id IN (7,8)")
        settings=subs.ADMIN+'?direct-pricing=1'
        def catalog(payload=None,session=root_session):
            return request(subs.ADMIN,payload,session)
        assert request(settings,session=manager)[0]==403
        assert request(settings,session=root_session)[1]=={'rates':None,'username':'owner'}
        direct_rate={'action':'direct_rates','gb':12000,'day':0}
        assert catalog(direct_rate,manager)[0]==403
        assert request(subs.ADMIN,direct_rate,root_session,csrf='https://other.invalid')[0]==403
        assert catalog({**direct_rate,'gb':-1})[0]==400
        assert catalog(direct_rate)[1]=={'rates':{'gb':12000,'day':0},'username':'owner'}
        assert central(None)[1]['rates']=={'gb':10000,'day':3000}
        assert app()[1]['wallet']['sale']=={'retail_gb':16000,'retail_day':6000}
        assert {r['id'] for r in request(subs.ADMIN,session=root_session)[1]['renewals'] if r['direct']}=={7,8}
        quote={'action':'direct_quote','id':7,'gb':2,'days':1}
        assert catalog(quote)[1]=={'quote':24000}
        assert catalog({**quote,'id':6})[0]==404
        assert catalog({**quote,'gb':0})[1]=={'quote':0}
        assert catalog({'action':'approve','id':7,'days':1})[0]==409
        approve={**quote,'action':'direct_approve','expected':24000}
        assert catalog({**approve,'expected':0})[0]==409
        assert catalog({**direct_rate,'gb':13000})[0]==200
        assert catalog(approve)[0]==409
        wallet_before=app()[1]['wallet']
        users[8]['admin']={'id':200,'username':'admin200'}
        assert catalog({**approve,'id':8,'expected':26000})[0]==404
        updated=catalog({**approve,'expected':26000})
        assert updated[0]==200 and updated[1]['quoted']==26000 and 'charged' not in updated[1]
        assert catalog({**approve,'expected':26000})[0]==409
        assert app()[1]['wallet']==wallet_before
        assert writes[-1][0:2]==(None,7)
        assert users[7]['data_limit']==users[8]['data_limit']+2*GIB
        root_admin['role']['is_owner']=False
        assert catalog(direct_rate)[0]==409
        root_admin['role']['is_owner']=True
        blocked.add(100)
        assert app()[0]==401
        assert app({'action':'reject','id':6})[0]==401
        assert request('/api/v1/auth/logout',{},other)[0]==200
        assert app(session=other)[0]==401
    for secret in KEYS.values():
        assert secret not in logs.getvalue()
        assert all(secret.encode() not in f.read_bytes() for f in base.glob('test.sqlite3*'))
 print('Ava wallet and manager: secure login, own-only reads/writes, Toman overrides and zero-price floors, entitlement changes and safe refunds, and uncertain settlement passed')

if __name__=='__main__':main()
