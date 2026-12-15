#!/usr/bin/env python3
"""Exercise customer HTTPS routes, renewal approval, revocation and log redaction."""
import contextlib
from datetime import datetime, timedelta, timezone
import http.client
import io
import json
from pathlib import Path
from hashlib import sha256
import runpy
import ssl
import subprocess
import tempfile
from queue import Queue
from threading import Event
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

fixture=runpy.run_path(str(Path(__file__).with_name('check-panel-auth-policy.py')))
panel=fixture['panel']
import ava_service
import ava_subscriptions as subs

origin='https://panel.test:8765'
provider='https://pg.example.com'
secret='test-only-synthetic-api-key'
now=datetime.now(timezone.utc).replace(microsecond=0)
users={i:{"id":i,"username":f"user{i}","created_at":now.isoformat(),
          "status":"active","expire":(now+timedelta(days=10)).isoformat(),
          "used_traffic":12,"data_limit":100,"lifetime_used_traffic":24,"online_at":now.isoformat(),"subscription_url":f"https://sub.example.com/{i}",
          "admin":{"id":100,"username":"remote-owner","discord_webhook":"synthetic-private-webhook"}} for i in (1,2)}
applied=[]
blocked=set()
directory_reads=[]

def upstream(url,method='GET',data=None,key=None,max_bytes=0):
    if url.startswith(provider):
        assert key==secret
    if url.startswith(provider+'/api/admins?'):
        assert method=='GET'
        if 'admins' in blocked:
            raise subs.Failure(502, "Provider rejected the request", upstream_status=403)
        query=parse_qs(urlsplit(url).query)
        assert query['limit']==['25'] and query['sort']==['username']
        offset=int(query['offset'][0])
        admins=[dict(username=f'remote-admin-{index}',status='active',discord_webhook='synthetic-private-webhook',
            permission_overrides={'secret':secret}) for index in range(26)]
        return json.dumps({'admins':admins[offset:offset+25],'total':len(admins)}).encode()
    if url.startswith(provider+'/api/users?'):
        assert method=='GET'
        directory_reads.append(url)
        if 'users_unavailable' in blocked:
            raise subs.Failure(502, "Provider unavailable")
        if 'users_incomplete' in blocked and 'offset=25' in url:
            return b'{"users":[],"total":28}'
        if 'users' in blocked:
            raise subs.Failure(502, "Provider rejected the request", upstream_status=401)
        query=parse_qs(urlsplit(url).query)
        data=list(users.values())
        if 'username' in query: data=[entry for entry in data if entry['username']==query['username'][0]]
        if 'status' in query: data=[entry for entry in data if entry['status']==query['status'][0]]
        order=query.get('sort',['username'])[0]
        field=order.lstrip('-')
        assert field in ('username','expire','used_traffic')
        data.sort(key=lambda entry:(entry[field],entry['id']),reverse=order.startswith('-'))
        offset=int(query.get('offset',[0])[0]); limit=int(query.get('limit',[25])[0])
        return json.dumps({'users':data[offset:offset+limit],'total':len(data)}).encode()
    if url.startswith(provider+'/api/user/by-id/'):
        user=users.get(int(url.rsplit('/',1)[1]))
        if user is None:
            raise subs.Failure(502, 'Missing account', upstream_status=404)
        if method=='PUT':
            assert list(data)==['expire']
            applied.append(user['id'])
            user.update(data)
        return json.dumps(user).encode()
    if url.startswith('https://sub.example.com/'):
        assert key is None and method=='GET'
        if url.endswith('/1') and 'retired_subscription_1' in blocked:
            raise subs.Failure(502, "Provider rejected the old subscription", upstream_status=404)
        return f"vless://fixture-for-{url.rsplit('/',1)[1]}@example.com:443#test".encode()
    raise AssertionError('unexpected upstream destination')

