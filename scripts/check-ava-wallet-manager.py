#!/usr/bin/env python3
"""Exercise scoped renewal, Toman ledger, idempotency and uncertain provider writes over HTTPS."""
import contextlib
from datetime import datetime, timedelta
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
# Synthetic 2×1-pixel JPEG with metadata, not a real receipt.
JPEG=(
    '/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKA'
    'CAAQAAAABAAAAAqADAAQAAAABAAAAAQAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHY'
    'zZjwCyBOmACZjs+EJ+/8AAEQgAAQACAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQA'
    'AIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5'
    'OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8T'
    'FxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EAL'
    'URAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1N'
    'jc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5'
    'usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAo'
    'ICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEB'
    'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A+mfhx/yTzwv/ANgqy/8ARCV2d'
    'cZ8OP8Aknnhf/sFWX/ohK7OgD//2Q=='
)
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
            assert (owner or u['admin']['id']==root_admin['id'] or ident in (91,92)) and data.keys()<={'expire','data_limit'}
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
    panel_apps=[]
    init=subs.AvaSubscriptions.__init__
    def capture(app,*args,**kwargs):
        init(app,*args,**kwargs)
        panel_apps.append(app)
    stack.enter_context(patch.object(subs.AvaSubscriptions,'__init__',capture))
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
        '-subj','/CN=panel.test','-keyout',str(base/'privkey.pem'),'-out',str(base/'fullchain.pem')],check=True,capture_output=True)
    with panel.db() as c:
        c.execute("INSERT INTO accounts(name,role,digest) VALUES('admin','admin','fixture')")
    root_session=panel._new_session('admin','admin')
    ctx=ssl.create_default_context(cafile=str(base/'fullchain.pem'));ctx.check_hostname=False
    logs=io.StringIO()
    with contextlib.redirect_stderr(logs),fixture['running_panel'](https='0') as port:
        def request(path,payload=None,session=None,csrf=ORIGIN,tls=True,token=None):
            c=http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=10) if tls else http.client.HTTPConnection('127.0.0.1',port,timeout=10)
            hdr={'Host':'panel.test:8765','Origin':csrf,'Content-Type':'application/json','Connection':'close'}
            if session:hdr['Cookie']='tunnelmgr_session='+session
            if token:hdr['Authorization']='Bearer '+token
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
        # Manual payment: set own card, freeze the quote, upload a private image,
        # isolate by live ownership, use authoritative accounting, and show rejection.
        def card(card,holder):
            return {'action':'billing_card','card':card,'holder':holder}
        assert catalog(card('1234567812345678','Direct fixture'))[0]==200
        assert app(card('1234567812345678','Representative fixture'))[0]==200
        assert app(card('a'*16,'invalid'))[0]==400
        assert app(session=other)[1]['billing']=={'card':None,'holder':None,'requests':[]}
        def token(ident):
            result=catalog({'action':'reveal','id':ident})
            assert result[0]==200
            return result[1]['path'].split('/')[-1]
        tokens={ident:token(ident) for ident in (1,7,8)}
        def customer(ident,x=None):
            return request(subs.CUSTOMER,x,token=tokens[ident])
        assert customer(1)[1]['billing']['invoice'] is None
        original=next(r for r in customer(1)[1]['billing']['history'] if r['id']=='legacy-1')
        assert (original['days'],original['gb'],original['total_toman'])==(2,3,54000)
        assert request(subs.ADMIN+'?billing=1',session=manager)[0]==403
        assert request(subs.ADMIN+'?billing=1',session=root_session)[1]=={'billing':catalog()[1]['billing']}
        quote_bill={'action':'invoice','days':1,'gb':1}
        assert customer(8,quote_bill)[0]==409 # no configured retail price/card
        assert request(subs.CUSTOMER,quote_bill)[0]==404
        assert request(subs.CUSTOMER,quote_bill,token=tokens[1],tls=False)[0]==403
        permits=panel_apps[0].slots
        acquired=[]
        try:
            for _ in range(5):
                assert permits.acquire(blocking=False)
                acquired.append(True)
            code,bill,_=customer(1,quote_bill)
            assert request(subs.ADMIN+'?billing=1',session=root_session)[0]==200
            assert customer(1)[0]==200
        finally:
            for _ in acquired:
                permits.release()
        assert code==200
        invoice=bill['invoice']
        assert invoice['total_toman']==22000 and invoice['status']=='awaiting_receipt'
        assert invoice['card']=='1234567812345678'
        assert customer(1,quote_bill)[1]==bill
        assert customer(1,{**quote_bill,'days':2})[0]==409
        receipt={'action':'receipt','id':invoice['id'],'image':JPEG}
        assert customer(7,receipt)[0]==404
        assert customer(1,{**receipt,'image':'PHN2Zy8+'})[0]==400
        c=http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=10)
        try:
            c.putrequest('POST',subs.CUSTOMER)
            c.putheader('Authorization','Bearer '+tokens[1])
            c.putheader('Content-Type','application/json')
            c.putheader('Content-Length','2900000')
            c.endheaders()  # No image body is read when Content-Length exceeds the cap.
            assert c.getresponse().status==400
        finally:
            c.close()
        pending=customer(1,receipt)[1]['invoice']
        assert pending['status']=='pending' and pending['card'] is None
        assert customer(1,receipt)[1]['invoice']==pending
        params={'action':'billing_receipt','id':invoice['id']}
        assert app(params,other)[0]==404 and catalog(params)[0]==404
        code,image,_=app(params)
        import base64
        assert code==200 and b'Exif' not in base64.b64decode(image['image'])
        assert request(subs.MANAGER_PORTAL,params,session=manager,csrf='https://other.invalid')[0]==403
        assert not catalog()[1]['billing']['requests']
        listed=app()[1]['billing']['requests']
        assert len(listed)==1 and listed[0]['receipt'] and listed[0]['status']=='pending'
        assert listed[0]['charge_toman']==13000
        assert all(r['username']!='user1' or r['status']!='pending' for r in app()[1]['renewals'])
        with panel.db() as c:
            linked=c.execute("SELECT renewal FROM ava_billing_invoices WHERE id=?",(invoice['id'],)).fetchone()[0]
        assert app({'action':'reject','id':linked})[0]==409
        assert catalog({'action':'reject','id':linked})[0]==409
        assert app({**params,'action':'billing_reject','reason':'   '})[0]==400
        # The previous representative can no longer view the upload, and the new one cannot inherit it.
        users[1]['admin']={'id':200,'username':'admin200'}
        assert app(params)[0] in (403,404) and app(params,other)[0]==404
        moved=customer(1)[1]['billing']['invoice']
        assert moved['status']=='review' and moved['review_reason'] and not moved['card']
        users[1]['admin']={'id':100,'username':'admin100'}
        assert app({**params,'action':'billing_reject','reason':'رسید با مبلغ فاکتور یکی نیست.'})[0]==200
        rejected=customer(1)[1]['billing']['invoice']
        assert rejected['status']=='rejected' and rejected['rejection_reason']=='رسید با مبلغ فاکتور یکی نیست.'
        i2=customer(1,quote_bill)[1]['invoice']
        assert i2['id']!=invoice['id']
        assert customer(1,{**receipt,'id':i2['id']})[0]==200
        # Lowering the tariff/sale floor after payment cannot modify the settled invoice’s frozen rates.
        assert central({'action':'rates','gb':20000,'day':10000})[0]==200
        a1={'action':'billing_accept','id':i2['id']}
        balance_before=app()[1]['wallet']['balance']
        code,done,_=app(a1)
        assert code==200 and done['status']=='approved' and done['charged']==13000 and done['quoted']==22000
        assert app(a1)[1]['status']=='approved'
        assert app()[1]['wallet']['balance']==balance_before-13000
        # Direct zero price needs no payment/card/receipt, but still must be approved by owner.
        free=customer(7,{'action':'invoice','days':1,'gb':0})[1]['invoice']
        assert free['status']=='pending' and free['total_toman']==0 and free['card'] is None
        assert app({'action':'billing_accept','id':free['id']})[0]==404
        direct_bill=catalog()[1]['billing']['requests'][0]
        assert direct_bill['id']==free['id'] and not direct_bill['receipt']
        assert catalog({'action':'billing_accept','id':free['id']})[1]['quoted']==0
        assert customer(7)[1]['billing']['invoice']['status']=='approved'
        payable=customer(7,{'action':'invoice','days':1,'gb':1})[1]['invoice']
        assert payable['status']=='awaiting_receipt' and payable['total_toman']==13000
        assert payable['holder']=='Direct fixture'
        with panel.db() as c:
            c.execute("UPDATE ava_billing_invoices SET expires=0 WHERE id=?",(payable['id'],))
        assert customer(7)[1]['billing']['invoice']['status']=='expired'
        assert customer(7,{**receipt,'id':payable['id']})[0]==409
        payable=customer(7,{'action':'invoice','days':1,'gb':1})[1]['invoice']
        assert customer(7,{**receipt,'id':payable['id']})[1]['invoice']['status']=='pending'
        direct_params={'action':'billing_receipt','id':payable['id']}
        assert app(direct_params)[0]==404 and catalog(direct_params)[0]==200
        assert catalog({**direct_params,'action':'billing_reject','reason':'پرداخت پیدا نمی‌شود.'})[0]==200
        assert customer(7)[1]['billing']['invoice']['rejection_reason']=='پرداخت پیدا نمی‌شود.'
        assert all(b'1234567812345678' not in f.read_bytes() for f in base.glob('test.sqlite3*'))
        # Mixed history retains rejected invoices, old rows, and recorded legacy quotes.
        hist=customer(7)[1]['billing']['history']
        assert len({r['id'] for r in hist})==len(hist)
        paid_history=next(r for r in hist if r['id']==payable['id'])
        assert paid_history['rejection_reason']=='پرداخت پیدا نمی‌شود.'
        assert all(set(r)=={'id','status','created_at','days','gb','total_toman','rejection_reason'} for r in hist)
        with panel.db() as c:
            sub=c.execute("SELECT id FROM ava_subscriptions WHERE user_id=7").fetchone()[0]
            inserted=[]
            for _ in range(42):
                inserted.append(c.execute("INSERT INTO ava_renewals(sub_id,status,requested_at) VALUES(?,'rejected','2020-12-01 10:11:12')",(sub,)).lastrowid)
            old_id='legacy-'+str(inserted[-1])
        def history(before=None, ident=7, bearer=None):
            path=subs.CUSTOMER+('?history_before='+before if before is not None else '')
            return request(path,token=bearer if bearer is not None else tokens[ident])
        first=history()[1]['billing']
        assert len(first['history'])==20 and first['next_before']
        old=next(r for r in first['history'] if r['id']==old_id)
        assert old['created_at']=='2020-12-01T10:11:12+00:00'
        assert (old['days'],old['gb'],old['total_toman'],old['rejection_reason'])==(None,None,None,None)
        assert history('invalid')[0]==400
        assert history(first['next_before'],ident=8)[0]==400
        assert request(subs.CUSTOMER+'?history_before='+first['next_before']+'&history_before=a',token=tokens[7])[0]==400
        all_history=[];cursor=None
        while True:
            page=history(cursor)[1]['billing']
            assert len(page['history'])<=20
            all_history.extend(page['history'])
            cursor=page['next_before']
            if cursor is None:
                break
        assert [r['id'] for r in all_history if r['created_at']=='2020-12-01T10:11:12+00:00']==[
            'legacy-'+str(i) for i in reversed(inserted)]
        assert len(all_history)==42+len(hist)==len({r['id'] for r in all_history})
        rotated=catalog({'action':'rotate','id':sub})[1]['path'].split('/')[-1]
        assert history(first['next_before'])[0]==404
        assert history(first['next_before'],bearer=rotated)[1]['billing']['history']==all_history[20:40]
        assert history(bearer=rotated)[1]['billing']==first
        assert b'1234567812345678' not in json.dumps(all_history).encode()
        # Top-up receipt uses the central owner's card, not the representative's renewal card.
        rep_topups=subs.MANAGER_PORTAL+'?topups=1'
        owner_topups=subs.MANAGER_WALLETS+'?topups=1'
        assert request(rep_topups,session=manager)[1]['topups']['holder']=='Direct fixture'
        assert request(owner_topups,session=manager)[0]==403
        assert request(owner_topups,session=root_session)[1]['topups']['card'] is None
        image=base64.b64decode(JPEG)
        app1=b'Exif'+b'x'*4000
        large=base64.b64encode(image[:2]+b'\xff\xe1'+(len(app1)+2).to_bytes(2,'big')+app1+image[2:]).decode()
        submit={'action':'topup_submit','amount':42000,'image':large}
        assert len(json.dumps(submit))>4096
        assert request(subs.MANAGER_PORTAL,{'action':'topup_submit','amount':42000,'image':JPEG})[0]==401
        assert request(subs.MANAGER_PORTAL,{**submit,'image':JPEG},session=manager,csrf='https://invalid.local')[0]==403
        assert app({**submit,'image':JPEG,'amount':0})[0]==400
        assert app({**submit,'image':'PHN2Zy8+'})[0]==400
        before=app()[1]['wallet']['balance']
        status,queued,_=app(submit)
        assert status==200 and queued['status']=='pending'
        assert app({**submit,'image':JPEG})[1]==queued # same normalized image, identical request
        assert app({**submit,'amount':43000})[0]==409
        assert app(submit,session=other)[0]==409 # prevents replay into another wallet
        assert app()[1]['wallet']['balance']==before
        receipt_action={'action':'topup_receipt','id':queued['id']}
        assert app(receipt_action)[0]==400
        assert request(subs.MANAGER_WALLETS,receipt_action,manager)[0]==403
        assert central(receipt_action)[0]==200
        assert b'Exif' not in base64.b64decode(central(receipt_action)[1]['image'])
        rep_rows=request(rep_topups,session=manager)[1]['topups']['requests']
        assert len(rep_rows)==1 and rep_rows[0]['has_receipt'] and 'username' not in rep_rows[0]
        assert not request(rep_topups,session=other)[1]['topups']['requests']
        row=request(owner_topups,session=root_session)[1]['topups']['requests'][0]
        assert row['username']=='admin100' and row['status']=='pending'
        approve={'action':'topup_approve','id':queued['id']}
        root_admin['role']['is_owner']=False
        assert central(approve)[0]==409
        root_admin['role']['is_owner']=True
        admins[100]['status']='disabled'
        assert central(approve)[0]==409
        admins[100]['status']='active'
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(lambda _:central(approve),range(2)))
        assert [x[0] for x in outcomes]==[200,200]
        assert all(x[1]['status']=='approved' for x in outcomes)
        assert app()[1]['wallet']['balance']==before+42000
        assert app(submit)[1]=={'id':queued['id'],'status':'approved'}
        # New valid-coded synthetic JPEG by changing a quantization table value.
        i=image.index(b'\xff\xdb')+5
        second=base64.b64encode(image[:i]+bytes([image[i]+1])+image[i+1:]).decode()
        next_req=app({**submit,'image':second})[1]
        assert next_req['status']=='pending' and next_req['id']!=queued['id']
        reject={'action':'topup_reject','id':next_req['id'],'reason':'  '}
        assert central(reject)[0]==400
        assert central({**reject,'reason':'رسید با واریز تطابق ندارد.'})[1]['status']=='rejected'
        assert central({'action':'topup_approve','id':next_req['id']})[0]==409
        secret_photo=base64.b64decode(central(receipt_action)[1]['image'])
        for f in base.glob('test.sqlite3*'):
            assert secret_photo not in f.read_bytes()
        rows=request(rep_topups,session=manager)[1]['topups']['requests']
        assert next(r for r in rows if r['id']==next_req['id'])['reason']=='رسید با واریز تطابق ندارد.'
        assert app()[1]['wallet']['balance']==before+42000
        with panel.db() as c:
            assert c.execute("SELECT COUNT(*) FROM ava_wallet_entries WHERE reference=? AND kind='credit'",
                             ('ava-topup:'+queued['id'],)).fetchone()[0]==1
        # External mode is live on an existing session, central-only, and never settles a wallet.
        from copy import deepcopy
        for number in (91,92):
            users[number]={**deepcopy(users[1]),'id':number,'username':f'external{number}',
                           'admin':{'id':300,'username':'admin300'}}
        admin_endpoint=subs.MANAGER_WALLETS+'?external=1'
        rep_endpoint=subs.MANAGER_PORTAL+'?external=1'
        ext_mode={'action':'configure_mode','id':300,'username':'admin300',
                  'mode':'external','expected_mode':'wallet'}
        restore={**ext_mode,'mode':'wallet','expected_mode':'external'}
        assert central({**ext_mode,'id':999,'username':'owner'})[0]==400
        assert request(subs.MANAGER_WALLETS,ext_mode,session=manager)[0]==403
        assert request(admin_endpoint,session=manager)[0]==403
        assert request(subs.MANAGER_WALLETS,ext_mode,session=root_session,csrf='https://invalid.local')[0]==403
        # A paid customer receipt already in-flight cannot be stranded by a mode change.
        with panel.db() as c:
            sub=c.execute('SELECT id FROM ava_subscriptions LIMIT 1').fetchone()[0]
            c.execute("""INSERT INTO ava_billing_invoices
               (id,sub_id,provider,owner,direct,days,gb,total,charge,rate_gb,rate_day,state,expires)
               VALUES('ext-open-fixture',?,?,300,0,1,1,1,1,0,0,'awaiting_receipt',9999999999)""",(sub,PROVIDER))
        assert central(ext_mode)[0]==409
        with panel.db() as c:
            c.execute("DELETE FROM ava_billing_invoices WHERE id='ext-open-fixture'")
        assert central(ext_mode)[1]=={'mode':'external'}
        admins[300]['role']['permissions']['users'].pop('update')
        code,_,extsession=request(subs.MANAGER_LOGIN,{'key':KEYS[300]})
        assert code==200 and extsession
        assert app(session=extsession)[1]=={'mode':'external','renewals':[],'next_before':None,'wallet':None}
        ext_users=request(subs.MANAGER_USERS,session=extsession)[1]
        assert ext_users['mode']=='external' and {r['id'] for r in ext_users['items']}=={91,92}
        assert not any(u['can_reduce'] for u in ext_users['items'])
        for body in (actions(91),{'action':'reject','id':91},sale,
                     {'action':'quote_adjust','id':91,'days':1,'gb':1,'direction':'remove'},
                     {'action':'apply_adjust','id':91,'days':1,'gb':1,'direction':'add','nonce':'a'*18,'anchor':1,'check':'f'*64},
                     {'action':'billing_card','card':'1234567812345678','holder':'fixture'},
                     {'action':'topup_submit','amount':42000,'image':JPEG},submit):
            assert app(body,extsession)[0]==403,body['action']
        assert request(rep_topups,session=extsession)[0]==403
        assert central({**credit,'username':'admin300','reference':'external-credit-1'})[0]==403
        with panel.db() as c:
            ledger=list(c.execute('SELECT * FROM ava_wallet_entries'))
        base_writes=len(writes)
        original=dict(users[91])
        add={'action':'request_increase','id':91,'days':2,'gb':3,'nonce':'external-add-fixture-91'}
        assert app(add,other)[0]==403
        assert app({**add,'id':2},extsession)[0]==404
        assert app({**add,'gb':-1},extsession)[0]==400
        assert app({**add,'direction':'remove'},extsession)[0]==400
        queued=app(add,extsession)[1]
        assert queued['state']=='pending' and users[91]==original and len(writes)==base_writes
        reqid=queued['id']
        assert app(add,extsession)[1]['id']==reqid
        assert app({**add,'nonce':'external-duplicate-91'},extsession)[0]==409
        assert central(restore)[0]==409
        assert request(rep_endpoint,session=extsession)[1]['requests'][0]['id']==reqid
        assert request(rep_endpoint,session=other)[0]==403
        assert request(admin_endpoint,session=root_session)[1]['requests'][0]['representative']=='admin300'
        approve={'action':'external_approve','id':reqid}
        assert request(subs.MANAGER_WALLETS,approve,session=extsession)[0]==403
        users[91]['admin']={'id':200,'username':'admin200'}
        assert request(rep_endpoint,session=extsession)[1]['requests']==[]
        assert central(approve)[0]==409 and len(writes)==base_writes
        users[91]['admin']=original['admin']
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(lambda _:central(approve),range(2)))
        assert all(result[0]==200 and result[1]['state']=='approved' for result in outcomes)
        assert len(writes)==base_writes+1 and writes[-1][:2]==(None,91)
        assert users[91]['data_limit']==original['data_limit']+3*GIB
        assert users[91]['expire'][:10]==(max(datetime.fromisoformat(original['expire']), NOW)+timedelta(days=2)).date().isoformat()
        candidate={**add,'id':92,'nonce':'external-uncertain-092'}
        ident=app(candidate,extsession)[1]['id']
        failure[92]='applied'
        assert central({**approve,'id':ident})[0]==502
        assert central({**approve,'id':ident})[0]==409
        assert request(admin_endpoint,session=root_session)[1]['requests'][0]['state']=='review'
        assert central({'action':'external_not_applied','id':ident})[0]==409
        assert central({'action':'external_verify','id':ident})[1]['state']=='approved'
        reject_id=app({**candidate,'nonce':'external-reject-0092'},extsession)[1]['id']
        assert central({'action':'external_reject','id':reject_id})[1]['state']=='rejected'
        assert len(writes)==base_writes+2
        with panel.db() as c:
            assert list(c.execute('SELECT * FROM ava_wallet_entries'))==ledger
        assert central(restore)[1]=={'mode':'wallet'}
        assert request(subs.MANAGER_LOGIN,{'key':KEYS[300]})[0]==403  # wallet needs own-write
        print('External approval mode: role and CSRF isolation, read-only key, live ownership, idempotency, review and zero ledger writes passed')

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