def main():
    with tempfile.TemporaryDirectory() as root,contextlib.ExitStack() as stack:
        base=Path(root)
        for k,v in {'BASE':base,'DB':base/'test.sqlite3','PANEL_TLS_DIR':base,'SESSIONS':{}}.items():
            stack.enter_context(patch.object(panel,k,v))
        stack.enter_context(patch.object(panel,'server_rows',return_value=[{'id':'test-node'}]))
        stack.enter_context(patch.object(ava_service,'_probe',return_value='connected'))
        stack.enter_context(patch.object(subs,'_https',side_effect=upstream))
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
            '-subj','/CN=panel.test','-keyout',str(base/'privkey.pem'),'-out',str(base/'fullchain.pem')],
            check=True,capture_output=True)
        with panel.db() as c:
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('admin','admin','admin-fixture')")
            c.execute("INSERT INTO accounts(name,role,digest) VALUES('viewer','viewer','viewer-fixture')")
        user=panel._new_session('admin','admin')
        viewer=panel._new_session('viewer','viewer')
        ctx=ssl.create_default_context(cafile=str(base/'fullchain.pem'));ctx.check_hostname=False
        wake=Event()
        stopped=Event()
        sleeps=Queue()
        original_loop=subs.AvaSubscriptions.sync_loop

        class StopWorker(Exception):
            pass

        def test_worker(instance, is_central):
            def wait(delay):
                sleeps.put(delay)
                if not wake.wait(10) or stopped.is_set():
                    raise StopWorker()
                wake.clear()
            try:
                original_loop(instance,is_central,wait=wait)
            except StopWorker:
                pass

        def background_cycle(expected_delay):
            wake.set()
            assert sleeps.get(timeout=5)==expected_delay

        def stop_worker():
            stopped.set()
            wake.set()

        stack.callback(stop_worker)
        stack.enter_context(patch.object(subs.AvaSubscriptions,'sync_loop',test_worker))
        logs=io.StringIO()
        with contextlib.redirect_stderr(logs),fixture['running_panel'](https='0',ava_sync=True) as port:
            def request(path,payload=None,*,session=None,token=None,tls=True,request_origin=origin):
                c=http.client.HTTPSConnection('127.0.0.1',port,context=ctx,timeout=4) if tls else http.client.HTTPConnection('127.0.0.1',port,timeout=4)
                headers={'Host':'panel.test:8765','Origin':request_origin,'Connection':'close','Content-Type':'application/json'}
                if session:headers['Cookie']='tunnelmgr_session='+session
                if token:headers['Authorization']='Bearer '+token
                try:
                    c.request('POST' if payload is not None else 'GET',path,json.dumps(payload) if payload is not None else None,headers)
                    resp=c.getresponse();body=resp.read()
                    assert resp.getheader('Cache-Control')=='no-store'
                    return resp.status,json.loads(body) if resp.getheader('Content-Type','').startswith('application/json') else body
                finally:c.close()
            assert sleeps.get(timeout=5)==subs.SYNC_INTERVAL
            directory=lambda kind: subs.DIRECTORY+'/'+kind
            assert request(directory('users'),session=user)==(200,{'state':'unconfigured','items':[],'next_offset':None})
            for kind in ('users','admins'):
                assert request(directory(kind))[0]==403
                assert request(directory(kind),session=viewer)[0]==403
                assert request(directory(kind),session=user,tls=False)[0]==403
                assert request(directory(kind)+'?offset=2&offset=8',session=user)[0]==400
            assert request('/api/v1/settings/ava-service/pasarguard',{'action':'set','panel_url':provider,'key':secret},session=user)[0]==200
            attempts=len(directory_reads)
            assert request(directory('users'),session=user)==(200,{'state':'syncing','items':[],'next_offset':None})
            assert len(directory_reads)==attempts
            code, listing=request(directory('admins'),session=user)
            assert code==200 and len(listing['items'])==25 and listing['next_offset']==25
            assert listing['items'][0]=={'username':'remote-admin-0','status':'active'}
            assert request(directory('admins')+'?offset=25',session=user)==(200,{'state':'connected',
                'items':[{'username':'remote-admin-25','status':'active'}],'total':26,'next_offset':None})
            with panel.db() as c:
                assert [row['name'] for row in c.execute('SELECT name FROM accounts ORDER BY name')]==['admin','viewer']
            for kind in ('admins',):
                blocked.add(kind)
                assert request(directory(kind),session=user)==(200,{'state':'forbidden','items':[],'next_offset':None})
                blocked.remove(kind)
            assert request(subs.ADMIN,{'action':'issue'},session=viewer)[0]==403
            one_status,one=request(subs.ADMIN,{'action':'issue','username':'user1'},session=user)
            assert one_status==200 and len(one['issued'])==1 and one['next_offset'] is None
            first=one['issued'][0]
            assert first['username']=='user1'
            assert request(subs.ADMIN,{'action':'issue','username':'unknown'},session=user)[0]==404
            code,issued=request(subs.ADMIN,{'action':'issue'},session=user)
            assert code==200 and len(issued['issued'])==1
            other=issued['issued'][0]
            assert other['username']=='user2'
            a,b=[row['path'].rsplit('/',1)[1] for row in (first,other)]
            assert a!=b
            assert request(subs.ADMIN,{'action':'issue'},session=user)[1]['issued']==[]
            background_cycle(subs.SYNC_INTERVAL)
            attempts=len(directory_reads)
            code, listing=request(directory('users'),session=user)
            assert listing.pop('stale') is False and listing.pop('synced_at')
            assert code==200 and listing=={'state':'connected','items':[
                {'username':'user1','status':'active','operator':'remote-owner','id':1,
                 'used_bytes':12,'limit_bytes':100,'total_bytes':24,'last_activity':now.isoformat(),
                 'expires_at':(now+timedelta(days=10)).isoformat()},
                {'username':'user2','status':'active','operator':'remote-owner','id':2,
                 'used_bytes':12,'limit_bytes':100,'total_bytes':24,'last_activity':now.isoformat(),
                 'expires_at':(now+timedelta(days=10)).isoformat()},
            ],'total':2,'next_offset':None}
            assert len(directory_reads)==attempts
            assert request(first['path'],tls=False)[0]==403
            assert request(first['path'])[1]==b'vless://fixture-for-1@example.com:443#test'
            # Rotating the provider URL does not rotate what existing Ava customers saved.
            # The next fetch follows the new URL, without waiting for a directory sweep.
            original_provider_url=users[1]['subscription_url']
            try:
                blocked.add('retired_subscription_1')
                users[1]['subscription_url']='https://sub.example.com/rotated-1'
                assert request(first['path'])==(200,b'vless://fixture-for-rotated-1@example.com:443#test')
                assert request(subs.ADMIN,{'action':'reveal','id':1},session=user)==(200,{'path':first['path']})
                background_cycle(subs.SYNC_INTERVAL)
                assert request(first['path'])[1]==b'vless://fixture-for-rotated-1@example.com:443#test'
                assert request(other['path'])[1]==b'vless://fixture-for-2@example.com:443#test'
            finally:
                users[1]['subscription_url']=original_provider_url
                blocked.discard('retired_subscription_1')
            assert request(subs.CUSTOMER)[0]==404
            assert request(subs.CUSTOMER)[0]==404
            assert request(subs.CUSTOMER,token=a)[1]['used_bytes']==12
            assert request(subs.CUSTOMER,token=a)[1]['username']=='user1'
            assert request(subs.CUSTOMER,token=b)[1]['username']=='user2'
            request(subs.CUSTOMER,{'action':'request'},token=a)
            request(subs.CUSTOMER,{'action':'request'},token=a)
            assert request(subs.CUSTOMER,token=b)[1]['renewal'] is None
            pending=request(subs.ADMIN,session=user)[1]['renewals']
            assert len(pending)==1 and pending[0]['status']=='pending' and not applied
            approval={'action':'approve','id':pending[0]['id'],'days':30}
            assert request(subs.ADMIN,approval,token=a)[0]==403
            assert request(subs.ADMIN,approval,session=user)[1]['status']=='approved'
            assert request(subs.ADMIN,approval,session=user)[0]==409
            assert applied==[1]
            assert users[1]['data_limit']==100 and users[1]['used_traffic']==12
            assert users[1]['expire']==(now+timedelta(days=40)).isoformat()
            assert request(first['path'])[0]==200
            assert request(subs.ADMIN,{'action':'revoke','id':first['id']},session=user)[0]==200
            assert request(first['path'])[0]==404
            assert request(subs.CUSTOMER,token=a)[0]==404
            assert request(other['path'])[0]==200
            assert request(subs.ADMIN,{'action':'issue'},session=user)[1]['issued']==[]
            replacement=request(subs.ADMIN,{'action':'rotate','id':first['id']},session=user)[1]['path']
            assert replacement!=first['path'] and request(replacement)[0]==200

            # A v2-era link had a digest but no decryptable copy. Never revoke it on import.
            for index in range(3,29):
                users[index]={**users[2],'id':index,'username':f'user{index}'}
            legacy_token='L'*43
            with panel.db() as c:
                c.execute("INSERT INTO ava_subscriptions(provider,user_id,username,created_at,token_hash) VALUES(?,?,?,?,?)",
                          (provider,3,'user3',now.isoformat(),sha256(legacy_token.encode()).hexdigest()))
                c.execute("INSERT INTO ava_subscriptions(provider,user_id,username,created_at,token_hash) VALUES(?,?,?,?,NULL)",
                          (provider,4,'user4',now.isoformat()))
            assert request(subs.ADMIN,{'action':'import','offset':0},session=user)[0]==400
            # Reading the directory is query-only; the worker creates new links independently.
            assert request(directory('users'),session=user)[0]==200
            assert request(subs.ADMIN,{'action':'reveal','id':5},session=user)[0]==404
            background_cycle(subs.SYNC_INTERVAL)
            with panel.db() as c:
                assert c.execute("SELECT COUNT(*) FROM ava_subscriptions").fetchone()[0]==28
                assert c.execute("SELECT COUNT(*) FROM ava_subscription_links").fetchone()[0]==26
            action={'action':'reveal','id':5}
            assert request(subs.ADMIN,action,session=viewer)[0]==403
            assert request(subs.ADMIN,action,session=user,tls=False)[0]==403
            code, item=request(subs.ADMIN,action,session=user)
            assert code==200 and set(item)=={'path'}
            imported_token=item['path'].rsplit('/',1)[1]
            assert request(subs.ADMIN,action,session=user)==(200,item)
            # The cache is atomic; only the customer account API needs a live read.
            updated_expire=(now+timedelta(days=20)).isoformat()
            users[5].update(used_traffic=78,data_limit=150,expire=updated_expire)
            del users[6]
            users[29]={**users[5],'id':29,'username':'user29'}
            added={'action':'reveal','id':29}
            assert request(subs.ADMIN,added,session=user)[0]==404
            previous=request(directory('users'),session=user)[1]
            assert 6 in {row['id'] for row in previous['items']}
            for issue,delay in (('users_unavailable',120),('users_incomplete',240)):
                blocked.add(issue)
                try:
                    background_cycle(delay)
                    cached=request(directory('users'),session=user)[1]
                    assert cached['stale'] and cached['items']==previous['items'] and cached['synced_at']==previous['synced_at']
                finally:blocked.remove(issue)
            background_cycle(subs.SYNC_INTERVAL)
            attempts=len(directory_reads)
            changed=request(directory('users'),session=user)[1]
            assert len(directory_reads)==attempts and not changed['stale']
            assert changed['total']==28 and 6 not in {row['id'] for row in changed['items']}
            row=next(row for row in changed['items'] if row['id']==5)
            assert (row['used_bytes'],row['limit_bytes'],row['expires_at'])==(78,150,updated_expire)
            assert request(subs.CUSTOMER,token=imported_token)[1]['used_bytes']==78
            assert request(subs.ADMIN,{**action,'id':6},session=user)[0]==404
            blocked.add('users')
            try:
                background_cycle(subs.SYNC_INTERVAL*2)
                assert request(directory('users'),session=user)[1]['state']=='forbidden'
            finally:
                blocked.remove('users')
            background_cycle(subs.SYNC_INTERVAL)
            new_link=request(subs.ADMIN,added,session=user)
            assert new_link[0]==200 and new_link[1]!=item
            background_cycle(subs.SYNC_INTERVAL)
            assert request(subs.ADMIN,added,session=user)==new_link
            assert request(subs.ADMIN,action,session=user)==(200,item)
            assert request(subs.ADMIN,{**action,'id':3},session=user)[0]==409
            with panel.db() as c:
                value=c.execute("SELECT token_hash FROM ava_subscriptions WHERE provider=? AND user_id=3",(provider,)).fetchone()[0]
                assert value==sha256(legacy_token.encode()).hexdigest()
            assert request(subs.ADMIN,{**action,'id':4},session=user)[0]==410
            assert request(subs.ADMIN,{**action,'id':1},session=user)==(200,{'path':replacement})
            assert imported_token not in json.dumps(request(directory('users'),session=user)[1])
            # Global ordering must happen before the page boundary, in either direction.
            sort_base=list(users.values())
            assert len(sort_base)>25
            target=sort_base[-1]
            target['username']='zz-search-fixture_42'
            for index, entry in enumerate(sort_base):
                # Distinct primary keys make reversal and page-boundary comparisons exact.
                entry.update(used_traffic=(index*13)%len(sort_base),
                             expire=(now+timedelta(days=(index*17)%len(sort_base))).isoformat(),
                             status=subs.DIRECTORY_STATUSES[(index*7)%len(subs.DIRECTORY_STATUSES)])
            background_cycle(subs.SYNC_INTERVAL)
            attempts=len(directory_reads)
            # Sorting and pagination are local even when a provider disappears.
            keys={'username':'username','expire':'expire','usage':'used_traffic'}
            for sort in (*keys,'status'):
                for direction in ('asc','desc'):
                    desc=direction=='desc'
                    args=f'?sort={sort}&direction={direction}'
                    url=directory('users')+args
                    if sort=='status':
                        groups=reversed(subs.DIRECTORY_STATUSES) if desc else subs.DIRECTORY_STATUSES
                        expected=[row['id'] for status in groups for row in sorted(sort_base,key=lambda row:row['username'])
                                  if row['status']==status]
                    else:
                        expected=[row['id'] for row in sorted(sort_base,key=lambda row:row[keys[sort]],reverse=desc)]
                    code, first_page=request(url,session=user)
                    assert code==200 and first_page['next_offset']==25 and first_page['total']==len(sort_base)
                    code, second_page=request(url+'&offset=25',session=user)
                    assert code==200 and second_page['next_offset'] is None
                    assert [row['id'] for row in first_page['items']+second_page['items']]==expected
                    assert request(url+'&offset=28',session=user)[1]['items']==[]
            search_url = directory('users')+'/search'
            defaults = {'offset':0,'sort':'username','direction':'asc','search':'','status':'all'}
            assert target['id'] not in [row['id'] for row in request(directory('users'),session=user)[1]['items']]
            term='ZZ-SEARCH-FIXTURE_۴۲'
            code, result=request(search_url,{**defaults,'search':term},session=user)
            assert code==200 and result['total']==1 and [r['id'] for r in result['items']]==[target['id']]
            assert result['next_offset'] is None
            expected=sorted(row['id'] for row in sort_base if row['status']=='active')
            filtered=request(search_url,{**defaults,'status':'active'},session=user)[1]
            assert filtered['total']==len(expected)
            assert sorted(row['id'] for row in filtered['items'])==expected
            for needle in ('%','not-found-fixture'):
                assert request(search_url,{**defaults,'search':needle},session=user)[1]['total']==0
            literal=request(search_url,{**defaults,'search':'fixture_'},session=user)[1]
            assert [r['id'] for r in literal['items']]==[target['id']]
            assert request(search_url,{**defaults,'offset':25},session=user)[1]['total']==len(sort_base)
            for updates in ({'search':'x'*256},{'search':['fixture']},{'status':'bad'},{'offset':True},{'unknown':0}):
                assert request(search_url,{**defaults,**updates},session=user)[0]==400
            assert request(search_url,defaults,session=viewer)[0]==403
            assert request(search_url,defaults,session=user,request_origin='https://other.invalid')[0]==403
            assert request(search_url,defaults,session=user,tls=False)[0]==403
            assert term not in logs.getvalue()
            assert len(directory_reads)==attempts
            reopened_credential=ava_service.PasarGuardCredential(base)
            reopened=subs.AvaSubscriptions(panel.db,reopened_credential,base)
            assert reopened.directory('users',0)['total']==len(sort_base)
            assert len(directory_reads)==attempts
            with patch.object(reopened_credential,'sync_connection',return_value=(provider,'different-synthetic-key',99)):
                assert reopened.directory('users',0)['state']=='syncing'
            for bad_query in ('?sort=other','?sort=used_traffic','?sort=username&sort=status','?direction=sideways',
                              '?direction=asc&direction=desc','?sort=','?sort=status&limit=1'):
                assert request(directory('users')+bad_query,session=user)[0]==400
            assert request(directory('admins')+'?sort=status',session=user)[0]==400
            assert request(directory('users')+'?sort=status',session=viewer)[0]==403
        assert '[redacted]' in logs.getvalue()
        assert all(item not in logs.getvalue() for item in (a,b,secret,imported_token))
        for f in base.glob('test.sqlite3*'):
            assert all(item.encode() not in f.read_bytes() for item in (a,b,secret,imported_token))
    print('Ava links and directory: HTTPS, projected lists, permissions, globally sorted pagination, persisted atomic snapshots, automatic link sync/recovery, role isolation, proxy, approvals, revocation and log redaction passed')

if __name__=='__main__':
    main()
