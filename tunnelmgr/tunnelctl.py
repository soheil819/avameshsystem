Warning: truncated output (original token count: 90857)
Total output lines: 4987

#!/usr/bin/env python3
"""avaTUN API; delegates Backhaul operations to the installed Backhaul manager."""
from __future__ import annotations
import hashlib
import base64, hmac, struct
import argparse, getpass, ipaddress, json, math, os, pathlib, re, secrets, shlex, shutil, sqlite3, subprocess, sys, time
import unicodedata
import tarfile, tempfile
import platform
import zlib
import ssl, socket, urllib.request, urllib.parse, urllib.error, signal
from concurrent.futures import ThreadPoolExecutor
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from topology import mesh_plan
from mesh_routing import routed_mesh_plan, routed_mesh_inventory_plan
from mesh_backend import desired_mesh_profiles, _link_profile_id
from mesh_bgp import peer_protocol_name
from mesh_failover import (MeshEventCoordinator, healthy_mesh_links,
    mesh_graph_connected)
from mesh_inventory import (LINK_POOL_CANDIDATES, MESH_POOL_CANDIDATES,
    choose_private_pool, filter_owned_mesh_resources, managed_mesh_resources)
from mesh_cleanup import delete_mesh_profiles, supports_orphan_route_cleanup
from mesh_version import needs_update as mesh_manager_needs_update
from mesh_status import empty_routed_mesh_status
from mesh_apply_job import MeshApplyJob
from mesh_operation import MeshApplyOperation
from ssh_fallback import SSHFallbackRouter, payload_is_read_only, safe_to_retry_via_jump
from mesh_diagnostics import verification_failures
from forward_mesh import mesh_address_nodes
from forward_algorithms import is_balancing_algorithm
from server_cleanup import orphaned_server_ids, plan_forward_cleanup, server_proxy_forward_ids
import pango_engine
from telegram_miniapp import allowed_role as telegram_miniapp_role, load_config as load_telegram_miniapp_config, verify_init_data

APP_NAME="avatun"
APP_VERSION="gamma.13"
BASE=pathlib.Path(os.environ.get("TUNNELMGR_HOME",str(pathlib.Path.home()/".local/share/tunnelmgr")))
DB=BASE/"state.sqlite3"
GITHUB_DASHBOARD_OWNER="soheil819"
GITHUB_DASHBOARD_REPOSITORY="avameshsystem"
GITHUB_DASHBOARD_CACHE={'expires':0,'value':None}
GITHUB_DASHBOARD_LOCK=threading.Lock()
MANAGER=os.environ.get("BACKHAUL_MANAGER","backhaul-manager")
ID=re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")
SESSIONS={}
PENDING_LOGINS={}
MONITOR_LOCK=threading.Lock();MONITOR_RESOURCES_CONDITION=threading.Condition(MONITOR_LOCK);MONITOR_RESOURCES_REVISION=0;MONITOR_TUNNELS_CONDITION=threading.Condition(MONITOR_LOCK);MONITOR_TUNNELS_REVISION=0;MONITOR_TUNNELS={};MONITOR_SERVERS=[];MONITOR_RESOURCES=[]
GEOIP_CACHE={}
FORWARD_LOCK=threading.Lock()
PROXY_LOCK=threading.RLock()
NATIVE_PAIR_LOCK=threading.RLock()
SPEEDTEST_LOCK=threading.Lock()
ROUTED_MESH_APPLY_LOCK=threading.RLock()
ROUTED_MESH_STATUS_OPERATION=MeshApplyOperation(
    name='routed-mesh-status',phase_prefix='mesh.status')
ROUTED_MESH_PLAN_OPERATION=MeshApplyOperation(
    name='routed-mesh-plan',phase_prefix='mesh.plan')
ROUTED_MESH_DELETE_OPERATION=MeshApplyOperation(
    name='routed-mesh-delete',phase_prefix='mesh.delete')
SHARED_MESH_STATUS_LOCK=threading.Lock()
SHARED_MESH_STATUS={}

def cache_shared_mesh_status(result):
    global MONITOR_TUNNELS_REVISION
    with SHARED_MESH_STATUS_LOCK:
        SHARED_MESH_STATUS.clear();SHARED_MESH_STATUS.update(result)
    with MONITOR_TUNNELS_CONDITION:
        MONITOR_TUNNELS_REVISION+=1
        MONITOR_TUNNELS_CONDITION.notify_all()

def mark_shared_mesh_tunnel_loss(server_ids,reason):
    """Fail closed for cached Mesh links when a base tunnel disappears or drops."""
    affected=set(server_ids)
    if not affected:return
    with SHARED_MESH_STATUS_LOCK:
        current=dict(SHARED_MESH_STATUS)
    if not current.get('links'):return
    links=[];changed=False
    for link in current.get('links',[]):
        if link.get('a') in affected or link.get('b') in affected:
            links.append({**link,'active':False})
            changed=changed or link.get('active') is not False
        else:links.append(link)
    if not changed:return
    nodes=[{**node,'active':False} if node.get('id') in affected else node
           for node in current.get('nodes',[])]
    active_ids={link.get('id') for link in links if link.get('active') is True}
    node_ids={node.get('id') for node in nodes}
    graph_links=[{**link,'up':link.get('active') is True} for link in links]
    status={**current,'nodes':nodes,'links':links,'applied':False,'ready':mesh_graph_connected(node_ids,graph_links,active_ids),
            'active_link_count':len(active_ids),'stale':True,'stale_reason':str(reason)[:200]}
    cache_shared_mesh_status(status)
SERVER_REMOTE_LOCKS={}
SERVER_REMOTE_LOCKS_LOCK=threading.Lock()
SSH_FALLBACK_ROUTER=SSHFallbackRouter()

def publish_monitor_resource(status):
    global MONITOR_RESOURCES,MONITOR_RESOURCES_REVISION
    with MONITOR_RESOURCES_CONDITION:
        existing={item['id']:item for item in MONITOR_RESOURCES}
        existing[status['id']]=status
        MONITOR_RESOURCES=list(existing.values())
        MONITOR_RESOURCES_REVISION+=1
        MONITOR_RESOURCES_CONDITION.notify_all()
ROUTED_MESH_LOCK_WAIT_SECONDS=60
ROUTED_MESH_STATUS_LOCK_WAIT_SECONDS=240
MESH_EVENT_COORDINATOR=None
FIELDS={"listen","peer","secret_file","tun_name","tun_local","tun_remote","tun_mtu","health_port","replace"}

def db():
    BASE.mkdir(parents=True,exist_ok=True,mode=0o700); os.chmod(BASE,0o700)
    class ManagedConnection(sqlite3.Connection):
        def __exit__(self,exc_type,exc,tb):
            try:return super().__exit__(exc_type,exc,tb)
            finally:self.close()
    c=sqlite3.connect(DB,factory=ManagedConnection); c.row_factory=sqlite3.Row
    c.execute("CREATE TABLE IF NOT EXISTS tunnels(id TEXT PRIMARY KEY,kind TEXT NOT NULL,mode TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,metadata TEXT NOT NULL DEFAULT '{}')")
    legacy=c.execute("SELECT id,metadata FROM tunnels WHERE kind LIKE 'backhaul-%'").fetchall()
    for row in legacy:
        metadata=json.loads(row["metadata"] or "{}")
        if "manager" in metadata:metadata["manager"]="Backhaul"
        c.execute("UPDATE tunnels SET kind='backhaul',metadata=? WHERE id=?",(json.dumps(metadata),row["id"]))
    c.execute("CREATE TABLE IF NOT EXISTS accounts(name TEXT PRIMARY KEY,role TEXT NOT NULL,digest TEXT UNIQUE NOT NULL)")
    account_columns={r[1] for r in c.execute("PRAGMA table_info(accounts)")}
    for column,definition in (("totp_secret","TEXT NOT NULL DEFAULT ''"),("totp_pending","TEXT NOT NULL DEFAULT ''"),("totp_pending_at","INTEGER NOT NULL DEFAULT 0"),("totp_enabled","INTEGER NOT NULL DEFAULT 0"),("totp_last_step","INTEGER NOT NULL DEFAULT -1"),("recovery_codes","TEXT NOT NULL DEFAULT '[]'"),("theme_palette","TEXT NOT NULL DEFAULT 'teal'")):
        if column not in account_columns:c.execute(f"ALTER TABLE accounts ADD COLUMN {column} {definition}")
    c.execute("CREATE TABLE IF NOT EXISTS servers(id TEXT PRIMARY KEY,host TEXT NOT NULL,user TEXT NOT NULL,identity TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
    server_columns={r[1] for r in c.execute("PRAGMA table_info(servers)")}
    if "proxy_server_id" not in server_columns:c.execute("ALTER TABLE servers ADD COLUMN proxy_server_id TEXT NOT NULL DEFAULT ''")
    if "proxy_line_id" not in server_columns:c.execute("ALTER TABLE servers ADD COLUMN proxy_line_id TEXT NOT NULL DEFAULT ''")
    if "location" not in server_columns:c.execute("ALTER TABLE servers ADD COLUMN location TEXT NOT NULL DEFAULT 'abroad'")
    if "auto_geoip" not in server_columns:c.execute("ALTER TABLE servers ADD COLUMN auto_geoip INTEGER NOT NULL DEFAULT 1")
    if "geoip_host" not in server_columns:c.execute("ALTER TABLE servers ADD COLUMN geoip_host TEXT NOT NULL DEFAULT ''")
    for column,definition in (("geo_country_code","TEXT"),("geo_country_name","TEXT"),("geo_city","TEXT"),("geo_latitude","REAL"),("geo_longitude","REAL")):
        if column not in server_columns:c.execute(f"ALTER TABLE servers ADD COLUMN {column} {definition}")
    c.execute("CREATE TABLE IF NOT EXISTS port_forwards(id TEXT PRIMARY KEY,config TEXT NOT NULL)")
    c.execute("CREATE TABLE IF NOT EXISTS proxy_lines(id TEXT PRIMARY KEY,metadata TEXT NOT NULL)")
    c.execute("CREATE TABLE IF NOT EXISTS proxy_forwards(id TEXT PRIMARY KEY,config TEXT NOT NULL)")
    c.execute("CREATE TABLE IF NOT EXISTS tunnel_speedtests(id TEXT PRIMARY KEY,result TEXT NOT NULL,checked_at INTEGER NOT NULL)")
    c.execute("CREATE TABLE IF NOT EXISTS traffic_counters(scope TEXT NOT NULL,entity_id TEXT NOT NULL,server_id TEXT NOT NULL,rx_raw INTEGER NOT NULL,tx_raw INTEGER NOT NULL,rx_total INTEGER NOT NULL,tx_total INTEGER NOT NULL,checked_at INTEGER NOT NULL,PRIMARY KEY(scope,entity_id))")
    c.execute("CREATE TABLE IF NOT EXISTS resource_report_settings(server_id TEXT PRIMARY KEY,telegram_enabled INTEGER NOT NULL DEFAULT 1,metrics TEXT NOT NULL DEFAULT '[\"cpu\",\"memory\",\"swap\",\"disk\",\"network\"]')")
    resource_columns={r[1] for r in c.execute("PRAGMA table_info(resource_report_settings)")}
    if "metrics" not in resource_columns:c.execute("ALTER TABLE resource_report_settings ADD COLUMN metrics TEXT NOT NULL DEFAULT '[\"cpu\",\"memory\",\"swap\",\"disk\",\"network\"]'")
    c.execute("INSERT OR IGNORE INTO resource_report_settings(server_id,telegram_enabled) VALUES('local',1)")
    for row in c.execute("SELECT id FROM servers"):
        c.execute("INSERT OR IGNORE INTO resource_report_settings(server_id,telegram_enabled) VALUES(?,1)",(row[0],))
    c.commit(); return c

def resource_report_settings():
    with db() as c:
        c.execute("INSERT OR IGNORE INTO resource_report_settings(server_id,telegram_enabled) VALUES('local',1)")
        for row in c.execute("SELECT id FROM servers"):
            c.execute("INSERT OR IGNORE INTO resource_report_settings(server_id,telegram_enabled) VALUES(?,1)",(row[0],))
        c.commit()
        return {row['server_id']:bool(row['telegram_enabled']) for row in c.execute("SELECT server_id,telegram_enabled FROM resource_report_settings")}

RESOURCE_REPORT_METRICS=('cpu','memory','swap','disk','network')

def normalize_resource_metrics(value):
    if isinstance(value,str):
        try:value=json.loads(value)
        except (TypeError,ValueError):value=[]
    if not isinstance(value,(list,tuple,set)):value=[]
    return [name for name in RESOURCE_REPORT_METRICS if name in {str(item) for item in value}]

def resource_report_metrics():
    with db() as c:
        c.execute("INSERT OR IGNORE INTO resource_report_settings(server_id,telegram_enabled) VALUES('local',1)")
        for row in c.execute("SELECT id FROM servers"):
            c.execute("INSERT OR IGNORE INTO resource_report_settings(server_id,telegram_enabled) VALUES(?,1)",(row[0],))
        c.commit()
        return {row['server_id']:normalize_resource_metrics(row['metrics']) for row in c.execute("SELECT server_id,metrics FROM resource_report_settings")}

def set_resource_report_enabled(server_id,enabled):
    if server_id!='local' and not any(row['id']==server_id for row in server_rows()):
        raise ValueError('سرور پیدا نشد')
    with db() as c:
        c.execute("INSERT INTO resource_report_settings(server_id,telegram_enabled) VALUES(?,?) ON CONFLICT(server_id) DO UPDATE SET telegram_enabled=excluded.telegram_enabled",(server_id,int(bool(enabled))))
        c.commit()
    return bool(enabled)

def set_resource_report_metrics(server_id,metrics):
    if server_id!='local' and not any(row['id']==server_id for row in server_rows()):
        raise ValueError('سرور پیدا نشد')
    selected=normalize_resource_metrics(metrics)
    with db() as c:
        c.execute("INSERT INTO resource_report_settings(server_id,telegram_enabled,metrics) VALUES(?,?,?) ON CONFLICT(server_id) DO UPDATE SET metrics=excluded.metrics",(server_id,1,json.dumps(selected,ensure_ascii=False)))
        c.commit()
    return selected

def account_theme(name):
    with db() as c:
        row=c.execute("SELECT theme_palette FROM accounts WHERE name=?",(name,)).fetchone()
    return (row['theme_palette'] if row and row['theme_palette'] else 'teal')

def set_account_theme(name,palette):
    allowed={'teal','blue','mint','amber','coral','rose','violet','ice'}
    if palette not in allowed:raise ValueError('تم رنگی نامعتبر است')
    with db() as c:
        if not c.execute("UPDATE accounts SET theme_palette=? WHERE name=?",(palette,name)).rowcount:raise ValueError('حساب کاربری پیدا نشد')
        c.commit()
    return palette

def github_update_status():
    path=pathlib.Path('/var/lib/tunnelmgr/github-update.json')
    try:data=json.loads(path.read_text()) if path.is_file() else {}
    except (OSError,ValueError):data={}
    if not data:
        data={'current_version':APP_VERSION,'latest_version':None,'update_available':False,
              'state':'checking','checked_at':None,'error':None}
    data['current_version']=APP_VERSION
    service=subprocess.run(['/usr/bin/systemctl','is-active','tunnelmgr-github-update.service'],capture_output=True,text=True,timeout=5).stdout.strip()
    if service in ('active','activating'):
        data['state']='installing'
    return data

def password_digest(password, salt=None):
    salt=salt or secrets.token_bytes(16)
    digest=hashlib.scrypt(password.encode(),salt=salt,n=2**14,r=8,p=1,dklen=32)
    return salt.hex()+":"+digest.hex()

def verify_password(password, encoded):
    try:
        salt,expected=encoded.split(":",1)
        actual=password_digest(password,bytes.fromhex(salt)).split(":",1)[1]
        return secrets.compare_digest(actual,expected)
    except (ValueError,TypeError):return False

def _mfa_fernet():
    from cryptography.fernet import Fernet
    key_path=BASE/'mfa.key'
    if not key_path.exists() and DB.is_file():
        try:
            with sqlite3.connect(DB.resolve().as_uri()+'?mode=ro',uri=True) as c:
                tables={r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                columns={r[1] for r in c.execute('PRAGMA table_info(accounts)')} if 'accounts' in tables else set()
                if 'totp_enabled' in columns and c.execute('SELECT 1 FROM accounts WHERE totp_enabled=1 LIMIT 1').fetchone():
                    raise RuntimeError(f'{key_path} is missing while MFA is enabled; refusing to create a replacement key')
        except sqlite3.Error as e:
            raise RuntimeError(f'cannot verify MFA state before creating {key_path}') from e
    try:
        fd=os.open(key_path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    except FileExistsError:pass
    else:
        try:
            os.write(fd,Fernet.generate_key());os.fsync(fd)
        finally:os.close(fd)
    os.chmod(key_path,0o600)
    return Fernet(key_path.read_bytes())

def _mfa_seal(secret):return _mfa_fernet().encrypt(secret.encode()).decode()
def _mfa_open(secret):
    if not secret:return ''
    try:return _mfa_fernet().decrypt(secret.encode()).decode()
    except Exception as e:raise ValueError(f'TOTP secret cannot be decrypted; preserve {BASE}/mfa.key') from e

def github_dashboard_token():
    path=BASE/'github-dashboard-token.enc'
    try:return _mfa_open(path.read_text().strip()) if path.is_file() else ''
    except OSError:return ''

def github_dashboard_request(path,token):
    url='https://api.github.com'+path
    request=urllib.request.Request(url,headers={'Accept':'application/vnd.github+json','Authorization':'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'avaTUN-panel'})
    with urllib.request.urlopen(request,timeout=12) as response:return json.loads(response.read())

def github_dashboard_status(force=False):
    token=github_dashboard_token()
    if not token:return {'configured':False,'repository':f'{GITHUB_DASHBOARD_OWNER}/{GITHUB_DASHBOARD_REPOSITORY}','repository_url':f'https://github.com/{GITHUB_DASHBOARD_OWNER}/{GITHUB_DASHBOARD_REPOSITORY}','stars':None,'goals':[],'goal_count':0,'error':None}
    with GITHUB_DASHBOARD_LOCK:
        if not force and GITHUB_DASHBOARD_CACHE['value'] and GITHUB_DASHBOARD_CACHE['expires']>time.time():return dict(GITHUB_DASHBOARD_CACHE['value'])
        repo=f'{GITHUB_DASHBOARD_OWNER}/{GITHUB_DASHBOARD_REPOSITORY}'
        try:
            metadata=github_dashboard_request('/repos/'+repo,token)
            milestones=github_dashboard_request('/repos/'+repo+'/milestones?state=open&per_page=100',token)
            if not isinstance(milestones,list):raise ValueError('GitHub milestones response was invalid')
            goals=[{'title':str(item.get('title') or '')[:160],'description':str(item.get('description') or '')[:400],'open_issues':int(item.get('open_issues') or 0),'closed_issues':int(item.get('closed_issues') or 0),'due_on':item.get('due_on'),'url':item.get('html_url') or f'https://github.com/{repo}/milestones'} for item in milestones[:25] if isinstance(item,dict)]
            result={'configured':True,'repository':repo,'repository_url':metadata.get('html_url') or f'https://github.com/{repo}','stars':int(metadata.get('stargazers_count') or 0),'goals':goals,'goal_count':len(milestones),'error':None}
        except urllib.error.HTTPError as error:
            reason='GitHub توکن را نپذیرفت؛ دسترسی Metadata و Issues روی مخزن را بررسی کن.' if error.code in (401,403,404) else f'GitHub پاسخ HTTP {error.code} داد.'
            result={'configured':True,'repository':repo,'repository_url':f'https://github.com/{repo}','stars':None,'goals':[],'goal_count':0,'error':reason}
        except (OSError,ValueError,TypeError,json.JSONDecodeError) as error:
            result={'configured':True,'repository':repo,'repository_url':f'https://github.com/{repo}','stars':None,'goals':[],'goal_count':0,'error':str(error)[:200]}
        GITHUB_DASHBOARD_CACHE.update({'expires':time.time()+300,'value':result})
        return dict(result)

def save_github_dashboard_token(token):
    token=str(token or '').strip();path=BASE/'github-dashboard-token.enc'
    if not token:
        try:path.unlink()
        except FileNotFoundError:pass
        GITHUB_DASHBOARD_CACHE.update({'expires':0,'value':None})
        return {'configured':False,'repository':f'{GITHUB_DASHBOARD_OWNER}/{GITHUB_DASHBOARD_REPOSITORY}','repository_url':f'https://github.com/{GITHUB_DASHBOARD_OWNER}/{GITHUB_DASHBOARD_REPOSITORY}','stars':None,'goals':[],'goal_count':0,'error':None}
    if len(token)<20 or any(ch.isspace() for ch in token):raise ValueError('توکن GitHub معتبر نیست.')
    repo=f'{GITHUB_DASHBOARD_OWNER}/{GITHUB_DASHBOARD_REPOSITORY}'
    try:
        metadata=github_dashboard_request('/repos/'+repo,token)
        milestones=github_dashboard_request('/repos/'+repo+'/milestones?state=open&per_page=100',token)
        if not isinstance(milestones,list):raise ValueError('GitHub milestones response was invalid')
        goals=[{'title':str(item.get('title') or '')[:160],'description':str(item.get('description') or '')[:400],'open_issues':int(item.get('open_issues') or 0),'closed_issues':int(item.get('closed_issues') or 0),'due_on':item.get('due_on'),'url':item.get('html_url') or f'https://github.com/{repo}/milestones'} for item in milestones[:25] if isinstance(item,dict)]
        result={'configured':True,'repository':repo,'repository_url':metadata.get('html_url') or f'https://github.com/{repo}','stars':int(metadata.get('stargazers_count') or 0),'goals':goals,'goal_count':len(milestones),'error':None}
    except urllib.error.HTTPError as error:
        if error.code in (401,403,404):raise ValueError('GitHub توکن را نپذیرفت؛ دسترسی Metadata و Issues روی مخزن را بررسی کن.') from error
        raise ValueError(f'GitHub پاسخ HTTP {error.code} داد.') from error
    except (OSError,TypeError,json.JSONDecodeError) as error:raise ValueError(str(error)[:200]) from error
    BASE.mkdir(parents=True,exist_ok=True,mode=0o700);os.chmod(BASE,0o700)
    temp=BASE/'github-dashboard-token.enc.tmp'
    fd=os.open(temp,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
    try:
        with os.fdopen(fd,'w') as stream:stream.write(_mfa_seal(token));stream.flush();os.fsync(stream.fileno())
        os.replace(temp,path);os.chmod(path,0o600)
    except Exception:
        try:temp.unlink()
        except OSError:pass
        raise
    GITHUB_DASHBOARD_CACHE.update({'expires':time.time()+300,'value':result})
    return result

def _totp(secret,step):
    key=base64.b32decode(secret.upper()+'='*((8-len(secret)%8)%8))
    digest=hmac.new(key,struct.pack('>Q',step),hashlib.sha1).digest();offset=digest[-1]&15
    return f'{(struct.unpack("!I",digest[offset:offset+4])[0]&0x7fffffff)%1000000:06d}'

def _totp_match(secret,code,last_step=-1,*,now=None):
    raw=str(code).strip()
    if any(not (ch.isdecimal() or ch in ' -') for ch in raw):return None
    digits=''.join(str(unicodedata.digit(ch)) for ch in raw if ch.isdecimal())
    if len(digits)!=6:return None
    step=int((time.time() if now is None else now)//30)
    replayed=False
    for candidate in (step,step-1,step+1):
        if hmac.compare_digest(_totp(secret,candidate),digits):
            if candidate>last_step:return candidate
            replayed=True
    return 'replay' if replayed else None

def _recovery_codes(count=10):
    codes=[]
    for _ in range(count):
        raw=secrets.token_hex(8).upper();codes.append('-'.join(raw[i:i+4] for i in range(0,16,4)))
    return codes,[hashlib.sha256(code.encode()).hexdigest() for code in codes]

def _recovery_consume(codes,value):
    normalized=str(value).strip().upper().replace('-','').replace(' ','')
    if len(normalized)!=16:return None
    digest=hashlib.sha256(('-'.join(normalized[i:i+4] for i in range(0,16,4))).encode()).hexdigest()
    for index,stored in enumerate(codes):
        if hmac.compare_digest(digest,stored):return codes[:index]+codes[index+1:]
    return None

def _qr_svg(uri):
    binary=shutil.which('qrencode')
    if not binary:raise RuntimeError('QR generator is not installed; update the panel installer first')
    result=subprocess.run([binary,'--type=SVG','--output=-'],input=uri,text=True,capture_output=True,timeout=10)
    if result.returncode or not result.stdout.lstrip().startswith('<?xml') and '<svg' not in result.stdout[:500]:raise RuntimeError((result.stderr or 'QR generation failed').strip())
    return base64.b64encode(result.stdout.encode()).decode()

def _new_session(name,role,mfa_verified=True):
    token=secrets.token_urlsafe(32);SESSIONS[token]={'name':name,'role':role,'expires':time.time()+(12*3600 if mfa_verified else 900),'mfa_verified':bool(mfa_verified)}
    return token

def account(args):
    with db() as c:
        if args.action=="list":
            print(json.dumps([dict(x) for x in c.execute("SELECT name,role,totp_enabled FROM accounts ORDER BY name")]))
            return
        if not args.name or not ID.fullmatch(args.name):raise ValueError("invalid account name")
        if args.action=="create" and c.execute("SELECT 1 FROM accounts WHERE name=?",(args.name,)).fetchone():
            raise ValueError(f"account '{args.name}' already exists; use 'account edit {args.name} --role ROLE' or 'account password {args.name}'")
        if args.action=="revoke":
            if not c.execute("DELETE FROM accounts WHERE name=?",(args.name,)).rowcount:raise ValueError("unknown account")
            for key,value in list(SESSIONS.items()):
                if value.get('name')==args.name:SESSIONS.pop(key,None)
            return
        if args.action=="mfa-reset":
            if not c.execute("UPDATE accounts SET totp_secret='',totp_pending='',totp_pending_at=0,totp_enabled=0,totp_last_step=-1,recovery_codes='[]' WHERE name=?",(args.name,)).rowcount:raise ValueError("unknown account")
            for key,value in list(SESSIONS.items()):
                if value.get('name')==args.name:SESSIONS.pop(key,None)
            return
        if args.action=="edit" and not c.execute("SELECT 1 FROM accounts WHERE name=?",(args.name,)).fetchone():
            raise ValueError("unknown account")
        password_requested=args.action=="password" or args.action=="create" or args.set_password or args.password is not None or args.password_stdin
        if args.action=="edit" and args.role is None and not password_requested:
            raise ValueError("no changes requested; use --role ROLE or --set-password")
        password=None
        if password_requested:
            password=args.password or (sys.stdin.readline().rstrip("\r\n") if args.password_stdin else getpass.getpass("New password (12+ characters): "))
            if len(password)<12:raise ValueError("password must contain at least 12 characters")
        if args.action=="password":
            if not c.execute("UPDATE accounts SET digest=? WHERE name=?",(password_digest(password),args.name)).rowcount:raise ValueError("unknown account")
            c.commit()
            print("password updated")
            return
        if args.action=="edit":
            updates=[];values=[]
            if args.role is not None:updates.append("role=?");values.append(args.role)
            if password is not None:updates.append("digest=?");values.append(password_digest(password))
            values.append(args.name)
            c.execute(f"UPDATE accounts SET {', '.join(updates)} WHERE name=?",values)
            c.commit()
            print("account updated")
            return
        try:c.execute("INSERT INTO accounts(name,role,digest) VALUES(?,?,?)",(args.name,args.role or "viewer",password_digest(password)))
        except sqlite3.IntegrityError as e:
            if "accounts.name" in str(e):raise ValueError(f"account '{args.name}' already exists; use 'account edit {args.name} --role ROLE' or 'account password {args.name}'") from None
            raise
        c.commit()
        print("account created")

def rows():
    with db() as c:return [dict(r)|{"metadata":json.loads(r["metadata"])} for r in c.execute("SELECT * FROM tunnels ORDER BY id")]
def find(ident):return next((x for x in rows() if x["id"]==ident),None)

def tunnel_speedtest_rows():
    with db() as c:return {row['id']:json.loads(row['result']) for row in c.execute('SELECT id,result FROM tunnel_speedtests')}

def save_tunnel_speedtest(ident,result):
    with db() as c:c.execute('INSERT INTO tunnel_speedtests(id,result,checked_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET result=excluded.result,checked_at=excluded.checked_at',(ident,json.dumps(result,ensure_ascii=False),int(result.get('checked_at',time.time()))))

def attach_speedtests(items):
    results=tunnel_speedtest_rows()
    return [dict(item,speedtest=results.get(item.get('id'))) for item in items]

def traffic_totals(scope,ident):
    with db() as c:
        row=c.execute('SELECT server_id,rx_total,tx_total,checked_at FROM traffic_counters WHERE scope=? AND entity_id=?',(scope,ident)).fetchone()
    if not row:return None
    return {'server_id':row['server_id'],'received_bytes':row['rx_total'],'sent_bytes':row['tx_total'],'total_bytes':row['rx_total']+row['tx_total'],'checked_at':row['checked_at']}

def record_traffic(scope,ident,server_id,rx_bytes,tx_bytes):
    rx_bytes=max(0,int(rx_bytes));tx_bytes=max(0,int(tx_bytes));now=int(time.time())
    with db() as c:
        row=c.execute('SELECT server_id,rx_raw,tx_raw,rx_total,tx_total FROM traffic_counters WHERE scope=? AND entity_id=?',(scope,ident)).fetchone()
        if row:
            if row['server_id']!=server_id:owner_mismatch=True
            else:owner_mismatch=False
            if owner_mismatch:rx_total=tx_total=None
            else:
                old_rx=int(row['rx_raw']);old_tx=int(row['tx_raw'])
                rx_total=int(row['rx_total'])+(rx_bytes-old_rx if rx_bytes>=old_rx else rx_bytes)
                tx_total=int(row['tx_total'])+(tx_bytes-old_tx if tx_bytes>=old_tx else tx_bytes)
        else:rx_total,tx_total=rx_bytes,tx_bytes
        if not row or not owner_mismatch:
            c.execute('INSERT INTO traffic_counters(scope,entity_id,server_id,rx_raw,tx_raw,rx_total,tx_total,checked_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(scope,entity_id) DO UPDATE SET rx_raw=excluded.rx_raw,tx_raw=excluded.tx_raw,rx_total=excluded.rx_total,tx_total=excluded.tx_total,checked_at=excluded.checked_at',(scope,ident,server_id,rx_bytes,tx_bytes,rx_total,tx_total,now))
        else:rx_total=tx_total=None
    if rx_total is None:return traffic_totals(scope,ident)
    return {'server_id':server_id,'received_bytes':rx_total,'sent_bytes':tx_total,'total_bytes':rx_total+tx_total,'checked_at':now}

def tunnel_counter(item):
    meta=item.get('metadata') or {};transport=meta.get('transport')
    if transport in ('ipsec-ikev2','ipsec-esp-udp','esp'):
        result=privileged({'op':'ipsec-stats','id':item['id'],'local':meta.get('outer_local'),'peer':meta.get('outer_peer')})
    else:
        interface=meta.get('tun_name') or meta.get('interface')
        if not isinstance(interface,str) or not interface:return None
        result=privileged({'op':'interface-stats','id':item['id'],'interface':interface})
    if result.get('error') or result.get('available') is False:return None
    try:return {'rx_bytes':max(0,int(result['rx_bytes'])),'tx_bytes':max(0,int(result['tx_bytes']))}
    except (KeyError,TypeError,ValueError):return None

def update_tunnel_traffic(local_items,remote_statuses):
    endpoints={}
    for item in local_items:
        raw=item.get('traffic_raw')
        if raw:endpoints.setdefault(item['id'],{})['local']=raw
    for status in remote_statuses:
        if status.get('reachable') is not True:continue
        for item in status.get('tunnels',[]):
            raw=item.get('traffic_raw')
            if isinstance(raw,dict) and not raw.get('error') and raw.get('available') is not False:
                try:endpoints.setdefault(item['id'],{})[status['id']]={'rx_bytes':max(0,int(raw['rx_bytes'])),'tx_bytes':max(0,int(raw['tx_bytes']))}
                except (KeyError,TypeError,ValueError):pass
    for ident,sources in endpoints.items():
        previous=traffic_totals('tunnel',ident)
        owner=previous.get('server_id') if previous else ('local' if 'local' in sources else sorted(sources)[0])
        raw=sources.get(owner)
        if raw:record_traffic('tunnel',ident,owner,raw['rx_bytes'],raw['tx_bytes'])

def update_forward_traffic(server_id,raw_forwards):
    if not isinstance(raw_forwards,dict):return
    for ident,raw in raw_forwards.items():
        if not ID.fullmatch(str(ident)) or not isinstance(raw,dict):continue
        try:record_traffic('forward:'+server_id,str(ident),server_id,raw['bytes_in'],raw['bytes_out'])
        except (KeyError,TypeError,ValueError):continue

def attach_forward_traffic(items):
    return [dict(item,traffic=traffic_totals('forward:'+str(item.get('server_id') or 'local'),item['id'])) for item in items]

def erspan_health(item):
    checked=int(time.time())
    try:
        config=tunnel_config(item['id']);mirror=config.get('mirror_interface')
        if not mirror:return {'state':'monitor-only','reachable':None,'checked_at':checked,'probe_error':'no mirror source is configured'}
        peer=item.get('metadata',{}).get('outer_peer')
        server=next((s for s in server_rows() if s.get('host','').strip('[]')==str(peer)),None)
        if not server:return {'state':'monitor-only','reachable':None,'checked_at':checked,'probe_error':'peer server is not registered'}
        remote=server_remote(server,{'op':'config','id':item['id']})
        receiver=remote.get('interface')
        if not receiver:return {'state':'down','reachable':False,'checked_at':checked,'probe_error':'peer ERSPAN interface is missing'}
        before=server_remote(server,{'op':'interface-stats','id':item['id'],'interface':receiver})
        sent=privileged({'op':'send-erspan-probe','id':item['id'],'interface':mirror})
        if not sent.get('ok'):raise RuntimeError(sent.get('error','could not send ERSPAN probe frame'))
        after=server_remote(server,{'op':'interface-stats','id':item['id'],'interface':receiver})
        delta=max(0,int(after.get('rx_packets',0))-int(before.get('rx_packets',0)))
        return {'state':'up' if delta else 'down','reachable':bool(delta),'checked_at':checked,'rtt_ms':None,'rx_packets':delta,'probe_error':None if delta else 'ERSPAN probe frame did not reach the peer'}
    except Exception as e:return {'state':'down','reachable':False,'checked_at':checked,'rtt_ms':None,'probe_error':str(e)[-500:]}

def tunnel_health(item):
    meta=item.get("metadata",{});ipx=(meta.get('carrier')=='tun' and meta.get('encapsulation')=='ipx') or (meta.get('manager')=='Pango' and meta.get('pango_transport')=='ipx');peer=meta.get("tun_remote");iface=meta.get("tun_name")
    if meta.get('transport')=='erspan':return erspan_health(item)
    if ipx:return {"state":"monitor-only","reachable":None,"checked_at":int(time.time()),"probe_error":"waiting for the peer interface address probe"}
    if not peer:return {"state":"monitor-only","reachable":None,"checked_at":int(time.time())}
    peer=peer.split("/",1)[0]
    local=meta.get("tun_local")
    if meta.get("transport") in ("ipsec-ikev2","ipsec-esp-udp","esp"):iface=None
    try:
        result=privileged({"op":"probe","id":item["id"],"peer":peer,"interface":None,"local":local})
        if result.get("error"):raise RuntimeError(result["error"])
        if result.get("state")!="up" and iface and local:
            fallback=privileged({"op":"probe","id":item["id"],"peer":peer,"interface":iface,"local":None})
            if fallback.get("state")=="up":return fallback
        return result
    except Exception as e:
        return {"state":"error","reachable":False,"error":str(e),"checked_at":int(time.time())}

def path_mtu_probe(host):
    """Measure route MTU with DF ping, falling back to the egress link MTU."""
    target=ipaddress.ip_address(str(host).strip("[]"));family="-6" if target.version==6 else "-4"
    route=subprocess.run(["/usr/sbin/ip",family,"-json","route","get",str(target)],capture_output=True,text=True,timeout=8)
    if route.returncode:raise RuntimeError("could not resolve route to tunnel peer")
    routes=json.loads(route.stdout or "[]")
    if not routes:raise RuntimeError("no route to tunnel peer")
    item=routes[0];route_mtu=int(item.get("mtu",0) or 0);dev=item.get("dev")
    if not route_mtu and dev:
        links=subprocess.run(["/usr/sbin/ip","-json","link","show","dev",dev],capture_output=True,text=True,timeout=8)
        if links.returncode==0:
            found=json.loads(links.stdout or "[]")
            if found:route_mtu=int(found[0].get("mtu",1500))
    route_mtu=max(576,min(9000,route_mtu or 1500));floor=1280 if target.version==6 else 576
    ping=shutil.which("ping")
    if not ping:return {"mtu":route_mtu,"method":"egress-interface","device":dev}
    header=48 if target.version==6 else 28;low=floor-header;high=route_mtu-header;best=-1
    while low<=high:
        payload=(low+high)//2;args=[ping,family,"-n","-c","1","-W","1","-M","do","-s",str(payload),str(target)]
        try:probe=subprocess.run(args,capture_output=True,text=True,timeout=3)
        except (OSError,subprocess.TimeoutExpired):break
        if probe.returncode==0:best=payload;low=payload+1
        else:high=payload-1
    if best<0:return {"mtu":route_mtu,"method":"egress-interface-fallback","device":dev}
    return {"mtu":best+header,"method":"df-ping","device":dev}

def ip_json(*args,attempts=3,timeout=8):
    ipbin=shutil.which('ip') or '/usr/sbin/ip'
    command=[ipbin,'-json',*args]
    for attempt in range(attempts):
        try:
            result=subprocess.run(command,capture_output=True,text=True,timeout=timeout)
            if result.returncode==0:
                try:return json.loads(result.stdout or '[]')
                except ValueError as error:raise RuntimeError(f"ip {' '.join(args)} returned invalid JSON: {error}") from error
            detail=result.stderr.strip() or result.stdout.strip() or 'no diagnostic output'
            failure=f"ip {' '.join(args)} failed with exit status {result.returncode}: {detail}"
        except (OSError,subprocess.TimeoutExpired) as error:
            failure=f"ip {' '.join(args)} could not run: {error}"
        if attempt+1<attempts:time.sleep(.2)
    raise RuntimeError(failure)

def network_snapshot():
    addresses=ip_json('address','show')
    routes=ip_json('route','show','table','all')
    routes6=ip_json('-6','route','show','table','all')
    interfaces=set();networks=set();ipv6_networks=set()
    for link in addresses:
        name=link.get('ifname')
        if name:interfaces.add(name)
        for address in link.get('addr_info',[]):
            if not address.get('local'):continue
            try:
                network=ipaddress.ip_network(f"{address['local']}/{int(address['prefixlen'])}",strict=False)
                if address.get('family')=='inet' and network.version==4:networks.add(str(network))
                elif address.get('family')=='inet6' and network.version==6:ipv6_networks.add(str(network))
            except (KeyError,TypeError,ValueError):continue
    for route in routes:
        destination=route.get('dst')
        if not destination or destination=='default':continue
        try:
            net=ipaddress.ip_network(destination,strict=False)
            if net.version==4 and net.prefixlen>0:networks.add(str(net))
        except ValueError:continue
    for route in routes6:
        destination=route.get('dst')
        if not destination or destination=='default':continue
        try:
            net=ipaddress.ip_network(destination,strict=False)
            if net.version==6 and net.prefixlen>0:ipv6_networks.add(str(net))
        except ValueError:continue
    fou_listeners=[];fou_inventory_ok=True
    try:
        result=subprocess.run(['/usr/sbin/ip','fou','show'],capture_output=True,text=True,timeout=8)
        if result.returncode:raise RuntimeError(result.stderr.strip() or 'could not inspect FoU listeners')
        for line in result.stdout.splitlines():
            port=re.search(r'\bport\s+(\d+)\b',line);proto=re.search(r'\bipproto\s+(\d+)\b',line)
            if port and proto:fou_listeners.append({'port':int(port.group(1)),'ipproto':int(proto.group(1))})
    except (OSError,subprocess.SubprocessError,RuntimeError):fou_inventory_ok=False
    tcp_ports=set();tcp_inventory_ok=True
    for filename in ('/proc/net/tcp','/proc/net/tcp6'):
        try:
            for line in pathlib.Path(filename).read_text().splitlines()[1:]:
                columns=line.split()
                if len(columns)>3 and columns[3]=='0A':tcp_ports.add(int(columns[1].rsplit(':',1)[1],16))
        except OSError:tcp_inventory_ok=False
    udp_ports=set();udp_inventory_ok=True
    for filename in ('/proc/net/udp','/proc/net/udp6'):
        path=pathlib.Path(filename)
        if filename.endswith('/udp6') and not path.exists():continue
        try:
            for line in path.read_text().splitlines()[1:]:
                columns=line.split()
                if len(columns)>1 and ':' in columns[1]:udp_ports.add(int(columns[1].rsplit(':',1)[1],16))
        except OSError:udp_inventory_ok=False
    ephemeral_low,ephemeral_high=32768,60999
    try:
        ephemeral_low,ephemeral_high=map(int,pathlib.Path('/proc/sys/net/ipv4/ip_local_port_range').read_text().split())
    except (OSError,ValueError):udp_inventory_ok=False
    return {'interfaces':sorted(interfaces),'networks':sorted(networks),'ipv6_networks':sorted(ipv6_networks),'udp_ports':sorted(udp_ports),'tcp_ports':sorted(tcp_ports),'tcp_inventory_ok':tcp_inventory_ok,'fou_listeners':fou_listeners,'fou_inventory_ok':fou_inventory_ok,
            'udp_ephemeral_range':[ephemeral_low,ephemeral_high],'udp_inventory_ok':udp_inventory_ok}

def interface_ip_addresses(interface):
    if not isinstance(interface,str) or not 1<=len(interface)<=15 or interface.startswith('-') or any(not (ch.isalnum() or ch in '_.-') for ch in interface):return []
    ipbin=shutil.which('ip') or '/usr/sbin/ip'
    try:
        result=subprocess.run([ipbin,'-json','address','show','dev',interface],capture_output=True,text=True,check=True,timeout=5)
        links=json.loads(result.stdout or '[]')
    except (OSError,subprocess.SubprocessError,ValueError):return []
    found=[]
    for link in links:
        for address in link.get('addr_info',[]):
            local=address.get('local')
            try:parsed=ipaddress.ip_address(local)
            except (TypeError,ValueError):continue
            if parsed.is_loopback or parsed.is_link_local:continue
            found.append({'local':str(parsed),'family':address.get('family'),'prefixlen':address.get('prefixlen'),'scope':address.get('scope')})
    return sorted(found,key=lambda item:(item.get('scope')!='global',item.get('family')!='inet',item['local']))

def tunnel_interface(item):
    """Get the managed link device, including legacy tun_name metadata."""
    meta=item.get('metadata') or {}
    # These transports install their inner address on loopback and have no
    # dedicated Linux link device to inspect or bind the probe to.
    if meta.get('transport') in ('ipsec-ikev2','ipsec-esp-udp','esp'):return None
    if meta.get('transport') in ('sit-6to4','sit-isatap'):
        outer_local=meta.get('outer_local');outer_peer=meta.get('outer_peer')
        if outer_local and outer_peer:
            pair='|'.join(sorted((str(outer_local),str(outer_peer))))
            return 'sit'+format(zlib.crc32(pair.encode()),'08x')
    # Backhaul's `interface` option is an outer/IPX carrier setting; for its
    # virtual IP link the device is explicitly named by tun_name.
    if meta.get('manager')=='Backhaul':return meta.get('tun_name') if meta.get('carrier')=='tun' else None
    if meta.get('manager')=='Pango':return meta.get('tun_name') if meta.get('pango_type')=='tun' else None
    name=meta.get('interface') or meta.get('tun_name')
    return name if isinstance(name,str) and name else None

def _interface_ip(item):
    meta=item.get('metadata') or {}
    if meta.get('transport') in ('ipsec-ikev2','ipsec-esp-udp','esp'):
        try:return str(ipaddress.ip_interface(meta.get('tun_local','')).ip)
        except (TypeError,ValueError):return None
    name=tunnel_interface(item)
    if not name:return None
    addresses=item.get('interface_addresses')
    if addresses is None:addresses=item.get('tun_addresses')
    if addresses is None:addresses=interface_ip_addresses(name)
    transport=meta.get('transport')
    preferred_family='inet6' if transport in ('sit-isatap','sit-fou') else 'inet'
    for address in addresses:
        if address.get('family')!=preferred_family:continue
        try:parsed=ipaddress.ip_address(address.get('local',''))
        except (AttributeError,TypeError,ValueError):continue
        if (preferred_family=='inet6' and parsed.version==6) or (preferred_family=='inet' and parsed.version==4):return str(parsed)
    return None

def iperf3_server_start(address,port):
    address=str(ipaddress.ip_address(address));port=int(port)
    if not 1024<=port<=65535:raise ValueError('iperf3 test port is outside the allowed range')
    binary=shutil.which('iperf3')
    if not binary:raise RuntimeError('iperf3 is not installed on this tunnel endpoint; update the server installer first')
    child=subprocess.Popen([binary,'-s','-1','-B',address,'-p',str(port)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True,close_fds=True)
    time.sleep(.5)
    if child.poll() is not None:raise RuntimeError('iperf3 could not start its temporary listener')
    return child.pid

def iperf3_server_stop(pid):
    try:os.kill(int(pid),signal.SIGTERM)
    except ProcessLookupError:pass

def iperf3_client(address,port,reverse=False,source=None):
    address=str(ipaddress.ip_address(address));port=int(port)
    binary=shutil.which('iperf3')
    if not binary:raise RuntimeError('iperf3 is not installed on this tunnel endpoint; update the server installer first')
    args=[binary,'-c',address,'-p',str(port),'-t','3','--connect-timeout','3000','-J']
    if reverse:args.append('-R')
    if source:args.extend(['-B',str(ipaddress.ip_address(source))])
    result=subprocess.run(args,capture_output=True,text=True,timeout=12)
    if result.returncode:raise RuntimeError((result.stderr or result.stdout or 'iperf3 client failed').strip()[-500:])
    try:report=json.loads(result.stdout);end=report['end'];received=end.get('sum_received') or end.get('sum') or {}
    except (ValueError,KeyError,TypeError) as error:raise RuntimeError('iperf3 returned an unreadable throughput result') from error
    bps=float(received.get('bits_per_second',0))
    if bps<=0:raise RuntimeError('iperf3 completed without reporting received throughput')
    return round(bps/1_000_000,2)

def remote_iperf3(server,payload):
    code='''import json,ipaddress,os,shutil,signal,subprocess,sys,time\nd=json.load(sys.stdin);op=d.get("op");out={}\nif op=="start":\n addr=str(ipaddress.ip_address(d["address"]));port=int(d["port"]);binary=shutil.which("iperf3")\n if not binary:raise RuntimeError("iperf3 is not installed on this tunnel endpoint; update the server installer first")\n if not 1024<=port<=65535:raise ValueError("iperf3 test port is outside the allowed range")\n child=subprocess.Popen([binary,"-s","-1","-B",addr,"-p",str(port)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True,close_fds=True);time.sleep(.5)\n if child.poll() is not None:raise RuntimeError("iperf3 could not start its temporary listener")\n out={"pid":child.pid}\nelif op=="stop":\n try:os.kill(int(d["pid"]),signal.SIGTERM)\n except ProcessLookupError:pass\n out={"ok":True}\nelif op=="client":\n addr=str(ipaddress.ip_address(d["address"]));port=int(d["port"]);binary=shutil.which("iperf3")\n if not binary:raise RuntimeError("iperf3 is not installed on this tunnel endpoint; update the server installer first")\n args=[binary,"-c",addr,"-p",str(port),"-t","3","--connect-timeout","3000","-J"]\n if d.get("reverse"):args.append("-R")\n if d.get("source"):args.extend(["-B",str(ipaddress.ip_address(d["source"]))])\n result=subprocess.run(args,capture_output=True,text=True,timeout=12)\n if result.returncode:raise RuntimeError((result.stderr or result.stdout or "iperf3 client failed").strip()[-500:])\n report=json.loads(result.stdout);end=report["end"];received=end.get("sum_received") or end.get("sum") or {};bps=float(received.get("bits_per_second",0))\n if bps<=0:raise RuntimeError("iperf3 completed without reporting received throughput")\n out={"mbps":round(bps/1000000,2)}\nelse:raise ValueError("unsupported iperf3 operation")\nprint(json.dumps(out))'''
    remote='runuser -u tunnelmgr -- /usr/bin/python3 -c '+shlex.quote(code)
    result=subprocess.run(ssh_argv(server)+[remote],input=json.dumps(payload),capture_output=True,text=True,timeout=25)
    if result.returncode:raise RuntimeError((result.stderr or result.stdout or 'remote iperf3 command failed')[-800:])
    try:data=json.loads(result.stdout)
    except ValueError as error:raise RuntimeError('remote iperf3 endpoint returned invalid data') from error
    if data.get('error'):raise RuntimeError(data['error'])
    return data

def tunnel_iperf_operation(server_id,servers,operation,**values):
    payload={'op':operation,**values}
    if server_id=='local':
        if operation=='start':return {'pid':iperf3_server_start(payload['address'],payload['port'])}
        if operation=='stop':iperf3_server_stop(payload['pid']);return {'ok':True}
        if operation=='client':return {'mbps':iperf3_client(payload['address'],payload['port'],payload.get('reverse',False),payload.get('source'))}
        raise ValueError('unsupported local iperf3 operation')
    return remote_iperf3(servers[server_id],payload)

def tunnel_speedtest(data):
    ident=data.get('id');a_id=data.get('server_a');b_id=data.get('server_b');checked=int(time.time())
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid tunnel id for speed test')
    if not isinstance(a_id,str) or not isinstance(b_id,str) or a_id==b_id:raise ValueError('speed test requires two different tunnel endpoints')
    servers={item['id']:item for item in server_rows()}
    for sid in (a_id,b_id):
        if sid!='local' and sid not in servers:raise ValueError('speed test endpoint is not managed')
    seen={};port=secrets.randbelow(18000)+44000
    def supports_speedtest(item):
        meta=item.get('metadata') or {}
        if meta.get('manager')=='Backhaul':return meta.get('carrier')=='tun'
        if meta.get('manager')=='Pango':return meta.get('pango_type')=='tun' and meta.get('pango_transport')!='ipx'
        if meta.get('transport') in ('erspan','gretap','geneve','vxlan'):return False
        return bool(meta.get('tun_local'))
    def endpoint(sid):
        if sid in seen:return seen[sid]
        last=None
        for attempt in range(6):
            try:
                if sid=='local':item=find(ident)
                else:item=next((row for row in server_remote(servers[sid],{'op':'list'}).get('items',[]) if row.get('id')==ident),None)
                if not item:raise ValueError('tunnel is not registered on '+sid)
                if not supports_speedtest(item):seen[sid]=(item,None);return seen[sid]
                if sid=='local':
                    interface=tunnel_interface(item);item['interface_addresses']=interface_ip_addresses(interface) if interface else []
                address=_interface_ip(item)
                if address:seen[sid]=(item,address);return seen[sid]
                last=RuntimeError('could not read the internal IP from tunnel interface '+str(tunnel_interface(item)))
            except Exception as error:last=error
            if attempt<5:time.sleep(.8)
        raise RuntimeError(str(last or 'internal tunnel IP is unavailable'))
    running=[]
    def peer_reachable(sid,item,source_ip,peer_ip):
        meta=item.get('metadata') or {}
        transport=meta.get('transport')
        payload={'op':'probe','id':ident,'peer':peer_ip,'interface':tunnel_interface(item)}
        if transport in ('ipsec-ikev2','ipsec-esp-udp','esp'):
            payload.update(interface=None,local=source_ip)
        result=privileged(payload) if sid=='local' else server_remote(servers[sid],payload)
        return result.get('state')=='up'
    try:
        a_item,a_ip=endpoint(a_id);b_item,b_ip=endpoint(b_id)
        if not supports_speedtest(a_item) or not supports_speedtest(b_item):
            result={'state':'unsupported','a_server':a_id,'b_server':b_id,'a_local_ip':a_ip,'b_local_ip':b_ip,'checked_at':checked}
            save_tunnel_speedtest(ident,result)
            return result
        ready=False
        for attempt in range(8):
            if peer_reachable(a_id,a_item,a_ip,b_ip) and peer_reachable(b_id,b_item,b_ip,a_ip):
                ready=True
                break
            if attempt<7:time.sleep(1)
        if not ready:
            raise RuntimeError('Tunnel peers are not responding yet; wait a few seconds and retry the speed test.')
        def measure(source_id,dest_id,source_ip,dest_ip,reverse):
            chosen_port=port+int(reverse)
            last_error=None
            for attempt in range(3):
                pid=None
                try:
                    server=tunnel_iperf_operation(dest_id,servers,'start',address=dest_ip,port=chosen_port)
                    pid=server['pid'];running.append((dest_id,pid))
                    time.sleep(.25)
                    return float(tunnel_iperf_operation(source_id,servers,'client',address=dest_ip,port=chosen_port,reverse=reverse,source=source_ip)['mbps'])
                except RuntimeError as error:
                    last_error=error
                    text=str(error).lower()
                    retryable=any(token in text for token in ('without reporting received throughput','could not start its temporary listener','connection refused','unable to connect','connection timed out'))
                    if not retryable or attempt==2:raise
                finally:
                    if pid is not None:
                        try:
                            tunnel_iperf_operation(dest_id,servers,'stop',pid=pid)
                            running.remove((dest_id,pid))
                        except Exception:pass
                time.sleep(1.5*(attempt+1))
            raise RuntimeError(str(last_error or 'iperf3 could not measure tunnel throughput'))
        a_to_b=measure(a_id,b_id,a_ip,b_ip,False)
        b_to_a=measure(a_id,b_id,a_ip,b_ip,True)
        result={'state':'complete','a_server':a_id,'b_server':b_id,'a_local_ip':a_ip,'b_local_ip':b_ip,
                'a_to_b_mbps':a_to_b,'b_to_a_mbps':b_to_a,'checked_at':checked,'duration_seconds':8}
    except Exception as error:
        result={'state':'error','a_server':a_id,'b_server':b_id,'a_local_ip':seen.get(a_id,(None,None))[1],
                'b_local_ip':seen.get(b_id,(None,None))[1],'checked_at':checked,'error':str(error)[-500:]}
    finally:
        for sid,pid in reversed(running):
            try:tunnel_iperf_operation(sid,servers,'stop',pid=pid)
            except Exception:pass
    save_tunnel_speedtest(ident,result)
    return result

def probe_tunnel_links(local_items,remote_statuses,servers):
    endpoints=[]
    for item in local_items:
        interface=tunnel_interface(item)
        meta=item.get('metadata') or {};ipsec=meta.get('transport') in ('ipsec-ikev2','ipsec-esp-udp','esp')
        if interface or ipsec:
            item['interface_addresses']=interface_ip_addresses(interface) if interface else [];item['tun_addresses']=item['interface_addresses'];item['server_id']='local';endpoints.append(item)
    for status in remote_statuses:
        for item in status.get('tunnels',[]):
            meta=item.get('metadata') or {}
            if tunnel_interface(item) or meta.get('transport') in ('ipsec-ikev2','ipsec-esp-udp','esp'):endpoints.append(item)
    groups={}
    for item in endpoints:groups.setdefault(item.get('id'),[]).append(item)
    jobs=[]
    for ident,items in groups.items():
        pair=[]
        for item in items:
            sid=str(item.get('server_id') or 'local')
            if all(str(existing.get('server_id') or 'local')!=sid for existing in pair):pair.append(item)
        if len(pair)!=2:continue
        ips=[_interface_ip(item) for item in pair]
        for index,item in enumerate(pair):
            sid=str(item.get('server_id') or 'local');interface=tunnel_interface(item);own,peer=ips[index],ips[1-index]
            meta=item.get('metadata') or {};ipsec=meta.get('transport') in ('ipsec-ikev2','ipsec-esp-udp','esp')
            base={'tun_local_ip':own,'tun_peer_ip':peer,'interface_local_ip':own,'interface_peer_ip':peer,'probe_interface':interface or ('lo' if ipsec else None)}
            if not own or not peer:
                reason='could not read both configured IPsec inner addresses' if ipsec else f'could not read both peer IPs from interface {interface}'
                item['health']={'state':'monitor-only','reachable':None,'checked_at':int(time.time()),'probe_error':reason,**base};continue
            payload={'op':'probe','id':ident,'peer':peer,'interface':interface,'local':own if ipsec else None}
            jobs.append((item,sid,payload,base))
    def run_probe(job):
        item,sid,payload,base=job
        try:
            result=privileged(payload) if sid=='local' else server_remote(servers[sid],payload)
            return item,{**result,**base}
        except Exception as error:
            return item,{'state':'error','reachable':False,'checked_at':int(time.time()),'probe_error':str(error)[-500:],**base}
    with ThreadPoolExecutor(max_workers=min(8,max(1,len(jobs)))) as pool:
        for item,health in pool.map(run_probe,jobs):item['health']=health

def recommended_tunnel_mtu(server_a,server_b,host_a,host_b,transport):
    overhead={"backhaul":80,"gre":24,"gretap":38,"geneve":50,"vxlan":50,"ipip":20,"sit-6to4":20,"sit-isatap":20,"gre-fou":52,"ipip-fou":48,"sit-fou":48,"l2tpv3":36,"ipsec-ikev2":56,"ipsec-esp-udp":82,"esp":60,"wireguard":60,"openvpn":60,"openconnect":60}
    if transport not in overhead:raise ValueError("unsupported tunnel type for MTU calculation")
    servers={s["id"]:s for s in server_rows()};
    if server_a!="local" and server_a not in servers or server_b!="local" and server_b not in servers:raise ValueError("MTU probe requires both registered tunnel endpoints")
    local_probe=path_mtu_probe(host_b) if server_a=="local" else server_remote(servers[server_a],{"op":"mtu-probe","host":host_b})
    peer_probe=path_mtu_probe(host_a) if server_b=="local" else server_remote(servers[server_b],{"op":"mtu-probe","host":host_a})
    effective=min(int(local_probe["mtu"]),int(peer_probe["mtu"]))-overhead[transport]
    min_mtu=1280 if transport in ("sit-6to4","sit-fou","sit-isatap") else 576
    if effective<min_mtu:raise ValueError(f"Measured path MTU is too small for {transport} after encapsulation overhead ({effective})")
    return {"mtu":min(1400,effective),"path_mtu_a":local_probe["mtu"],"path_mtu_b":peer_probe["mtu"],"overhead":overhead[transport],"method_a":local_probe.get("method"),"method_b":peer_probe.get("method")}

def ssh_argv(server, *, jump_server=None, connect_timeout=12, multiplex=True):
    try:ipaddress.ip_address(server["host"].strip("[]"));host=f'[{server["host"].strip("[]")}]' if ":" in server["host"] else server["host"]
    except ValueError:host=server["host"]
    cmd=["ssh","-T","-o","StrictHostKeyChecking=no","-o","UserKnownHostsFile=/dev/null","-o","GlobalKnownHostsFile=/dev/null","-o",f"ConnectTimeout={int(connect_timeout)}","-o","BatchMode=yes"]
    if multiplex:
        control_dir=BASE/"ssh-control"
        control_dir.mkdir(mode=0o700,parents=True,exist_ok=True)
        os.chmod(control_dir,0o700)
        route=jump_server.get("id","") if jump_server is not None else server.get("proxy_server_id","")
        line=server.get("proxy_line_id","") if jump_server is None else ""
        identity=server.get("identity","")
        key="\0".join((str(server.get("user","")),str(server.get("host","")),str(identity),str(route),str(line)))
        control_path=control_dir/hashlib.sha256(key.encode()).hexdigest()[:32]
        cmd += ["-o","ControlMaster=auto","-o","ControlPersist=600","-o",f"ControlPath={control_path}"]
    if server.get("identity"):cmd += ["-i",server["identity"],"-o","IdentitiesOnly=yes"]
    proxy_id=jump_server.get("id") if jump_server is not None else server.get("proxy_server_id")
    line_id='' if jump_server is not None else (server.get("proxy_line_id") or '')
    if proxy_id and line_id:raise ValueError('choose either an SSH jump server or an Xray proxy line, not both')
    if line_id:
        line=proxy_line(line_id)
        helper=pathlib.Path(__file__).with_name('socks5_connect.py')
        proxy=[sys.executable,str(helper),str(line['socks_port']),'%h','%p']
        cmd += ['-o','ProxyCommand='+shlex.join(proxy)]
    if proxy_id:
        proxy=next((s for s in server_rows() if s["id"]==proxy_id),None)
        if not proxy:raise ValueError(f"SSH proxy server {proxy_id} is missing")
        if proxy.get("proxy_server_id") or proxy.get('proxy_line_id'):raise ValueError("SSH proxy chains are limited to one hop")
        try:ipaddress.ip_address(proxy["host"].strip("[]"));proxy_host=f'[{proxy["host"].strip("[]")}]' if ":" in proxy["host"] else proxy["host"]
        except ValueError:proxy_host=proxy["host"]
        jump=["ssh","-T","-o","StrictHostKeyChecking=no","-o","UserKnownHostsFile=/dev/null","-o","GlobalKnownHostsFile=/dev/null","-o",f"ConnectTimeout={int(connect_timeout)}","-o","BatchMode=yes"]
        if proxy.get("identity"):jump += ["-i",proxy["identity"],"-o","IdentitiesOnly=yes"]
        jump += ["-W","%h:%p",f'{proxy["user"]}@{proxy_host}']
        cmd += ["-o","ProxyCommand="+shlex.join(jump)]
    return cmd+[f'{server["user"]}@{host}']

def password_ssh(server,remote,password):
    askdir=pathlib.Path(tempfile.mkdtemp(prefix="tunnelmgr-askpass-"))
    ask=askdir/"askpass"
    ask.write_text("#!/bin/sh\nprintf '%s\\n' \"$TUNNELMGR_SSH_PASSWORD\"\n");ask.chmod(0o700)
    env=os.environ.copy();env.update({"SSH_ASKPASS":str(ask),"SSH_ASKPASS_REQUIRE":"force","DISPLAY":"tunnelmgr:0","TUNNELMGR_SSH_PASSWORD":password})
    argv=ssh_argv(server,multiplex=False)
    batch=argv.index("BatchMode=yes") if "BatchMode=yes" in argv else -1
    if batch>=0:argv[batch-1:batch+1]=[]
    argv += ["-o","BatchMode=no","-o","PreferredAuthentications=password,keyboard-interactive","-o","PubkeyAuthentication=no",remote]
    try:
        p=subprocess.run(argv,capture_output=True,text=True,timeout=25,env=env,stdin=subprocess.DEVNULL,start_new_session=True)
        if p.returncode:raise RuntimeError((p.stderr or p.stdout)[-1200:])
        return p.stdout
    finally:shutil.rmtree(askdir,ignore_errors=True)

def bootstrap_server(server,password):
    keydir=BASE/"ssh-keys";keydir.mkdir(mode=0o700,parents=True,exist_ok=True);os.chmod(keydir,0o700)
    private=keydir/(server["id"]+".key");public=pathlib.Path(str(private)+".pub")
    if private.exists():raise ValueError("برای این شناسه کلید مدیریتی وجود دارد؛ ابتدا سرور قبلی را از فهرست حذف کنید")
    try:
        p=subprocess.run(["ssh-keygen","-q","-t","ed25519","-N","","-f",str(private)],capture_output=True,text=True,timeout=15)
        if p.returncode:raise RuntimeError(p.stderr.strip() or "ساخت کلید SSH ناموفق بود")
        private.chmod(0o600);public.chmod(0o600)
        pub=public.read_text().strip();server={**server,"identity":str(private)}
        quoted=shlex.quote(pub)
        command=f"umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qxF {quoted} ~/.ssh/authorized_keys || printf '%s\\n' {quoted} >> ~/.ssh/authorized_keys; chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys"
        password_ssh(server,command,password)
        return server
    except Exception:
        private.unlink(missing_ok=True);public.unlink(missing_ok=True);raise

def remove_bootstrap_key(server):
    identity=pathlib.Path(server.get("identity",""))
    try:identity.relative_to((BASE/"ssh-keys").resolve())
    except ValueError:return
    public=pathlib.Path(str(identity)+".pub")
    if not public.is_file():return
    quoted=shlex.quote(public.read_text().strip())
    remote=f"if [ -f ~/.ssh/authorized_keys ]; then grep -vxF {quoted} ~/.ssh/authorized_keys > ~/.ssh/authorized_keys.tunnelmgr.tmp || true; mv ~/.ssh/authorized_keys.tunnelmgr.tmp ~/.ssh/authorized_keys; chmod 600 ~/.ssh/authorized_keys; fi"
    p=subprocess.run(ssh_argv(server)+[remote],capture_output=True,text=True,timeout=20)
    if p.returncode:raise RuntimeError((p.stderr or p.stdout)[-1000:])
    identity.unlink(missing_ok=True);public.unlink(missing_ok=True)

def server_rows():
    with db() as c:return [dict(r) for r in c.execute("SELECT * FROM servers ORDER BY id")]

def delete_server_records(server):
    """Remove central configuration and cached state owned by one server."""
    global MONITOR_SERVERS,MONITOR_RESOURCES,MONITOR_TUNNELS_REVISION
    ident=server['id'];tunnel_ids=set()
    with MONITOR_LOCK:
        status=next((item for item in MONITOR_SERVERS if item.get('id')==ident),None)
        if status:
            tunnel_ids.update(item['id'] for item in status.get('tunnels',[]) if isinstance(item,dict) and item.get('id'))
    try:
        remote=server_remote(server,{'op':'list'})
        tunnel_ids.update(item['id'] for item in remote.get('items',[]) if isinstance(item,dict) and item.get('id'))
    except Exception:
        pass

    rules=forward_rows();plan=plan_forward_cleanup(ident,rules,tunnel_ids)
    proxy_forwards=proxy_forward_rows();proxy_ids=server_proxy_forward_ids(ident,proxy_forwards)
    warnings=[]
    for listener,desired in plan['desired_by_server'].items():
        try:apply_forward_set(listener,desired)
        except Exception as error:warnings.append(f'{listener} HAProxy: {error}')
    remaining_proxy=[item for item in proxy_forwards if item['id'] not in proxy_ids]
    if proxy_ids:
        try:apply_proxy_host(ident,[item for item in remaining_proxy if item.get('server_id','local')==ident])
        except Exception as error:warnings.append(f'{ident} Xray: {error}')

    dependent_servers=[item['id'] for item in server_rows() if item.get('proxy_server_id')==ident]
    with db() as connection:
        for rule in plan['updated']:
            connection.execute('UPDATE port_forwards SET config=? WHERE id=?',(json.dumps(rule),rule['id']))
        for rule_id in plan['removed']:
            connection.execute('DELETE FROM port_forwards WHERE id=?',(rule_id,))
            for owner in plan['desired_by_server']:
                connection.execute('DELETE FROM traffic_counters WHERE scope=? AND entity_id=?',('forward:'+owner,rule_id))
        for rule_id in proxy_ids:
            connection.execute('DELETE FROM proxy_forwards WHERE id=?',(rule_id,))
        connection.execute('DELETE FROM traffic_counters WHERE server_id=? OR scope=?',(ident,'forward:'+ident))
        for tunnel_id in tunnel_ids:
            connection.execute("DELETE FROM traffic_counters WHERE scope='tunnel' AND entity_id=?",(tunnel_id,))
            connection.execute('DELETE FROM tunnel_speedtests WHERE id=?',(tunnel_id,))
        connection.execute('DELETE FROM resource_report_settings WHERE server_id=?',(ident,))
        connection.execute("UPDATE servers SET proxy_server_id='' WHERE proxy_server_id=?",(ident,))
        removed=connection.execute('DELETE FROM servers WHERE id=?',(ident,)).rowcount
    if not removed:raise ValueError('سرور پیدا نشد')

    try:
        layout=load_mesh_layout();positions=layout['positions']
        if ident in positions:
            positions.pop(ident,None);store_mesh_layout({'positions':positions})
    except Exception as error:warnings.append(f'Mesh layout: {error}')
    with MONITOR_LOCK:
        MONITOR_SERVERS=[item for item in MONITOR_SERVERS if item.get('id')!=ident]
        MONITOR_RESOURCES=[item for item in MONITOR_RESOURCES if item.get('id')!=ident]
        MONITOR_TUNNELS_REVISION+=1;MONITOR_TUNNELS_CONDITION.notify_all()
    mark_shared_mesh_tunnel_loss({ident},'A managed server was removed.')
    try:queue_mesh_reconcile('server-deleted',urgent=True)
    except Exception as error:warnings.append(f'Mesh reconcile: {error}')
    return {'ok':True,'removed_forward_rules':plan['removed'],'removed_proxy_forwards':proxy_ids,
            'pruned_forward_rules':[rule['id'] for rule in plan['updated']],
            'removed_tunnel_history':sorted(tunnel_ids),'detached_proxy_servers':dependent_servers,
            'cleanup_warnings':warnings}

def prune_orphaned_server_references():
    """Reconcile persisted server-owned settings left by older deletion paths."""
    servers={item['id']:item for item in server_rows()};known=set(servers)
    warnings=[]
    with FORWARD_LOCK,PROXY_LOCK:
        rules=forward_rows();updated={};removed=set()
        for orphan_id in orphaned_server_ids(known,rules):
            plan=plan_forward_cleanup(orphan_id,rules)
            for listener,desired in plan['desired_by_server'].items():
                if listener not in known and listener!='local':continue
                try:apply_forward_set(listener,desired)
                except Exception as error:warnings.append(f'{listener} HAProxy: {error}')
            updated.update({rule['id']:rule for rule in plan['updated']});removed.update(plan['removed'])
            rules=[updated.get(rule['id'],rule) for rule in rules if rule['id'] not in removed]
        proxy_forwards=proxy_forward_rows()
        stale_proxy=[item for item in proxy_forwards if item.get('server_id','local')!='local' and item.get('server_id') not in known]
        with db() as connection:
            for ident,rule in updated.items():
                connection.execute('UPDATE port_forwards SET config=? WHERE id=?',(json.dumps(rule),ident))
            for ident in removed:
                connection.execute('DELETE FROM port_forwards WHERE id=?',(ident,))
                connection.execute("DELETE FROM traffic_counters WHERE scope LIKE 'forward:%' AND entity_id=?",(ident,))
            for item in stale_proxy:
                connection.execute('DELETE FROM proxy_forwards WHERE id=?',(item['id'],))
                connection.execute('DELETE FROM traffic_counters WHERE scope=? AND entity_id=?',('forward:'+str(item.get('server_id')),item['id']))
            for item in connection.execute("SELECT DISTINCT server_id FROM traffic_counters WHERE server_id!='local'").fetchall():
                if item['server_id'] not in known:
                    connection.execute('DELETE FROM traffic_counters WHERE server_id=?',(item['server_id'],))
            for item in connection.execute("SELECT server_id FROM resource_report_settings WHERE server_id!='local'").fetchall():
                if item['server_id'] not in known:
                    connection.execute('DELETE FROM resource_report_settings WHERE server_id=?',(item['server_id'],))
            connection.execute("UPDATE servers SET proxy_server_id='' WHERE proxy_server_id!='' AND proxy_server_id NOT IN (SELECT id FROM servers)")
    if warnings:print('orphaned server cleanup: '+'; '.join(warnings),file=sys.stderr,flush=True)
    try:
        layout=load_mesh_layout();positions=layout['positions'];valid=known|{'local'}
        cleaned={key:value for key,value in positions.items() if key in valid}
        if cleaned!=positions:store_mesh_layout({'positions':cleaned})
    except Exception as error:print(f'orphaned Mesh layout cleanup: {error}',file=sys.stderr,flush=True)

def startup_server_cleanup():
    try:prune_orphaned_server_references()
    except Exception as error:print(f'orphaned server cleanup: {error}',file=sys.stderr,flush=True)

def geoip_location(host=None):
    """Return a map location from the public address GeoIP currently sees."""
    host=str(host or "").strip().strip("[]")
    if host:
        try:addresses=[ipaddress.ip_address(host)]
        except ValueError:
            try:addresses=list(dict.fromkeys(ipaddress.ip_address(item[4][0]) for item in socket.getaddrinfo(host,None,type=socket.SOCK_STREAM)))
            except Exception as e:raise ValueError("نام میزبان به IP تبدیل نشد؛ آدرس را بررسی کن") from e
        address=next((item for item in addresses if item.is_global),None)
        if address is None:raise ValueError("GeoIP فقط برای IP عمومی قابل استفاده است")
        key=str(address)
    else:key="@panel-egress"
    cached=GEOIP_CACHE.get(key)
    if cached and cached["expires"]>time.time():return dict(cached["result"])
    providers=(f"https://ipwho.is/{key}" if host else "https://ipwho.is/",f"https://ipapi.co/{key}/json/" if host else "https://ipapi.co/json/")
    failures=[];data={}
    for url in providers:
        request=urllib.request.Request(url,headers={"User-Agent":"avaTUN/0.1 GeoIP"})
        try:
            with urllib.request.urlopen(request,timeout=5,context=ssl.create_default_context()) as response:data=json.loads(response.read(32768).decode("utf-8"))
            code=str(data.get("country_code") or "").upper()
            latitude=float(data.get("latitude"));longitude=float(data.get("longitude"))
            if data.get("success",True) and re.fullmatch(r"[A-Z]{2}",code) and -90<=latitude<=90 and -180<=longitude<=180:break
            failures.append(str(data.get("message") or "پاسخ نامعتبر GeoIP"))
        except Exception as e:failures.append(str(e))
    else:raise RuntimeError("سرویس‌های GeoIP کشور این IP را مشخص نکردند: "+" | ".join(failures))
    result={"location":"iran" if code=="IR" else "abroad","country_code":code,"country_name":str(data.get("country_name") or data.get("country") or code),"city":str(data.get("city") or ""),"latitude":latitude,"longitude":longitude,"ip":str(data.get("ip") or key)}
    GEOIP_CACHE[key]={"expires":time.time()+3600,"result":result}
    return dict(result)

def refresh_server_locations():
    for item in server_rows():
        if not item["auto_geoip"] or (item["geoip_host"] == item["host"] and item.get("geo_latitude") is not None and item.get("geo_longitude") is not None):
            continue
        try:
            result = geoip_location(item["host"])
            with db() as connection:
                connection.execute(
                    "UPDATE servers SET location=?,geoip_host=?,geo_country_code=?,geo_country_name=?,geo_city=?,geo_latitude=?,geo_longitude=? WHERE id=? AND host=? AND auto_geoip=1",
                    (result["location"], item["host"], result["country_code"], result["country_name"], result["city"], result["latitude"], result["longitude"], item["id"], item["host"]),
                )
        except Exception as error:
            print(f"GeoIP {item['id']}: {error}", file=sys.stderr, flush=True)


def geoip_monitor_loop():
    while True:
        try:
            refresh_server_locations()
        except Exception as error:
            print(f"GeoIP monitor: {error}", file=sys.stderr, flush=True)
        time.sleep(60)


def resource_snapshot():
    cpu_fields=pathlib.Path('/proc/stat').read_text().splitlines()[0].split()[1:]
    cpu_values=[int(x) for x in cpu_fields]
    cpu_total=sum(cpu_values);cpu_idle=cpu_values[3]+(cpu_values[4] if len(cpu_values)>4 else 0)
    mem={}
    for line in pathlib.Path('/proc/meminfo').read_text().splitlines():
        key,_,value=line.partition(':')
        if value.strip():mem[key]=int(value.split()[0])*1024
    ram_total=mem.get('MemTotal',0);ram_available=mem.get('MemAvailable',mem.get('MemFree',0))
    swap_total=mem.get('SwapTotal',0);swap_free=mem.get('SwapFree',0)
    disk=shutil.disk_usage('/')
    net_rx=net_tx=0;net_interfaces=[]
    for line in pathlib.Path('/proc/net/dev').read_text().splitlines()[2:]:
        name,_,stats=line.partition(':');name=name.strip()
        if not name or name=='lo' or not (pathlib.Path('/sys/class/net')/name/'device').exists():continue
        values=[int(x) for x in stats.split()]
        if len(values)>=9:net_rx+=values[0];net_tx+=values[8];net_interfaces.append(name)
    percent=lambda used,total:round(100.0*used/total,1) if total else 0.0
    return {'cpu_percent':0.0,'cpu_total_ticks':cpu_total,'cpu_idle_ticks':cpu_idle,
            'memory_used_bytes':max(0,ram_total-ram_available),'memory_total_bytes':ram_total,
            'memory_percent':percent(max(0,ram_total-ram_available),ram_total),
            'swap_used_bytes':max(0,swap_total-swap_free),'swap_total_bytes':swap_total,
            'swap_percent':percent(max(0,swap_total-swap_free),swap_total),
            'disk_used_bytes':disk.used,'disk_total_bytes':disk.total,
            'disk_percent':percent(disk.used,disk.total),'disk_mount':'/',
            'net_rx_bytes':net_rx,'net_tx_bytes':net_tx,'net_interfaces':net_interfaces,
            'load_1m':os.getloadavg()[0] if hasattr(os,'getloadavg') else 0.0,
            'uptime_seconds':int(float(pathlib.Path('/proc/uptime').read_text().split()[0])),
            'checked_at':int(time.time())}

def server_probe(server):
    try:
        result=server_remote(server,{"op":"list"})
        return {"id":server["id"],"host":server["host"],"reachable":True,"services":result.get("services",[]),"tunnels":result.get("items",[]),"resources":result.get("resources"),"forward_counters":result.get("forward_counters",{}),"app_version":result.get("app_version","نامشخص")}
    except Exception as e:return {"id":server["id"],"host":server["host"],"reachable":False,"error":str(e)[-500:],"tunnels":[]}

def monitor_loop():
    global MONITOR_TUNNELS,MONITOR_SERVERS,MONITOR_TUNNELS_REVISION
    while True:
        try:
            with MONITOR_LOCK:
                previous_local=dict(MONITOR_TUNNELS)
                previous_servers=[dict(row,tunnels=list(row.get('tunnels',[]))) for row in MONITOR_SERVERS]
            current=rows()
            for item in current:
                try:item['traffic_raw']=tunnel_counter(item)
                except Exception:item['traffic_raw']=None
            with ThreadPoolExecutor(max_workers=min(8,max(1,len(current)))) as pool:probes=list(pool.map(tunnel_health,current))
            for item,probe in zip(current,probes):item['health']=probe
            servers=server_rows()
            with ThreadPoolExecutor(max_workers=min(8,max(1,len(servers)))) as pool:remote=list(pool.map(server_probe,servers))
            probe_tunnel_links(current,remote,{server['id']:server for server in servers})
            update_tunnel_traffic(current,remote)
            local_forwards=privileged({'op':'haproxy','id':'forwards','action':'status'})
            update_forward_traffic('local',local_forwards.get('forwards',{}))
            for status in remote:update_forward_traffic(status['id'],status.get('forward_counters',{}))
            for status in remote:
                for item in status.get('tunnels',[]):
                    item.pop('traffic_raw',None);item['traffic']=traffic_totals('tunnel',item['id'])
            local={item["id"]:item.get('health',{}) for item in current}
            services=[subprocess.run(['/usr/bin/systemctl','is-active',u],capture_output=True,text=True).stdout.strip() for u in ('tunnelmgr.service','tunnelmgr-privd.service')]
            local_status={'id':'local','name':'سرور مرکزی','host':'سرور پنل','reachable':True,'services':services,'tunnels':[],'app_version':APP_VERSION}
            with MONITOR_TUNNELS_CONDITION:
                MONITOR_TUNNELS,MONITOR_SERVERS=local,[local_status,*remote]
                MONITOR_TUNNELS_REVISION+=1
                MONITOR_TUNNELS_CONDITION.notify_all()
            if previous_servers:
                old_ids={row.get('id') for row in previous_servers if row.get('id')!='local'}
                new_ids={row.get('id') for row in remote}
                if old_ids!=new_ids:queue_mesh_reconcile('server-inventory-changed',urgent=True)
                old_tunnels={('local',tid) for tid in previous_local}
                for row in previous_servers:
                    if row.get('id')=='local':continue
                    old_tunnels.update((row['id'],item.get('id')) for item in row.get('tunnels',[])
                                       if isinstance(item,dict) and item.get('id'))
                new_tunnels={('local',item['id']) for item in current if item.get('id')}
                for row in remote:
                    new_tunnels.update((row['id'],item.get('id')) for item in row.get('tunnels',[])
                                       if isinstance(item,dict) and item.get('id'))
                if old_tunnels!=new_tunnels:
                    removed_tunnels=old_tunnels-new_tunnels
                    if removed_tunnels:
                        missing_nodes={server_id for server_id,_tunnel_id in removed_tunnels}
                        mark_shared_mesh_tunnel_loss(missing_nodes,'A monitored tunnel endpoint disappeared from the server inventory.')
                    if all(row.get('reachable') is True for row in remote):
                        # The create/delete API event may arrive before these
                        # remote inventories refresh. Queue again once the
                        # authoritative endpoint tunnel IDs have been observed.
                        queue_mesh_reconcile('tunnel-inventory-changed')
                old_health={(sid,tid):value for sid,values in [('local',previous_local)] for tid,value in values.items()}
                for row in previous_servers:
                    if row.get('id')=='local':continue
                    for item in row.get('tunnels',[]):old_health[(row['id'],item.get('id'))]=item.get('health') or {}
                new_health={( 'local',tid):value for tid,value in local.items()}
                for row in remote:
                    for item in row.get('tunnels',[]):new_health[(row['id'],item.get('id'))]=item.get('health') or {}
                for key in set(old_health)|set(new_health):
                    before=old_health.get(key,{});after=new_health.get(key,{})
                    was_up=before.get('state')=='up' or before.get('reachable') is True
                    is_up=after.get('state')=='up' or after.get('reachable') is True
                    if was_up!=is_up:
                        if not is_up:mark_shared_mesh_tunnel_loss({key[0]},'A monitored tunnel became unreachable.')
                        queue_mesh_reconcile('tunnel-health-changed:'+str(key[0])+':'+str(key[1]),urgent=not is_up)
        except Exception as e:print(f"monitor: {e}",file=sys.stderr,flush=True)
        time.sleep(10)

def resource_monitor_loop():
    global MONITOR_RESOURCES
    previous={}
    while True:
        started=time.monotonic()
        try:
            report_settings=resource_report_settings()
            report_metrics=resource_report_metrics()
            servers=server_rows()
            with MONITOR_LOCK:
                server_ids={server['id'] for server in servers}
                MONITOR_RESOURCES=[item for item in MONITOR_RESOURCES if item.get('id')=='local' or item.get('id') in server_ids]
            current=[{'id':'local','name':'سرور مرکزی','host':'سرور پنل','reachable':True,'telegram_resources_enabled':report_settings.get('local',True),'telegram_resource_metrics':report_metrics.get('local',list(RESOURCE_REPORT_METRICS)),'resources':resource_snapshot()}]
            def publish_resource(status):
                now=time.monotonic()
                resources=status['resources'];prior=previous.get(status['id']);rx=resources.get('net_rx_bytes',0);tx=resources.get('net_tx_bytes',0)
                elapsed=max(.001,now-prior[0]) if prior else 0
                if prior:
                    total_delta=resources['cpu_total_ticks']-prior[3];idle_delta=resources['cpu_idle_ticks']-prior[4]
                    resources['cpu_percent']=round(max(0.0,min(100.0,100.0*(total_delta-idle_delta)/max(1,total_delta))),1)
                    resources['download_bytes_per_sec']=max(0,rx-prior[1])/elapsed
                    resources['upload_bytes_per_sec']=max(0,tx-prior[2])/elapsed
                else:resources['download_bytes_per_sec']=resources['upload_bytes_per_sec']=0.0
                previous[status['id']]=(now,rx,tx,resources['cpu_total_ticks'],resources['cpu_idle_ticks'])
                publish_monitor_resource(status)
            publish_resource(current[0])
            def probe_resource(server):
                status={'id':server['id'],'name':server['id'],'host':server['host'],
                        'telegram_resources_enabled':report_settings.get(server['id'],True),
                        'telegram_resource_metrics':report_metrics.get(server['id'],list(RESOURCE_REPORT_METRICS))}
                try:
                    status.update({'reachable':True,'resources':server_remote(server,{'op':'resources'})})
                    publish_resource(status)
                except Exception as error:
                    status.update({'reachable':False,'resources':None,'checked_at':int(time.time()),'error':str(error)[-500:]})
                    publish_monitor_resource(status)
            with ThreadPoolExecutor(max_workers=min(8,max(1,len(servers)))) as pool:
                futures=[pool.submit(probe_resource,server) for server in servers]
                for future in futures:future.result()
        except Exception as e:print(f"resource monitor: {e}",file=sys.stderr,flush=True)
        time.sleep(max(0.2,2.0-(time.monotonic()-started)))

def server_remote(server,payload):
    import inspect
    code="import sys,json,subprocess,os,pathlib,shutil,time,ipaddress;sys.path.insert(0,'/opt/tunnelmgr/tunnelmgr');import tunnelctl as t;d=json.load(sys.stdin);op=d.get('op');out=None\nif op=='list':\n out=[]\n for x in t.rows():\n  try:\n   m=x['metadata'];native=m.get('native_profile');r=t.privileged({'op':'profile','group':'network','id':native,'action':'status'} if native else {'op':'status','id':x['id']});x['live']={'active':'ActiveState=active' in r.get('output','')} if native else r.get('status',{});ipsec=m.get('transport') in ('ipsec-ikev2','ipsec-esp-udp','esp');interface=m.get('tun_name') if m.get('manager')=='Backhaul' else (None if ipsec else t.tunnel_interface(x));x['interface_addresses']=t.interface_ip_addresses(interface) if interface else [];x['tun_addresses']=x['interface_addresses'];x['health']={'state':'monitor-only','reachable':None,'checked_at':int(time.time()),'probe_error':'waiting for central TUN peer probe'} if m.get('carrier')=='tun' and m.get('encapsulation')=='ipx' else t.tunnel_health(x)\n  except Exception as e:x['live']={'active':False};x['health']={'state':'error','error':str(e)}\n  x['server_id']="+repr(server['id'])+";out.append(x)\n services=[subprocess.run(['/usr/bin/systemctl','is-active',u],capture_output=True,text=True).stdout.strip() for u in ('tunnelmgr.service','tunnelmgr-privd.service')];out={'items':out,'services':services}\nelif op=='probe':\n out=t.privileged({'op':'probe','id':d['id'],'peer':d['peer'],'interface':d.get('interface'),'local':d.get('local')})\nelif op=='resources':\n out=t.resource_snapshot()\nelif op=='network-info':\n out=t.network_snapshot()\nelif op=='allocation-snapshot':\n out={'items':t.rows(),'network':t.network_snapshot()}\n if d.get('include_network_profiles'):\n  out['network_profiles']=[]\n  listed=t.privileged({'op':'profile','group':'network','id':'inventory','action':'list'})\n  if listed.get('error') or not isinstance(listed.get('items'),list):raise RuntimeError('Could not safely inspect saved network profiles.')\n  for profile_id in listed.get('items',[]):\n   result=t.privileged({'op':'profile','group':'network','id':profile_id,'action':'read'})\n   if result.get('error'):raise RuntimeError('Could not safely inspect saved network profiles.')\n   config=result.get('config')\n   if not config:raise RuntimeError('A network profile changed during allocation; retry after it finishes.')\n   out['network_profiles'].append({'profile_id':profile_id,**{key:config[key] for key in ('kind','interface','vni','port','inner_local','inner_peer') if key in config}})\n if d.get('include_l2tp'):\n  out['l2tp_profiles']=[]\n  for item in out['items']:\n   meta=item.get('metadata') or {};profile=meta.get('native_profile')\n   if meta.get('transport')!='l2tpv3' or not profile:continue\n   result=t.privileged({'op':'profile','group':'network','id':profile,'action':'read'})\n   if not result.get('config'):raise RuntimeError(result.get('error','could not read managed L2TPv3 profile'))\n   out['l2tp_profiles'].append(result['config'])\nelif op=='native-config':\n x=t.find(d['id']);n=x['metadata'].get('native_profile') if x else None\n out=t.privileged({'op':'profile','group':'network','id':n,'action':'read'}) if n else {'error':'native tunnel is missing'}\nelif op=='interface-stats':\n out=t.privileged({'op':'interface-stats','id':d['id'],'interface':d['interface']})\nelif op=='mtu-probe':\n out=t.path_mtu_probe(d['host'])\nelif op=='create':\n out=t.create_instance(d['data']) if d['data'].get('transport')=='backhaul' else t.create_native(d['data'])\nelif op=='config':\n out=t.tunnel_config(d['id'])\nelif op=='validate':\n out=t.validate_tunnel_config(d['data'])\nelif op=='update':\n out=t.update_tunnel(d['data'])\nelif op=='forward-apply':\n out=t.privileged({'op':'haproxy','id':'forwards','action':'apply','rules':d['rules']})\nelif op=='xray-config':\n out=t.privileged({'op':'xray-config','id':'xray','action':d.get('action','apply'),'config':d.get('config')})\nelif op=='forward-status':\n out=t.privileged({'op':'haproxy','id':'forwards','action':'status'})\nelif op=='secret':\n out=t.privileged({'op':'secret','id':d['id'],'action':d['action'],'kind':d.get('kind','token'),'value':d.get('value')})\nelif op=='operate':\n x=t.find(d['id'])\n if not x:raise ValueError('unknown tunnel')\n if d['action']=='delete':\n  out=t.remove_tunnel_endpoint(d['id'],delete_secret=True)\n else:\n  n=x['metadata'].get('native_profile');out=t.privileged({'op':'profile','group':'network','id':n,'action':d['action']} if n else {'op':d['action'],'id':d['id']})\nprint(json.dumps(out,ensure_ascii=False))"
    code=code.replace("('kind','interface','vni','port','inner_local','inner_peer')","('kind','interface','vni','port','fou_port','inner_local','inner_peer','mesh_pool')",1)
    code=code.replace("m=x['metadata'];native=m.get('native_profile');r=t.privileged(","m=x['metadata'];pango=m.get('manager')=='Pango';native=m.get('native_profile');r=t.privileged({'op':'pango','id':x['id'],'action':'status'} if pango else ",1)
    code=code.replace("x['live']={'active':'ActiveState=active' in r.get('output','')} if native else r.get('status',{})","x['live']={'active':r.get('active',False)} if pango else {'active':'ActiveState=active' in r.get('output','')} if native else r.get('status',{})",1)
    code=code.replace("m.get('manager')=='Backhaul' else (None if ipsec else t.tunnel_interface(x))","m.get('manager') in ('Backhaul','Pango') else (None if ipsec else t.tunnel_interface(x))",1)
    code=code.replace("out=t.create_instance(d['data']) if d['data'].get('transport')=='backhaul' else t.create_native(d['data'])","out=t.create_instance(d['data']) if d['data'].get('transport') in ('backhaul','pango') else t.create_native(d['data'])",1)
    nl=chr(10)
    code=code.replace("elif op=='probe':"+nl+" out=t.privileged(","elif op=='pango':"+nl+" action=d['action'];cfg=dict(d.get('config') or {});cfg.update(id=d['id'],transport='pango');out=t.create_pango_endpoint(cfg,replace=d.get('replace',False)) if action=='create' else t.remove_tunnel_endpoint(d['id']) if action=='delete' else t.validate_tunnel_config(cfg) if action=='validate' else t.privileged({'op':'pango','id':d['id'],'action':action})"+nl+"elif op=='probe':"+nl+" out=t.privileged(",1)
    code=code.replace("n=x['metadata'].get('native_profile');out=t.privileged({'op':'profile','group':'network','id':n,'action':d['action']} if n else {'op':d['action'],'id':d['id']})","meta=x['metadata'];n=meta.get('native_profile');out=t.privileged({'op':'pango','id':d['id'],'action':d['action']} if meta.get('manager')=='Pango' else {'op':'profile','group':'network','id':n,'action':d['action']} if n else {'op':d['action'],'id':d['id']})",1)
    code=code.replace("elif op=='config':","elif op=='logs':"+nl+" x=t.find(d['id']);meta=(x or {}).get('metadata',{});out=t.privileged({'op':'pango','id':d['id'],'action':'logs'} if meta.get('manager')=='Pango' else {'op':'logs','id':d['id']})"+nl+"elif op=='config':",1)
    needle="  x['server_id']="+repr(server['id'])+";out.append(x)"
    replacement="  try:x['traffic_raw']=t.tunnel_counter(x)\n  except Exception:x['traffic_raw']=None\n  x['server_id']="+repr(server['id'])+";out.append(x)"
    code=code.replace(needle,replacement,1)
    code=code.replace("out={'items':out,'services':services}","out={'items':out,'services':services,'forward_counters':t.privileged({'op':'haproxy','id':'forwards','action':'status'}).get('forwards',{}),'app_version':getattr(t,'APP_VERSION','نامشخص')}",1)
    batch_ops=("elif op=='mesh-profile-snapshot':"+nl
        +" listed=t.privileged({'op':'profile','group':'network','id':'inventory','action':'list'})"+nl
        +" if listed.get('error') or not isinstance(listed.get('items'),list):raise RuntimeError('Could not safely inspect routed Mesh profile inventory')"+nl
        +" items={}"+nl
        +" for profile_id in listed['items']:"+nl
        +"  if not isinstance(profile_id,str) or not profile_id.startswith('rmesh-'):continue"+nl
        +"  config=t.privileged({'op':'profile','group':'network','id':profile_id,'action':'read'})"+nl
        +"  if config.get('error') or not isinstance(config.get('config'),dict):raise RuntimeError('Could not safely read routed Mesh profile '+profile_id)"+nl
        +"  entry={'config':config['config']}"+nl
        +"  if d.get('include_status'):"+nl
        +"   status=t.privileged({'op':'profile','group':'network','id':profile_id,'action':'status'})"+nl
        +"   if status.get('error'):raise RuntimeError('Could not safely read routed Mesh status '+profile_id)"+nl
        +"   entry['status']=status"+nl
        +"  items[profile_id]=entry"+nl
        +" out={'items':items}"+nl)
    route_ops="elif op=='mesh-keygen':"+nl+" private=subprocess.run(['/usr/bin/wg','genkey'],capture_output=True,text=True,check=True,timeout=5).stdout.strip()"+nl+" public=subprocess.run(['/usr/bin/wg','pubkey'],input=private+'\\n',capture_output=True,text=True,check=True,timeout=5).stdout.strip()"+nl+" out={'private_key':private,'public_key':public}"+nl+"elif op=='mesh-profile':"+nl+" request=d.get('request',{})"+nl+" profile_id=str(request.get('id',''));action=request.get('action')"+nl+" allowed=profile_id=='inventory' and action=='list' or profile_id.startswith('rmesh-') and action in ('read','status','validate','create','update','prepare','start','stop','delete')"+nl+" if request.get('op')!='profile' or request.get('group')!='network' or not allowed:raise ValueError('invalid routed mesh profile request')"+nl+" out=t.privileged(request)"+nl+"elif op=='mesh-view-store':"+nl+" snapshot=d.get('snapshot')"+nl+" if not isinstance(snapshot,dict) or snapshot.get('schema')!=1 or snapshot.get('source')!='central' or not isinstance(snapshot.get('nodes'),list) or not isinstance(snapshot.get('links'),list):raise ValueError('invalid shared Mesh view')"+nl+" raw=json.dumps(snapshot,ensure_ascii=False,separators=(',',':'))"+nl+" if len(raw.encode('utf-8'))>1000000:raise ValueError('shared Mesh view is too large')"+nl+" dest=pathlib.Path('/var/lib/tunnelmgr/shared-mesh-view.json');dest.parent.mkdir(mode=0o700,parents=True,exist_ok=True)"+nl+" tmp=dest.with_name(dest.name+'.tmp');tmp.write_text(raw,encoding='utf-8');os.chmod(tmp,0o600);os.replace(tmp,dest)"+nl+" out={'ok':True}"+nl+"elif op=='network-info':"+nl+" out=t.network_snapshot()"
    route_ops=route_ops.replace("elif op=='mesh-profile':",batch_ops+"elif op=='mesh-profile':",1)
    code=code.replace("elif op=='network-info':"+nl+" out=t.network_snapshot()",route_ops,1)
    guarded_code="import json\ntry:\n exec(compile("+repr(code)+", '<tunnelmgr-remote>', 'exec'))\nexcept Exception as exc:\n print(json.dumps({'error':str(exc)},ensure_ascii=False))"
    remote="runuser -u tunnelmgr -- env TUNNELMGR_HOME=/var/lib/tunnelmgr /usr/bin/python3 -c "+shlex.quote(guarded_code)
    if payload.get('op')=='resources':
        # Resource snapshots are read-only and must not queue behind a tunnel
        # inventory/probe for the same host; otherwise the live cards go stale.
        remote_lock=threading.Lock()
    else:
        lock_key=(str(server.get('user','')),str(server.get('host','')))
        with SERVER_REMOTE_LOCKS_LOCK:
            remote_lock=SERVER_REMOTE_LOCKS.setdefault(lock_key,threading.Lock())
    with remote_lock:
        read_only=payload_is_read_only(payload)
        direct_timeout=(180 if payload.get('op')=='mesh-profile-snapshot' else (12 if payload.get('op')=='resources' else 60)) if read_only else 180
        attempts=[]
        jump=None
        if not read_only and not server.get('proxy_server_id') and not server.get('proxy_line_id'):
            preferred=SSH_FALLBACK_ROUTER.preferred(str(server.get('id','')))
            if preferred:
                jump=next((row for row in server_rows() if row.get('id')==preferred
                           and row.get('identity') and not row.get('proxy_server_id')
                           and not row.get('proxy_line_id')),None)
        try:
            proc=subprocess.run(ssh_argv(server,jump_server=jump)+[remote],input=json.dumps(payload),capture_output=True,
                                text=True,timeout=direct_timeout)
            if proc.returncode:
                detail=(proc.stderr or proc.stdout)[-1600:]
                attempts.append(('direct',detail))
                direct_failed=safe_to_retry_via_jump(detail,payload)
            else:
                attempts=[]
        except subprocess.TimeoutExpired as error:
            detail=(error.stderr or error.stdout or b'')
            if isinstance(detail,bytes):detail=detail.decode(errors='replace')
            detail=(str(detail)+' SSH request exceeded its time limit.')[-1600:]
            attempts.append(('direct',detail))
            direct_failed=safe_to_retry_via_jump(detail,payload,timed_out=True)
            proc=None
        if attempts and jump:
            SSH_FALLBACK_ROUTER.failed(str(server.get('id','')),jump['id'])
        if read_only and attempts and direct_failed:
            with MONITOR_LOCK:
                reachable_ids={row.get('id') for row in MONITOR_SERVERS if row.get('reachable') is True}
            candidates=SSH_FALLBACK_ROUTER.candidates(
                str(server.get('id','')),server_rows(),reachable_ids)
            target_host=str(server.get('host','')).strip('[]')
            candidates=[candidate for candidate in candidates
                        if str(candidate.get('host','')).strip('[]')!=target_host]
            for jump_server in candidates[:2]:
                print(f"SSH fallback for {server.get('id','unknown')} via {jump_server['id']}",
                      file=sys.stderr,flush=True)
                try:
                    proc=subprocess.run(ssh_argv(server,jump_server=jump_server,connect_timeout=8)+[remote],
                                        input=json.dumps(payload),capture_output=True,text=True,
                                        timeout=(15 if payload.get('op')=='resources' else 45) if read_only else 180)
                except subprocess.TimeoutExpired as error:
                    detail=(error.stderr or error.stdout or b'')
                    if isinstance(detail,bytes):detail=detail.decode(errors='replace')
                    detail=(str(detail)+' SSH fallback request exceeded its time limit.')[-1600:]
                    attempts.append((str(jump_server['id']),detail))
                    SSH_FALLBACK_ROUTER.failed(str(server.get('id','')),str(jump_server['id']))
                    if not safe_to_retry_via_jump(detail,payload,timed_out=True):raise RuntimeError(detail)
                    continue
                if proc.returncode:
                    detail=(proc.stderr or proc.stdout)[-1600:]
                    attempts.append((str(jump_server['id']),detail))
                    SSH_FALLBACK_ROUTER.failed(str(server.get('id','')),str(jump_server['id']))
                    if not safe_to_retry_via_jump(detail,payload):raise RuntimeError(detail)
                    continue
                SSH_FALLBACK_ROUTER.succeeded(str(server.get('id','')),str(jump_server['id']))
                print(f"SSH fallback for {server.get('id','unknown')} succeeded via {jump_server['id']}",
                      file=sys.stderr,flush=True)
                break
            else:
                summary='; '.join(f'{route}: {detail}' for route,detail in attempts)[-1600:]
                raise RuntimeError(f'SSH direct and registered jump routes failed: {summary}')
        elif attempts:
            raise RuntimeError(attempts[-1][1])
        if proc is None:
            raise RuntimeError(attempts[-1][1] if attempts else 'SSH request did not run')
    if proc is None or proc.returncode:raise RuntimeError((proc.stderr or proc.stdout)[-1600:] if proc else 'SSH request did not run')
    try:result=json.loads(proc.stdout)
    except json.JSONDecodeError as e:raise RuntimeError("invalid response from remote tunnel manage…40857 tokens truncated…','key','ca','sni','encapsulation','ipx_profile','local_ip','peer_ip','interface','spoof_source','expected_peer_source'}
        config={k:v for k,v in data.items() if k in allowed}
        config.setdefault('mode',previous.get('mode','server'))
        config.setdefault('secret_file',previous.get('secret_file'))
        if config.get('carrier','tun')=='tun' and config.get('encapsulation','tcp')=='ipx':
            for key in ('tun_local','tun_remote','health_port'):config.pop(key,None)
        return {'id':ident,'transport':transport,'secret_managed':previous.get('secret_managed',False),**config}
    return {**data,'id':ident,'transport':transport,'kind':transport,'mode':data.get('mode',previous.get('mode','server'))}

def validate_tunnel_config(data):
    supported={'backhaul','pango','gre','gretap','geneve','vxlan','ipip','sit-6to4','sit-isatap','erspan','gre-fou','ipip-fou','sit-fou','l2tpv3','ipsec-ikev2','ipsec-esp-udp','esp','wireguard','openvpn'}
    if data.get('transport') not in supported:raise ValueError('This tunnel type does not support rebuilding')
    requested=[]
    for field in ('inner_local','inner_peer','tun_local','tun_remote'):
        if data.get(field):requested.append(ipaddress.ip_interface(data[field]).ip)
    for item in rows():
        if item['id']==data['id']:continue
        for field in ('tun_local','tun_remote'):
            value=item.get('metadata',{}).get(field)
            if value and ipaddress.ip_interface(value).ip in requested:
                raise ValueError('Internal address already belongs to tunnel '+item['id'])
    if data.get('transport')=='backhaul':
        config={k:v for k,v in data.items() if k not in ('id','transport','secret_managed')}
        result=privileged({'op':'validate-backhaul','id':data['id'],'config':{**config,'replace':True}})
    elif data.get('transport')=='pango':
        config={k:v for k,v in data.items() if k not in ('id','transport','manager','secret_managed')}
        result=privileged({'op':'pango','id':data['id'],'action':'validate','config':config,'replace':True})
    else:
        config={k:v for k,v in data.items() if k not in ('id','transport','mode','manager','native_profile')}
        result=privileged({'op':'profile','group':'network','id':'native-'+data['id'],'action':'validate','config':config})
    if not result.get('ok'):raise RuntimeError(result.get('error') or result.get('output') or 'Tunnel preflight failed')
    return result

def remove_tunnel_endpoint(ident,delete_secret=False):
    item=find(ident)
    if not item:return {'ok':True,'already_removed':True}
    metadata=item.get('metadata',{});profile=metadata.get('native_profile');request={'op':'pango','id':ident,'action':'delete'} if metadata.get('manager')=='Pango' else {'op':'profile','group':'network','id':profile,'action':'delete'} if profile else {'op':'delete','id':ident}
    if delete_secret and metadata.get('manager')=='Backhaul':
        secret_file=metadata.get('secret_file','');secret_kind='psk' if metadata.get('encapsulation')=='ipx' else 'token'
        if metadata.get('secret_managed') is True or secret_file==f'/etc/backhaul/secrets/{ident}.{secret_kind}':request['delete_secret_kind']=secret_kind
    result=privileged(request,timeout=150)
    if not result.get('ok'):raise RuntimeError(result.get('error') or result.get('output') or 'Tunnel cleanup failed')
    with db() as connection:connection.execute('DELETE FROM tunnels WHERE id=?',(ident,))
    return {'ok':True,'id':ident}

def rebuild_tunnel_pair(ident,server_ids=None,configs=None,operation='restart'):
    import tunnel_lifecycle
    if server_ids is None:
        with MONITOR_LOCK:statuses=list(MONITOR_SERVERS)
        server_ids=(['local'] if find(ident) else [])+[s['id'] for s in statuses if s.get('id')!='local' and any(t.get('id')==ident for t in s.get('tunnels',[]))]
    return tunnel_lifecycle.rebuild(sys.modules[__name__],ident,server_ids,configs,operation)

def restart_ipsec_pair(ident):
    return rebuild_tunnel_pair(ident)

def update_tunnel(data):
    ident=data.get('id') if isinstance(data,dict) else None
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid tunnel id')
    previous=tunnel_config(ident)
    config=normalize_rebuild_config(ident,data,previous)
    validate_tunnel_config(config)
    try:
        remove_tunnel_endpoint(ident)
        return create_instance(config) if config['transport']=='backhaul' else create_native(config)
    except Exception as error:
        try:
            remove_tunnel_endpoint(ident)
            old=normalize_rebuild_config(ident,previous,previous)
            create_instance(old) if old['transport']=='backhaul' else create_native(old)
        except Exception as rollback:
            raise RuntimeError(str(error)+' · بازگردانی سمت قبلی کامل نشد: '+str(rollback)) from error
        raise RuntimeError(str(error)+' · سمت قبلی بازگردانده شد.') from error

def _replace_host_value(value,old,new):
    if not isinstance(value,str):return value,False
    old=old.strip("[]");new=new.strip("[]")
    if value.strip("[]")==old:return new,True
    if value.startswith("[") and "]" in value:
        host,tail=value[1:].split("]",1)
        if host==old:return f"[{new}]{tail}",True
    if ":" in value:
        host,port=value.rsplit(":",1)
        if host==old and port.isdigit():return f"{new}:{port}",True
    return value,False

def _rewrite_tunnel_host(config,old,new):
    updated=dict(config);changed=False;local_changed=False;peer_changed=False
    for key in ("outer_local","outer_peer","peer","listen","endpoint"):
        if key in updated:
            value,did=_replace_host_value(updated[key],old,new)
            if did:
                updated[key]=value;changed=True
                if key=="outer_local":local_changed=True
                if key=="outer_peer":peer_changed=True
    if config.get("transport",config.get("kind"))=="sit-isatap":
        for field,outer,did in (("inner_local","outer_local",local_changed),("inner_peer","outer_peer",peer_changed)):
            value=updated.get(field)
            if did and isinstance(value,str) and "5efe:" in value.lower():
                try:
                    current=ipaddress.ip_interface(value);host=ipaddress.IPv4Address(updated[outer]);number=(int(current.ip)&~0xffffffff)|(0x5efe<<32)|int(host)
                    updated[field]=str(ipaddress.IPv6Interface((ipaddress.IPv6Address(number),current.network.prefixlen)));changed=True
                except (ValueError,KeyError):pass
    return updated,changed

def update_server_host(server_id,new_host,new_user=None,new_proxy_id=None,password="",new_location=None,auto_geoip=True,new_proxy_line_id=None):
    servers={s["id"]:s for s in server_rows()}
    current=servers.get(server_id)
    if not current:raise ValueError("server not found")
    old_host=current["host"]
    new_user=current["user"] if new_user is None else new_user
    new_proxy_id=current.get("proxy_server_id","") if new_proxy_id is None else new_proxy_id
    new_proxy_line_id=current.get('proxy_line_id','') if new_proxy_line_id is None else new_proxy_line_id
    new_location=current.get("location","abroad") if new_location is None else new_location
    geoip_result=None;geoip_error=""
    if not isinstance(new_host,str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.:-]{0,252}",new_host):raise ValueError("آدرس سرور نامعتبر است")
    if not isinstance(new_user,str) or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.-]{0,31}",new_user):raise ValueError("نام کاربری SSH نامعتبر است")
    if not isinstance(new_proxy_id,str):raise ValueError("سرور پروکسی نامعتبر است")
    if not isinstance(new_proxy_line_id,str):raise ValueError('خط پروکسی نامعتبر است')
    if new_proxy_id and new_proxy_line_id:raise ValueError('برای SSH فقط یک مسیر پروکسی انتخاب کن')
    if new_proxy_line_id:
        proxy_line(new_proxy_line_id)
        state=privileged({'op':'xray-config','id':'xray','action':'status'})
        if not state.get('active'):raise ValueError('خط پروکسی روی سرور مرکزی فعال نیست')
    if new_location not in ("iran","abroad"):raise ValueError("موقعیت سرور باید ایران یا خارج باشد")
    if auto_geoip:
        try:
            geoip_result=geoip_location(new_host)
            new_location=geoip_result["location"]
        except Exception as e:geoip_error=str(e)
    if new_proxy_id:
        proxy=servers.get(new_proxy_id)
        if not proxy or new_proxy_id==server_id:raise ValueError("سرور پروکسی باید از فهرست انتخاب شود و با مقصد فرق کند")
        if proxy.get("proxy_server_id") or proxy.get('proxy_line_id'):raise ValueError("زنجیرهٔ پروکسی SSH بیش از یک مرحله پشتیبانی نمی‌شود")
    candidate={**current,"host":new_host,"user":new_user,"proxy_server_id":new_proxy_id,'proxy_line_id':new_proxy_line_id,"location":new_location}
    connection_unchanged=all(candidate.get(k)==current.get(k) for k in ("host","user","proxy_server_id","proxy_line_id"))
    unchanged=connection_unchanged and new_location==current.get("location","abroad") and bool(auto_geoip)==bool(current.get("auto_geoip",1)) and (not auto_geoip or (current.get("geoip_host")==new_host and current.get("geo_latitude") is not None and current.get("geo_longitude") is not None))
    geo_values=(geoip_result["country_code"],geoip_result["country_name"],geoip_result["city"],geoip_result["latitude"],geoip_result["longitude"]) if geoip_result else ((current.get("geo_country_code"),current.get("geo_country_name"),current.get("geo_city"),current.get("geo_latitude"),current.get("geo_longitude")) if new_host==old_host else (None,None,None,None,None))
    geoip_host=new_host if geoip_result else (current.get("geoip_host","") if new_host==old_host else "")
    password=str(password or "")
    if len(password)>1024:raise ValueError("گذرواژه SSH بیش از حد طولانی است")
    if unchanged and not password:return {"ok":True,"location":new_location,"geoip":geoip_result,"geoip_error":geoip_error,"updated_tunnels":0,"updated_endpoints":0,"restarted_endpoints":0,"unchanged":True}
    if connection_unchanged and not password:
        with db() as c:c.execute("UPDATE servers SET location=?,auto_geoip=?,geoip_host=?,geo_country_code=?,geo_country_name=?,geo_city=?,geo_latitude=?,geo_longitude=? WHERE id=?",(new_location,int(auto_geoip),geoip_host,*geo_values,server_id))
        return {"ok":True,"server":server_id,"location":new_location,"geoip":geoip_result,"geoip_error":geoip_error,"updated_tunnels":0,"updated_endpoints":0,"restarted_endpoints":0}
    if password:
        identity=pathlib.Path(current.get("identity", ""))
        public=pathlib.Path(str(identity)+".pub")
        if public.is_file():pub=public.read_text().strip()
        else:
            derive=subprocess.run(["ssh-keygen","-y","-f",str(identity)],capture_output=True,text=True,timeout=15)
            if derive.returncode:raise RuntimeError("کلید مدیریتی عمومی قابل‌خواندن نیست؛ کلید SSH را دوباره ثبت کن یا گذرواژه را خالی بگذار")
            pub=derive.stdout.strip()
        quoted=shlex.quote(pub)
        command=f"umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qxF {quoted} ~/.ssh/authorized_keys || printf '%s\\n' {quoted} >> ~/.ssh/authorized_keys; chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys"
        try:password_ssh(candidate,command,password)
        except Exception as e:raise RuntimeError("گذرواژهٔ SSH تأیید نشد یا نصب کلید مدیریتی روی حساب جدید ناموفق بود: "+str(e)) from e
    probe=subprocess.run(ssh_argv(candidate)+["true"],capture_output=True,text=True,timeout=25)
    if probe.returncode:raise RuntimeError("اتصال SSH با IP، کاربر و پراکسی جدید برقرار نشد؛ اطلاعات ذخیره نشدند: "+(probe.stderr or probe.stdout)[-800:])
    dependents=[s for s in servers.values() if s["id"]!=server_id and s.get("proxy_server_id")==server_id]
    previous_connection={k:current.get(k,"") for k in ("host","user","proxy_server_id","proxy_line_id","location","auto_geoip","geoip_host","geo_country_code","geo_country_name","geo_city","geo_latitude","geo_longitude")}
    with db() as c:c.execute("UPDATE servers SET host=?,user=?,proxy_server_id=?,proxy_line_id=?,location=?,auto_geoip=?,geoip_host=?,geo_country_code=?,geo_country_name=?,geo_city=?,geo_latitude=?,geo_longitude=? WHERE id=?",(new_host,new_user,new_proxy_id,new_proxy_line_id,new_location,int(auto_geoip),geoip_host,*geo_values,server_id))
    endpoints=[];applied=[]
    try:
        servers={s["id"]:s for s in server_rows()}
        for dependent in dependents:
            result=subprocess.run(ssh_argv(servers[dependent["id"]])+["true"],capture_output=True,text=True,timeout=25)
            if result.returncode:raise RuntimeError(f"تغییر اتصال {server_id} دسترسی سرور عبوری {dependent['id']} را قطع می‌کند: "+(result.stderr or result.stdout)[-600:])
        if new_host!=old_host:
            for item in rows():
                try:config=tunnel_config(item["id"])
                except Exception as e:raise RuntimeError(f"خواندن تنظیم تونل {item['id']} ناموفق بود: {e}")
                patched,changed=_rewrite_tunnel_host(config,old_host,new_host)
                if changed:endpoints.append(("local",None,item["id"],config,patched))
            for sid,srv in servers.items():
                try:
                    listing=server_remote(srv,{"op":"list"})
                    for item in listing.get("items",[]):
                        tid=item.get("id")
                        if not tid:continue
                        config=server_remote(srv,{"op":"config","id":tid})
                        patched,changed=_rewrite_tunnel_host(config,old_host,new_host)
                        if changed:endpoints.append((sid,srv,tid,config,patched))
                except Exception as e:
                    raise RuntimeError(f"وضعیت تونل‌های سرور {sid} بررسی نشد؛ برای جلوگیری از باقی‌ماندن IP قدیمی، تغییر اتصال برگردانده شد: {e}")
        for sid,srv,tid,before,after in endpoints:
            data={**after,"id":tid}
            if sid=="local":update_tunnel(data)
            else:server_remote(srv,{"op":"update","data":data})
            applied.append((sid,srv,tid,before))
    except Exception as error:
        rollback_errors=[]
        for sid,srv,tid,before in reversed(applied):
            try:
                if sid=="local":update_tunnel({**before,"id":tid})
                else:server_remote(srv,{"op":"update","data":{**before,"id":tid}})
            except Exception as rollback:rollback_errors.append(f"{sid}/{tid}: {rollback}")
        with db() as c:c.execute("UPDATE servers SET host=?,user=?,proxy_server_id=?,proxy_line_id=?,location=?,auto_geoip=?,geoip_host=?,geo_country_code=?,geo_country_name=?,geo_city=?,geo_latitude=?,geo_longitude=? WHERE id=?",(previous_connection["host"],previous_connection["user"],previous_connection["proxy_server_id"],previous_connection["proxy_line_id"],previous_connection["location"],previous_connection["auto_geoip"],previous_connection["geoip_host"],previous_connection["geo_country_code"],previous_connection["geo_country_name"],previous_connection["geo_city"],previous_connection["geo_latitude"],previous_connection["geo_longitude"],server_id))
        suffix=("؛ بازگردانی ناقص: "+" | ".join(rollback_errors)) if rollback_errors else ""
        raise RuntimeError("به‌روزرسانی اتصال سرور ناموفق شد؛ تغییر اتصال و تونل‌های انجام‌شده برگردانده شدند: "+str(error)+suffix)
    return {"ok":True,"server":server_id,"old_host":old_host,"host":new_host,"user":new_user,"proxy_server_id":new_proxy_id,'proxy_line_id':new_proxy_line_id,"location":new_location,"geoip":geoip_result,"geoip_error":geoip_error,"updated_tunnels":len({x[2] for x in endpoints}),"updated_endpoints":len(endpoints),"restarted_endpoints":len(endpoints),"unavailable_servers":[]}

def server(host,port):
    global MESH_EVENT_COORDINATOR
    try:ipaddress.ip_address(host)
    except ValueError as e:raise ValueError("bind host must be an IP address") from e
    class H(BaseHTTPRequestHandler):
        def setup(self):
            conn=self.request
            try:
                conn.settimeout(10);prefix=conn.recv(3,socket.MSG_PEEK|socket.MSG_WAITALL)
                if prefix.startswith(b'\x16\x03'):
                    cert=pathlib.Path('/etc/tunnelmgr/panel-tls/fullchain.pem');key=pathlib.Path('/etc/tunnelmgr/panel-tls/privkey.pem')
                    if not cert.is_file() or not key.is_file():raise OSError('TLS is not configured')
                    context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.minimum_version=ssl.TLSVersion.TLSv1_2
                    context.load_cert_chain(str(cert),str(key));self.request=context.wrap_socket(conn,server_side=True,do_handshake_on_connect=True)
                self.request.settimeout(None)
            except Exception:
                conn.close();raise
            super().setup()
        def send(self,status,obj,ctype="application/json; charset=utf-8"):
            b=obj if isinstance(obj,bytes) else json.dumps(obj,ensure_ascii=False).encode();self.send_response(status);self.send_header("Content-Type",ctype);self.send_header("Cache-Control","no-store");self.send_header("Content-Length",str(len(b)));self.send_header("X-Content-Type-Options","nosniff")
            if self.is_secure():self.send_header("Strict-Transport-Security","max-age=15552000")
            self.end_headers();self.wfile.write(b)
        def is_secure(self):
            if isinstance(self.connection,ssl.SSLSocket):return True
            try:return ipaddress.ip_address(self.client_address[0]).is_loopback and self.headers.get('X-Forwarded-Proto','').lower()=='https'
            except ValueError:return False
        def parse_request(self):
            if not super().parse_request():return False
            if self.is_secure():return True
            try:
                peer=ipaddress.ip_address(self.client_address[0])
                # Local services (including the Telegram bot) call the panel
                # over loopback. SSH port forwards also terminate here, with
                # SSH providing transport encryption for the browser session.
                if peer.is_loopback:return True
                tls=json.loads(pathlib.Path('/var/lib/tunnelmgr/panel-tls-status.json').read_text())
                domain=tls.get('domain','');port=int(tls.get('port',0))
                cert=pathlib.Path('/etc/tunnelmgr/panel-tls/fullchain.pem');key=pathlib.Path('/etc/tunnelmgr/panel-tls/privkey.pem')
                if tls.get('state')!='ready' or not cert.is_file() or not key.is_file() or not re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}',domain) or not 1024<=port<=65535:return True
                target=self.path if self.path.startswith('/') and not self.path.startswith('//') and not any(ord(c)<32 for c in self.path) else '/'
                self.send_response(308,'Permanent Redirect');self.send_header('Location',f'https://{domain}:{port}{target}');self.send_header('Cache-Control','no-store');self.send_header('Content-Length','0');self.end_headers();self.close_connection=True
                return False
            except Exception:pass
            try:remote=not ipaddress.ip_address(self.client_address[0]).is_loopback
            except ValueError:remote=True
            if remote:
                host=self.headers.get('Host','').strip()
                if host and re.fullmatch(r'(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::\d{1,5})?',host):
                    target=self.path if self.path.startswith('/') and not self.path.startswith('//') and not any(ord(c)<32 for c in self.path) else '/'
                    self.send_response(308,'Permanent Redirect');self.send_header('Location',f'https://{host}{target}');self.send_header('Cache-Control','no-store');self.send_header('Content-Length','0');self.end_headers();self.close_connection=True
                    return False
            return True
        def body(self):
            n=int(self.headers.get("Content-Length","0"))
            if n<1 or n>65536:raise ValueError("body must be 1..65536 bytes")
            return json.loads(self.rfile.read(n))
        def role(self):
            from http.cookies import SimpleCookie
            cookie=SimpleCookie(self.headers.get("Cookie",""))
            morsel=cookie.get("tunnelmgr_session")
            if not morsel:return None
            value=morsel.value; entry=SESSIONS.get(value)
            if not entry:return None
            if entry['expires']<time.time():SESSIONS.pop(value,None);return None
            if entry.get('telegram_id') and entry.get('telegram_role') in ('admin','viewer'):
                try:
                    config=load_telegram_miniapp_config()
                    current=telegram_miniapp_role(config,entry['telegram_id'])
                except (OSError,ValueError,TypeError,KeyError,json.JSONDecodeError):
                    current=None
                if current!=entry['telegram_role']:
                    SESSIONS.pop(value,None)
                    return None
                return current
            with db() as c:account_row=c.execute("SELECT role,totp_enabled FROM accounts WHERE name=?",(entry['name'],)).fetchone()
            if not account_row:SESSIONS.pop(value,None);return None
            if account_row['role']=='admin' and not account_row['totp_enabled'] and entry['name']!='avatun-telegram':return 'mfa_setup'
            if account_row['totp_enabled'] and not entry.get('mfa_verified'):return 'mfa_verify'
            return account_row['role']
        def session(self):
            from http.cookies import SimpleCookie
            cookie=SimpleCookie(self.headers.get("Cookie",""));m=cookie.get("tunnelmgr_session")
            entry=SESSIONS.get(m.value) if m else None
            return entry if entry and entry['expires']>=time.time() else None
        def session_cookie(self,token):
            secure='; Secure' if self.is_secure() else '';entry=SESSIONS.get(token,{})
            max_age=max(0,int(entry.get('expires',time.time()+43200)-time.time()))
            self.send_header('Set-Cookie',f'tunnelmgr_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age}{secure}')
        def do_GET(self):
            from urllib.parse import urlsplit, parse_qs
            request=urlsplit(self.path)
            route=request.path
            if route=="/telegram-miniapp":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/telegram-miniapp.html"
                if not f.is_file():return self.send(404,{"error":"Telegram Mini App is not installed"})
                return self.send(200,f.read_bytes(),"text/html; charset=utf-8")
            if route=="/":
                # Older bookmarks may still append credentials to the panel URL.
                # Never keep those credentials in the address bar or access logs.
                query=parse_qs(request.query,keep_blank_values=True)
                if "password" in query or "username" in query:
                    self.send_response(302);self.send_header("Location","/#settings");self.send_header("Cache-Control","no-store");self.send_header("Content-Length","0");self.end_headers();return
                f=pathlib.Path(__file__).resolve().parents[1]/"web/index.html";return self.send(200,f.read_bytes(),"text/html; charset=utf-8")
            if route=="/assets/Yekan.woff2":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/Yekan.woff2";return self.send(200,f.read_bytes(),"font/woff2")
            if route=="/assets/ui-language.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/ui-language.js"
                if not f.is_file():return self.send(404,{"error":"Language asset is not installed"})
                return self.send(200,f.read_bytes(),"text/javascript; charset=utf-8")
            if route=="/assets/panel-theme.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/panel-theme.js"
                if not f.is_file():return self.send(404,{"error":"Panel asset is not installed"})
                return self.send(200,f.read_bytes(),"text/javascript; charset=utf-8")
            if route=="/assets/ui-locale.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/ui-locale.js"
                if not f.is_file():return self.send(404,{"error":"Panel asset is not installed"})
                return self.send(200,f.read_bytes(),"text/javascript; charset=utf-8")
            if route=="/assets/panel-app.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/panel-app.js"
                if not f.is_file():return self.send(404,{"error":"Panel asset is not installed"})
                return self.send(200,f.read_bytes(),"text/javascript; charset=utf-8")
            if route=="/assets/telegram-miniapp.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/telegram-miniapp.js"
                if not f.is_file():return self.send(404,{"error":"Telegram Mini App asset is not installed"})
                return self.send(200,f.read_bytes(),"text/javascript; charset=utf-8")
            if route in ("/assets/avatun-logo.png",):
                f=pathlib.Path(__file__).resolve().parents[1]/"web"/route.lstrip("/");return self.send(200,f.read_bytes(),"image/png")
            if route=="/assets/world_neon_4096x2048.svg":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/world_neon_4096x2048.svg";return self.send(200,f.read_bytes(),"image/svg+xml")
            if route in ("/assets/mesh-central.svg", "/assets/mesh-iran.svg", "/assets/mesh-abroad.svg", "/assets/mesh-proxy.svg"):
                f=pathlib.Path(__file__).resolve().parents[1]/"web"/route.lstrip("/");return self.send(200,f.read_bytes(),"image/svg+xml")
            if route=="/admin":
                self.send_response(302);self.send_header("Location","/#accounts");self.send_header("Content-Length","0");self.end_headers();return
            if route=="/health":return self.send(200,{"ok":True})
            if route=="/api/v1/auth/session":
                s=self.session();return self.send(200,{"ok":bool(s),"username":s['name'] if s else None,"role":self.role() if s else None})
            role=self.role()
            if not role:return self.send(401,{"error":"sign in required"})
            if role in ('mfa_setup','mfa_verify') and route not in ('/api/v1/auth/mfa','/api/v1/settings/panel-tls'):
                return self.send(403,{"error":"Complete multi-factor authentication before using the panel"})
            if route=="/api/v1/servers/resources/events":
                self.send_response(200);self.send_header('Content-Type','text/event-stream; charset=utf-8');self.send_header('Cache-Control','no-cache, no-store');self.send_header('Connection','keep-alive');self.send_header('X-Accel-Buffering','no')
                if self.is_secure():self.send_header('Strict-Transport-Security','max-age=15552000')
                self.end_headers();last_revision=-1
                try:
                    while True:
                        if self.role() in (None,'mfa_setup','mfa_verify'):
                            self.wfile.write(b'event: auth-expired\ndata: {}\n\n');self.wfile.flush();return
                        with MONITOR_RESOURCES_CONDITION:
                            if MONITOR_RESOURCES_REVISION==last_revision:
                                MONITOR_RESOURCES_CONDITION.wait_for(lambda:MONITOR_RESOURCES_REVISION!=last_revision,timeout=15)
                            revision=MONITOR_RESOURCES_REVISION
                            resources=[dict(item) for item in MONITOR_RESOURCES]
                        if revision==last_revision:self.wfile.write(b': keepalive\n\n')
                        else:
                            data=json.dumps({'revision':revision,'items':resources},ensure_ascii=False,separators=(',',':')).encode()
                            self.wfile.write(b'event: resources\ndata: '+data+b'\n\n');last_revision=revision
                        self.wfile.flush()
                except (BrokenPipeError,ConnectionResetError,OSError):return
            if route=="/api/v1/tunnels/events":
                self.send_response(200);self.send_header('Content-Type','text/event-stream; charset=utf-8');self.send_header('Cache-Control','no-cache, no-store');self.send_header('Connection','keep-alive');self.send_header('X-Accel-Buffering','no')
                if self.is_secure():self.send_header('Strict-Transport-Security','max-age=15552000')
                self.end_headers();last_revision=-1
                try:
                    while True:
                        if self.role() in (None,'mfa_setup','mfa_verify'):
                            self.wfile.write(b'event: auth-expired\ndata: {}\n\n');self.wfile.flush();return
                        with MONITOR_TUNNELS_CONDITION:
                            if MONITOR_TUNNELS_REVISION==last_revision:
                                MONITOR_TUNNELS_CONDITION.wait_for(lambda:MONITOR_TUNNELS_REVISION!=last_revision,timeout=15)
                            revision=MONITOR_TUNNELS_REVISION
                            health=dict(MONITOR_TUNNELS)
                            statuses=[dict(row,tunnels=[dict(item) for item in row.get('tunnels',[])]) for row in MONITOR_SERVERS]
                        with SHARED_MESH_STATUS_LOCK:
                            cached_mesh=dict(SHARED_MESH_STATUS)
                        if revision==last_revision:self.wfile.write(b': keepalive\n\n')
                        else:
                            tunnels=[{'id':ident,'server_id':'local','health':value} for ident,value in health.items()]
                            for status in statuses:
                                if status.get('id')=='local':continue
                                tunnels.extend({'id':item.get('id'),'server_id':status['id'],'health':item.get('health'),'live':item.get('live')} for item in status.get('tunnels',[]) if item.get('id'))
                            mesh={key:cached_mesh[key] for key in ('installed','applied','ready','nodes','links','node_count','link_count','active_link_count','route_count','stale','stale_reason') if key in cached_mesh}
                            data=json.dumps({'revision':revision,'checked_at':int(time.time()),'tunnels':tunnels,'servers':[{'id':item.get('id'),'reachable':item.get('reachable')} for item in statuses],'mesh':mesh if mesh.get('nodes') is not None and mesh.get('links') is not None else None},ensure_ascii=False,separators=(',',':')).encode()
                            self.wfile.write(b'event: tunnels\ndata: '+data+b'\n\n');last_revision=revision
                        self.wfile.flush()
                except (BrokenPipeError,ConnectionResetError,OSError):return
            if route=="/api/v1/auth/mfa":
                session=self.session()
                with db() as c:row=c.execute("SELECT role,totp_enabled,totp_pending,totp_pending_at FROM accounts WHERE name=?",(session['name'],)).fetchone()
                return self.send(200,{'username':session['name'],'enabled':bool(row['totp_enabled']),'required':row['role']=='admin','setup_pending':bool(row['totp_pending'] and row['totp_pending_at']>=int(time.time())-600),'https_required':not isinstance(self.connection,ssl.SSLSocket)})
            if route=="/api/v1/github/overview":
                try:return self.send(200,github_dashboard_status())
                except Exception as e:return self.send(502,{'error':str(e)[:200]})
            if route=="/api/v1/settings/github":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                return self.send(200,{'configured':(BASE/'github-dashboard-token.enc').is_file(),'repository':f'{GITHUB_DASHBOARD_OWNER}/{GITHUB_DASHBOARD_REPOSITORY}'})
            if route=="/api/v1/settings/panel-tls":
                if role not in ("admin","mfa_setup"):return self.send(403,{"error":"admin role required"})
                try:return self.send(200,privileged({'op':'panel-tls','id':'panel-tls','action':'status'}))
                except Exception as e:return self.send(502,{'error':str(e)})
            if route=="/api/v1/settings/telegram":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:return self.send(200,privileged({'op':'telegram-config','id':'telegram-config','action':'status'}))
                except Exception as e:return self.send(502,{'error':str(e)})
            if route=="/api/v1/settings/theme":
                session=self.session();return self.send(200,{'palette':account_theme(session['name'])})
            if route=="/api/v1/updates":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:return self.send(200,github_update_status())
                except Exception as e:return self.send(502,{'error':str(e)})
            if route=="/api/v1/telegram/snapshot":
                with MONITOR_LOCK:
                    health=dict(MONITOR_TUNNELS)
                    statuses=[dict(item) for item in MONITOR_SERVERS]
                    resources=[dict(item) for item in MONITOR_RESOURCES]
                local=[dict(item,server_id="local",health=health.get(item["id"],{"state":"unknown"}),traffic=traffic_totals('tunnel',item['id'])) for item in rows()]
                remote=[dict(tunnel,server_id=status["id"],traffic=traffic_totals('tunnel',tunnel['id'])) for status in statuses if status["id"]!="local" for tunnel in status.get("tunnels",[])]
                servers=[{k:v for k,v in server.items() if k!="identity"}|{"has_identity":bool(server.get("identity"))} for server in server_rows()]
                return self.send(200,{"servers":servers,"statuses":statuses,"tunnels":[*local,*remote],"resources":resources})
            if route=="/api/v1/forwards":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                from urllib.parse import parse_qs
                server_id=parse_qs(self.path.partition("?")[2]).get("server_id",["local"])[0]
                if server_id!="local" and not ID.fullmatch(server_id):return self.send(400,{"error":"invalid server id"})
                return self.send(200,{"items":attach_forward_traffic(forward_rows()),"service":forward_service_status(server_id)})
            if route=="/api/v1/proxy-lines":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                if request.query=='view=map':return self.send(200,{'items':proxy_line_summaries()})
                try:return self.send(200,{'items':proxy_line_summaries(),'service':privileged({'op':'xray-config','id':'xray','action':'status'})})
                except Exception as e:return self.send(502,{'error':str(e)})
            if route=="/api/v1/proxy-forwards":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                server_id=parse_qs(request.query).get('server_id',['local'])[0]
                if server_id=='all':return self.send(200,{'items':proxy_forward_rows(),'service':None})
                if server_id!='local' and not ID.fullmatch(server_id):return self.send(400,{'error':'invalid server id'})
                service=privileged({'op':'xray-config','id':'xray','action':'status'}) if server_id=='local' else None
                if server_id!='local':
                    server=next((item for item in server_rows() if item['id']==server_id),None)
                    if not server:return self.send(404,{'error':'server not found'})
                    try:service=server_remote(server,{'op':'xray-config','action':'status'})
                    except Exception as e:service={'ok':False,'active':False,'state':'unreachable','error':str(e)}
                return self.send(200,{'items':[item for item in proxy_forward_rows() if item.get('server_id','local')==server_id],'service':service})
            if route=="/api/v1/tunnels/snapshot":
                with MONITOR_LOCK:
                    health=dict(MONITOR_TUNNELS)
                    statuses=list(MONITOR_SERVERS)
                local=attach_speedtests([dict(item,server_id="local",health=health.get(item["id"],{"state":"unknown"}),traffic=traffic_totals('tunnel',item['id'])) for item in rows()])
                remote=attach_speedtests([dict(item,server_id=status["id"],traffic=traffic_totals('tunnel',item['id'])) for status in statuses if status["id"]!="local" for item in status.get("tunnels",[])])
                return self.send(200,{"items":[*local,*remote]})
            if route=="/api/v1/tunnels/pango-capabilities":return self.send(200,pango_engine.CAPABILITIES)
            if route=="/api/v1/tunnels":return self.send(200,{"items":attach_speedtests([dict(item,traffic=traffic_totals('tunnel',item['id'])) for item in rows()])})
            if route=="/api/v1/servers":
                settings=resource_report_settings()
                metrics=resource_report_metrics()
                return self.send(200,{"items":[{k:v for k,v in s.items() if k!="identity"}|{"has_identity":bool(s.get("identity")),"telegram_resources_enabled":settings.get(s['id'],True),"telegram_resource_metrics":metrics.get(s['id'],list(RESOURCE_REPORT_METRICS))} for s in server_rows()]})
            if route=="/api/v1/geoip/local":
                try:
                    result=geoip_location()
                    return self.send(200,{k:v for k,v in result.items() if k!="ip"})
                except Exception as e:return self.send(200,{"error":str(e)})
            if route=="/api/v1/servers/status":
                with MONITOR_LOCK:statuses=[dict(item,tunnels=attach_speedtests(item.get("tunnels",[]))) for item in MONITOR_SERVERS]
                return self.send(200,{"items":statuses})
            if route=="/api/v1/mesh/routed-apply-status":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                return self.send(200,ROUTED_MESH_APPLY_OPERATION.status())
            if route=="/api/v1/mesh/layout":
                if server_rows():return self.send(200,load_mesh_layout())
                shared_path=BASE/"shared-mesh-view.json"
                try:
                    snapshot=json.loads(shared_path.read_text())
                    positions=snapshot.get('positions',{}) if isinstance(snapshot,dict) and snapshot.get('schema')==1 else {}
                    return self.send(200,{'schema':1,'positions':positions,'updated_at':int(snapshot.get('generated_at') or 0)})
                except (OSError,ValueError,TypeError,json.JSONDecodeError):return self.send(200,{'schema':1,'positions':{}})
            if route=="/api/v1/mesh/shared-view":
                # The central panel owns the interactive topology. Only a
                # managed slave should replace its local map with this view.
                if server_rows():return self.send(200,{'available':False,'reason':'central'})
                path=BASE/"shared-mesh-view.json"
                if not path.is_file():return self.send(200,{'available':False})
                try:
                    snapshot=json.loads(path.read_text())
                    if not isinstance(snapshot,dict) or snapshot.get('schema')!=1 or snapshot.get('source')!='central':raise ValueError('invalid shared Mesh view file')
                    return self.send(200,{'available':True,'snapshot':snapshot})
                except (OSError,ValueError,json.JSONDecodeError) as error:return self.send(500,{'error':str(error)[:200]})
            if route=="/api/v1/servers/resources":
                settings=resource_report_settings()
                metrics=resource_report_metrics()
                with MONITOR_LOCK:resources=[dict(item,telegram_resources_enabled=settings.get(item['id'],True),telegram_resource_metrics=metrics.get(item['id'],list(RESOURCE_REPORT_METRICS))) for item in MONITOR_RESOURCES]
                return self.send(200,{"items":resources})
            bits=route.strip("/").split("/")
            if len(bits)==7 and bits[:3]==["api","v1","servers"] and bits[4]=="tunnels" and bits[6]=="config":
                if self.role() not in ("admin","operator"):return self.send(403,{"error":"insufficient permissions"})
                srv=next((x for x in server_rows() if x["id"]==bits[3]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                try:return self.send(200,server_remote(srv,{"op":"config","id":bits[5]}))
                except Exception as e:return self.send(400,{"error":str(e)})
            if len(bits)==7 and bits[:3]==["api","v1","servers"] and bits[4]=="tunnels" and bits[6]=="logs":
                if self.role() not in ("admin","operator"):return self.send(403,{"error":"insufficient permissions"})
                srv=next((x for x in server_rows() if x["id"]==bits[3]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                if not ID.fullmatch(bits[5]):return self.send(400,{"error":"invalid id"})
                try:return self.send(200,server_remote(srv,{"op":"logs","id":bits[5]}))
                except Exception as e:return self.send(400,{"error":str(e)})
            if len(bits)==5 and bits[:3]==["api","v1","tunnels"] and bits[4]=="config":
                if self.role() not in ("admin","operator"):return self.send(403,{"error":"insufficient permissions"})
                ident=bits[3]
                if not ID.fullmatch(ident):return self.send(400,{"error":"invalid id"})
                try:return self.send(200,tunnel_config(ident))
                except Exception as e:return self.send(404 if "unknown tunnel" in str(e) else 400,{"error":str(e)})
            if len(bits)==5 and bits[:3]==["api","v1","servers"] and bits[4]=="tunnels":
                srv=next((x for x in server_rows() if x["id"]==bits[3]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                try:return self.send(200,{"items":server_remote(srv,{"op":"list"})})
                except Exception as e:return self.send(502,{"error":str(e)})
            if len(bits)==4 and bits[:3]==["api","v1","tunnels"]:
                ident=bits[3]
                if not ID.fullmatch(ident):return self.send(400,{"error":"invalid id"})
                item=find(ident)
                if not item:return self.send(404,{"error":"not found"})
                try:
                    native=item["metadata"].get("native_profile")
                    pango=item["metadata"].get("manager")=="Pango"
                    response=privileged({"op":"pango","id":ident,"action":"status"} if pango else {"op":"profile","group":"network","id":native,"action":"status"} if native else {"op":"status","id":ident})
                    if "error" in response:return self.send(502,{"error":response["error"],"item":item})
                    item["live"]={"active":response.get("active",False)} if pango else {"active":"ActiveState=active" in response.get("output","")} if native else response["status"]
                    interface=tunnel_interface(item)
                    item['interface_addresses']=interface_ip_addresses(interface) if interface else []
                    item['tun_addresses']=item['interface_addresses']
                    with MONITOR_LOCK:health=MONITOR_TUNNELS.get(ident)
                    item["health"]=health if health is not None else tunnel_health(item)
                    item["speedtest"]=tunnel_speedtest_rows().get(ident)
                    item["traffic"]=traffic_totals('tunnel',ident)
                    return self.send(200,item)
                except Exception as e:return self.send(502,{"error":str(e),"item":item})
            if len(bits)==5 and bits[:3]==["api","v1","tunnels"] and bits[4]=="logs":
                ident=bits[3]
                if not ID.fullmatch(ident):return self.send(400,{"error":"invalid id"})
                if not find(ident):return self.send(404,{"error":"not found"})
                try:
                    item=find(ident)
                    response=privileged({"op":"pango","id":ident,"action":"logs"} if item.get("metadata",{}).get("manager")=="Pango" else {"op":"logs","id":ident})
                    if "error" in response:return self.send(502,response)
                    return self.send(200,{"id":ident,"logs":response.get("logs","")})
                except Exception as e:return self.send(502,{"error":str(e)})
            return self.send(404,{"error":"not found"})
        def do_POST(self):
            if self.path=="/api/v1/telegram/miniapp/auth":
                try:
                    data=self.body();init_data=data.get('init_data')
                    config=load_telegram_miniapp_config()
                    verified=verify_init_data(init_data,config['bot_token'])
                    user_id=verified['user_id'];mini_role=telegram_miniapp_role(config,user_id)
                    if mini_role is None:return self.send(403,{'error':'این حساب تلگرام برای Mini App مجاز نیست.'})
                    token=_new_session('avatun-telegram',mini_role,True)
                    SESSIONS[token].update({'telegram_id':user_id,'telegram_role':mini_role})
                    self.send_response(200);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.session_cookie(token)
                    payload=json.dumps({'ok':True,'role':mini_role,'telegram_id':user_id,'display_name':str((verified.get('user') or {}).get('first_name') or '')[:80]},ensure_ascii=False).encode();self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload);return
                except (OSError,ValueError,KeyError,TypeError,json.JSONDecodeError) as e:
                    return self.send(401,{'error':str(e)[:180]})
            if self.path=="/api/v1/auth/login":
                try:
                    data=self.body();name=data.get("username","");password=data.get("password","")
                    with db() as c:row=c.execute("SELECT role,digest,totp_enabled FROM accounts WHERE name=?",(name,)).fetchone()
                    if not row or not verify_password(password,row["digest"]):return self.send(401,{"error":"نام کاربری یا گذرواژه نادرست است"})
                    if row['totp_enabled']:
                        if not isinstance(self.connection,ssl.SSLSocket):return self.send(400,{'error':'برای ورود دومرحله‌ای باید پنل را با HTTPS باز کنی.'})
                        challenge=secrets.token_urlsafe(32);PENDING_LOGINS[challenge]={'name':name,'role':row['role'],'expires':time.time()+300,'attempts':0}
                        return self.send(200,{'ok':True,'mfa_required':True,'challenge':challenge,'username':name})
                    service_account=name=='avatun-telegram'
                    session=_new_session(name,row["role"],row['role']!='admin' or service_account)
                    self.send_response(200);self.send_header("Content-Type","application/json; charset=utf-8");self.send_header("Cache-Control","no-store")
                    self.session_cookie(session)
                    role='mfa_setup' if row['role']=='admin' and not service_account else row['role']
                    payload=json.dumps({"ok":True,"username":name,"role":role,'mfa_setup_required':role=='mfa_setup'},ensure_ascii=False).encode();self.send_header("Content-Length",str(len(payload)));self.end_headers();self.wfile.write(payload);return
                except Exception as e:return self.send(400,{"error":str(e)})
            if self.path=="/api/v1/auth/mfa/verify":
                try:
                    if not isinstance(self.connection,ssl.SSLSocket):return self.send(400,{'error':'برای ورود دومرحله‌ای باید پنل را با HTTPS باز کنی.'})
                    data=self.body();challenge=data.get('challenge','');pending=PENDING_LOGINS.get(challenge)
                    if not pending or pending['expires']<time.time():PENDING_LOGINS.pop(challenge,None);return self.send(401,{'error':'درخواست ورود منقضی شده؛ دوباره وارد شو.','restart_login':True})
                    pending['attempts']+=1
                    if pending['attempts']>5:PENDING_LOGINS.pop(challenge,None);return self.send(429,{'error':'تعداد تلاش‌ها زیاد شد؛ دوباره وارد شو.'})
                    with db() as c:
                        c.execute('BEGIN IMMEDIATE');row=c.execute('SELECT role,totp_secret,totp_enabled,totp_last_step,recovery_codes FROM accounts WHERE name=?',(pending['name'],)).fetchone()
                        if not row or not row['totp_enabled']:PENDING_LOGINS.pop(challenge,None);return self.send(401,{'error':'احراز هویت دومرحله‌ای در این حساب فعال نیست.','restart_login':True})
                        last_step=row['totp_last_step'];secret=_mfa_open(row['totp_secret']);matched=_totp_match(secret,data.get('code',''),last_step)
                        if matched=='replay':return self.send(401,{'error':'این کد قبلاً استفاده شده؛ صبر کن کد برنامه عوض شود و کد تازه را وارد کن.'})
                        if matched is not None:c.execute('UPDATE accounts SET totp_last_step=? WHERE name=?',(matched,pending['name']))
                        else:
                            codes=json.loads(row['recovery_codes'] or '[]');remaining=_recovery_consume(codes,data.get('code',''))
                            if remaining is None:return self.send(401,{'error':'کد برنامه نادرست است؛ کد تازه را وارد کن یا از کد بازیابی استفاده کن.'})
                            c.execute('UPDATE accounts SET recovery_codes=? WHERE name=?',(json.dumps(remaining),pending['name']))
                    PENDING_LOGINS.pop(challenge,None);session=_new_session(pending['name'],pending['role'],True)
                    self.send_response(200);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.session_cookie(session)
                    payload=json.dumps({'ok':True,'username':pending['name'],'role':pending['role']}).encode();self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload);return
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/auth/logout":
                from http.cookies import SimpleCookie
                cookie=SimpleCookie(self.headers.get("Cookie",""));m=cookie.get("tunnelmgr_session")
                if m:SESSIONS.pop(m.value,None)
                self.send_response(200);self.send_header("Content-Type","application/json");self.send_header("Set-Cookie","tunnelmgr_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"+('; Secure' if isinstance(self.connection,ssl.SSLSocket) else ''));self.send_header("Content-Length","11");self.end_headers();self.wfile.write(b'{"ok":true}');return
            role=self.role()
            if not role:return self.send(401,{"error":"unauthorized"})
            if role in ('mfa_setup','mfa_verify') and self.path!='/api/v1/auth/mfa' and not (role=='mfa_setup' and self.path=='/api/v1/settings/panel-tls'):
                return self.send(403,{'error':'Complete multi-factor authentication before using the panel'})
            if self.path=="/api/v1/mesh/layout":
                if role not in ('admin','operator'):return self.send(403,{'error':'insufficient permissions'})
                if not server_rows():return self.send(403,{'error':'Mesh layout is managed by the central panel'})
                try:return self.send(200,store_mesh_layout(self.body()))
                except (OSError,ValueError,TypeError) as error:return self.send(400,{'error':str(error)[:180]})
            if self.path=="/api/v1/auth/mfa":
                try:
                    if not isinstance(self.connection,ssl.SSLSocket):return self.send(400,{'error':'برای فعال‌سازی یا مدیریت TOTP باید پنل را با HTTPS باز کنی.'})
                    data=self.body();session=self.session();name=session['name'];action=data.get('action')
                    with db() as c:
                        c.execute('BEGIN IMMEDIATE');row=c.execute('SELECT role,digest,totp_secret,totp_pending,totp_pending_at,totp_enabled,totp_last_step,recovery_codes FROM accounts WHERE name=?',(name,)).fetchone()
                        if not row:return self.send(401,{'error':'account no longer exists'})
                        if action=='begin':
                            if row['totp_enabled']:raise ValueError('ورود دومرحله‌ای از قبل فعال است؛ کدهای بازیابی را بچرخان یا از مدیر بخواه آن را بازنشانی کند.')
                            if role!='mfa_setup' and not verify_password(data.get('current_password',''),row['digest']):raise ValueError('گذرواژهٔ فعلی درست نیست.')
                            secret=base64.b32encode(secrets.token_bytes(20)).decode().rstrip('=')
                            uri='otpauth://totp/'+urllib.parse.quote('avaTUN:'+name,safe='')+'?'+urllib.parse.urlencode({'secret':secret,'issuer':'avaTUN','algorithm':'SHA1','digits':6,'period':30})
                            qr=_qr_svg(uri);c.execute('UPDATE accounts SET totp_pending=?,totp_pending_at=? WHERE name=?',(_mfa_seal(secret),int(time.time()),name))
                            return self.send(200,{'ok':True,'secret':secret,'qr_svg_base64':qr})
                        if action=='confirm':
                            if not row['totp_pending'] or row['totp_pending_at']<int(time.time())-600:raise ValueError('مهلت راه‌اندازی تمام شده؛ دوباره شروع کن.')
                            secret=_mfa_open(row['totp_pending']);matched=_totp_match(secret,data.get('code',''))
                            if matched is None:raise ValueError('کد برنامه درست نیست یا ساعت دستگاه هماهنگ نیست.')
                            plain_codes,hashed_codes=_recovery_codes();c.execute('UPDATE accounts SET totp_secret=totp_pending,totp_pending="",totp_pending_at=0,totp_enabled=1,totp_last_step=?,recovery_codes=? WHERE name=?',(matched,json.dumps(hashed_codes),name))
                            session_token=next((k for k,v in SESSIONS.items() if v is session),None);session['mfa_verified']=True;session['expires']=time.time()+12*3600
                            for key,entry in SESSIONS.items():
                                if entry.get('name')==name and key!=session_token:entry['mfa_verified']=False
                            self.send_response(200);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store')
                            if session_token:self.session_cookie(session_token)
                            payload=json.dumps({'ok':True,'enabled':True,'role':row['role'],'recovery_codes':plain_codes}).encode();self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload);return
                        if action=='verify-session':
                            if not row['totp_enabled']:raise ValueError('ورود دومرحله‌ای برای این حساب فعال نیست.')
                            secret=_mfa_open(row['totp_secret']);matched=_totp_match(secret,data.get('code',''),row['totp_last_step'])
                            if matched=='replay':raise ValueError('این کد قبلاً استفاده شده؛ کد تازه یا کد بازیابی را وارد کن.')
                            if matched is not None:c.execute('UPDATE accounts SET totp_last_step=? WHERE name=?',(matched,name))
                            else:
                                codes=json.loads(row['recovery_codes'] or '[]');remaining=_recovery_consume(codes,data.get('code',''))
                                if remaining is None:raise ValueError('کد نادرست است یا قبلاً استفاده شده.')
                                c.execute('UPDATE accounts SET recovery_codes=? WHERE name=?',(json.dumps(remaining),name))
                            session['mfa_verified']=True;session['expires']=time.time()+12*3600
                            token=next((k for k,v in SESSIONS.items() if v is session),None)
                            self.send_response(200);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store')
                            if token:self.session_cookie(token)
                            payload=json.dumps({'ok':True,'username':name,'role':row['role']}).encode();self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload);return
                        if action=='rotate-recovery':
                            if not row['totp_enabled']:raise ValueError('ورود دومرحله‌ای برای این حساب فعال نیست.')
                            matched=_totp_match(_mfa_open(row['totp_secret']),data.get('code',''),row['totp_last_step'])
                            if matched=='replay':raise ValueError('این کد قبلاً استفاده شده؛ کد تازه را وارد کن.')
                            if matched is None:raise ValueError('کد برنامه درست نیست یا قبلاً استفاده شده.')
                            plain_codes,hashed_codes=_recovery_codes();c.execute('UPDATE accounts SET totp_last_step=?,recovery_codes=? WHERE name=?',(matched,json.dumps(hashed_codes),name))
                            return self.send(200,{'ok':True,'recovery_codes':plain_codes})
                        if action=='disable':
                            if row['role']=='admin':raise ValueError('برای مدیر، ورود دومرحله‌ای اجباری است.')
                            if not verify_password(data.get('current_password',''),row['digest']):raise ValueError('گذرواژهٔ فعلی درست نیست.')
                            matched=_totp_match(_mfa_open(row['totp_secret']),data.get('code',''),row['totp_last_step'])
                            if matched=='replay':raise ValueError('این کد قبلاً استفاده شده؛ کد تازه را وارد کن.')
                            if not row['totp_enabled'] or matched is None:raise ValueError('کد برنامه درست نیست یا قبلاً استفاده شده.')
                            c.execute("UPDATE accounts SET totp_secret='',totp_pending='',totp_pending_at=0,totp_enabled=0,totp_last_step=-1,recovery_codes='[]' WHERE name=?",(name,))
                            session['mfa_verified']=True
                            return self.send(200,{'ok':True,'enabled':False})
                        raise ValueError('عملیات MFA نامعتبر است.')
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/settings/panel-tls":
                if role not in ("admin","mfa_setup"):return self.send(403,{"error":"admin role required"})
                try:
                    data=self.body();result=privileged({'op':'panel-tls','id':'panel-tls','action':'apply','domain':data.get('domain'),'email':data.get('email'),'port':data.get('port')},timeout=30)
                    if result.get('error'):return self.send(400,result)
                    return self.send(202,result)
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/settings/telegram":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:
                    data=self.body()
                    result=privileged({'op':'telegram-config','id':'telegram-config','action':'save',
                        'bot_token':data.get('bot_token',''),'admin_ids':data.get('admin_ids')})
                    if result.get('error'):return self.send(400,result)
                    return self.send(202,result)
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/settings/github":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                if not self.is_secure():return self.send(400,{'error':'برای ذخیرهٔ توکن GitHub، پنل را با HTTPS باز کن.'})
                try:
                    data=self.body();action=data.get('action','connect')
                    if action=='disconnect':result=save_github_dashboard_token('')
                    elif action=='connect':result=save_github_dashboard_token(data.get('token',''))
                    else:raise ValueError('عملیات GitHub نامعتبر است.')
                    return self.send(200,result)
                except Exception as e:return self.send(400,{'error':str(e)[:240]})
            if self.path=="/api/v1/settings/theme":
                if role not in ("admin","operator","viewer"):return self.send(403,{"error":"sign in required"})
                try:
                    data=self.body();session=self.session()
                    return self.send(200,{'ok':True,'palette':set_account_theme(session['name'],data.get('palette','teal'))})
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/servers/resources":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:
                    data=self.body();server_id=data.get('server_id','');enabled=data.get('telegram_resources_enabled');metrics=data.get('telegram_resource_metrics')
                    if not isinstance(server_id,str) or (enabled is not None and not isinstance(enabled,bool)) or (metrics is not None and not isinstance(metrics,list)):raise ValueError('تنظیم گزارش منابع نامعتبر است')
                    if enabled is not None:set_resource_report_enabled(server_id,enabled)
                    if metrics is not None:set_resource_report_metrics(server_id,metrics)
                    settings=resource_report_settings();selected=resource_report_metrics().get(server_id,list(RESOURCE_REPORT_METRICS))
                    with MONITOR_LOCK:resources=[dict(item) for item in MONITOR_RESOURCES]
                    return self.send(200,{'ok':True,'server_id':server_id,'telegram_resources_enabled':settings.get(server_id,True),'telegram_resource_metrics':selected,'items':resources})
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/updates":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:
                    data=self.body()
                    action=data.get('action')
                    if action not in ('check','apply'):raise ValueError('عملیات به‌روزرسانی نامعتبر است.')
                    result=privileged({'op':'github-update','id':'github-update','action':'start' if action=='apply' else 'check'},timeout=20)
                    if result.get('error'):return self.send(400,result)
                    return self.send(202,result)
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/proxy-lines":
                if role!="admin":return self.send(403,{'error':'admin role required'})
                try:
                    data=self.body();action=data.get('action')
                    if action=='create':return self.send(201,create_proxy_line(data.get('id',''),data.get('link','')))
                    if action=='delete':return self.send(200,delete_proxy_line(data.get('id','')))
                    raise ValueError('عملیات خط پروکسی نامعتبر است')
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/proxy-forwards":
                if role!="admin":return self.send(403,{'error':'admin role required'})
                try:
                    data=self.body();action=data.get('action');server_id=data.get('server_id','local')
                    if action in ('create','update'):
                        result=save_proxy_forward(data,action)
                        return self.send(201 if action=='create' else 200,result)
                    if action=='delete':return self.send(200,delete_proxy_forward(data.get('id',''),server_id))
                    raise ValueError('عملیات فوروارد خط پروکسی نامعتبر است')
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/forwards":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                FORWARD_LOCK.acquire()
                try:
                    data=self.body();action=data.get("action");ident=data.get("id","");server_id=data.get("server_id","local")
                    if not isinstance(server_id,str) or (server_id!="local" and not ID.fullmatch(server_id)):raise ValueError("شناسهٔ سرور شنود نامعتبر است")
                    if server_id!="local" and not any(s["id"]==server_id for s in server_rows()):raise ValueError("سرور شنود در فهرست مدیریت‌شده‌ها نیست")
                    if action=="set-enabled":
                        return self.send(200,set_forward_enabled(ident,server_id,data.get("enabled")))
                    if action in ("create","update"):
                        if server_id=="local":available_tunnels=rows()
                        else:
                            target=next(s for s in server_rows() if s["id"]==server_id)
                            available_tunnels=server_remote(target,{"op":"list"}).get("items",[])
                            if not isinstance(available_tunnels,list):raise ValueError("فهرست تونل‌های سرور انتخاب‌شده معتبر نیست")
                        cleanup=prune_missing_forward_backends_locked(server_id,{item.get("id") for item in available_tunnels if isinstance(item,dict)})
                        config=normalize_forward(data,server_id,allow_missing_backends=action=="update")
                        current=forward_rows();exists=next((x for x in current if x["id"]==config["id"]),None)
                        if action=="create" and exists:raise ValueError("این شناسه از قبل ثبت شده است")
                        if action=="update" and (not exists or exists.get("server_id","local")!=server_id):raise ValueError("قانون پورت‌فوروارد روی این سرور پیدا نشد")
                        if exists and "enabled" not in data:config["enabled"]=exists.get("enabled",True)
                        desired=[x for x in current if x.get("server_id","local")==server_id and x["id"]!=config["id"]]+[config]
                        apply_forward_set(server_id,desired)
                        with db() as c:c.execute("INSERT INTO port_forwards(id,config) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config",(config["id"],json.dumps(config)))
                        return self.send(201 if action=="create" else 200,{"ok":True,"item":config,"ha_cleanup":cleanup})
                    if action=="delete":
                        if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError("شناسهٔ قانون نامعتبر است")
                        current=forward_rows();existing=next((x for x in current if x["id"]==ident),None)
                        if not existing or existing.get("server_id","local")!=server_id:raise ValueError("قانون پورت‌فوروارد روی این سرور پیدا نشد")
                        desired=[x for x in current if x.get("server_id","local")==server_id and x["id"]!=ident]
                        apply_forward_set(server_id,desired)
                        with db() as c:c.execute("DELETE FROM port_forwards WHERE id=?",(ident,))
                        return self.send(200,{"ok":True})
                    raise ValueError("عملیات پورت‌فوروارد نامعتبر است")
                except Exception as e:return self.send(400,{"error":str(e)})
                finally:FORWARD_LOCK.release()
            remote_update=re.fullmatch(r"/api/v1/servers/([a-z0-9][a-z0-9_-]{0,47})/tunnels/([a-z0-9][a-z0-9_-]{0,47})/update",self.path)
            if remote_update:
                if role not in ("admin","operator"):return self.send(403,{"error":"insufficient permissions"})
                srv=next((x for x in server_rows() if x["id"]==remote_update[1]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                try:
                    data=self.body();data["id"]=remote_update[2]
                    return self.send(200,server_remote(srv,{"op":"update","data":data}))
                except Exception as e:return self.send(400,{"error":str(e)})
            local_update=re.fullmatch(r"/api/v1/tunnels/([a-z0-9][a-z0-9_-]{0,47})/update",self.path)
            if local_update:
                if role not in ("admin","operator"):return self.send(403,{"error":"insufficient permissions"})
                try:
                    data=self.body();data["id"]=local_update[1]
                    return self.send(200,update_tunnel(data))
                except Exception as e:return self.send(400,{"error":str(e)})
            remote_secret=re.fullmatch(r"/api/v1/servers/([a-z0-9][a-z0-9_-]{0,47})/secrets",self.path)
            if remote_secret:
                if role not in ("admin","operator"):return self.send(403,{"error":"insufficient permissions"})
                srv=next((x for x in server_rows() if x["id"]==remote_secret[1]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                try:
                    data=self.body();ident=data.get("id","");action=data.get("action")
                    if not isinstance(ident,str) or not ID.fullmatch(ident) or action not in ("create","delete"):raise ValueError("invalid secret request")
                    kind=data.get("kind","token")
                    if kind not in ("token","psk"):raise ValueError("invalid secret kind")
                    result=server_remote(srv,{"op":"secret","id":ident,"action":action,"kind":kind,"value":data.get("value")})
                    return self.send(201 if action=="create" else 200,result)
                except Exception as e:return self.send(400,{"error":str(e)})
            remote_create=re.fullmatch(r"/api/v1/servers/([a-z0-9][a-z0-9_-]{0,47})/tunnels/(native|backhaul|pango)",self.path)
            if remote_create:
                if role!="admin" and role!="operator":return self.send(403,{"error":"insufficient permissions"})
                srv=next((x for x in server_rows() if x["id"]==remote_create[1]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                try:
                    data=self.body();data["transport"]=remote_create[2] if remote_create[2] in ('backhaul','pango') else data.get("transport")
                    result=server_remote(srv,{"op":"create","data":data})
                    queue_mesh_reconcile('tunnel-created:'+srv['id']+':'+str(result.get('id',data.get('id',''))))
                    return self.send(201,result)
                except Exception as e:return self.send(400,{"error":str(e)})
            remote_op=re.fullmatch(r"/api/v1/servers/([a-z0-9][a-z0-9_-]{0,47})/tunnels/([a-z0-9_-]{1,48})/(start|stop|restart|health|delete)",self.path)
            if remote_op:
                if role not in ("admin","operator"):return self.send(403,{"error":"insufficient permissions"})
                srv=next((x for x in server_rows() if x["id"]==remote_op[1]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                try:
                    if remote_op[3]=='restart':
                        data=self.body();return self.send(200,rebuild_tunnel_pair(remote_op[2],data.get('servers')))
                    cleanup=remove_tunnel_from_forward_backends(remote_op[1],remote_op[2]) if remote_op[3]=='delete' else None
                    result=server_remote(srv,{"op":"operate","id":remote_op[2],"action":remote_op[3]})
                    if remote_op[3]=="delete" and result.get("ok"):queue_mesh_reconcile("tunnel-deleted:"+srv["id"]+":"+remote_op[2])
                    if cleanup:result["ha_cleanup"]=cleanup
                    return self.send(200,result)
                except Exception as e:return self.send(400,{"error":str(e)})
            if self.path=="/api/v1/servers":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:
                    data=self.body();action=data.get("action");ident=data.get("id","")
                    if action=="geoip":return self.send(200,{"ok":True,**geoip_location(data.get("host",""))})
                    if action in ("update-host","update-connection"):
                        if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError("شناسه سرور نامعتبر است")
                        host=data.get("host","")
                        if not isinstance(host,str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.:-]{0,252}",host):raise ValueError("آدرس سرور نامعتبر است")
                        current=next((x for x in server_rows() if x["id"]==ident),None)
                        if not current:raise ValueError("سرور پیدا نشد")
                        user=data.get("user",current["user"]);proxy_id=data.get("proxy_server_id",current.get("proxy_server_id",""));proxy_line_id=data.get('proxy_line_id',current.get('proxy_line_id',''));password=data.get("ssh_password","");location=data.get("location",current.get("location","abroad"));auto_geoip=data.get("auto_geoip",bool(current.get("auto_geoip",1)))
                        if not isinstance(user,str) or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.-]{0,31}",user):raise ValueError("نام کاربری SSH نامعتبر است")
                        if not isinstance(proxy_id,str):raise ValueError("سرور پروکسی نامعتبر است")
                        if not isinstance(proxy_line_id,str):raise ValueError('خط پروکسی نامعتبر است')
                        if not isinstance(password,str):raise ValueError("گذرواژه SSH نامعتبر است")
                        if not isinstance(auto_geoip,bool):raise ValueError("گزینهٔ GeoIP نامعتبر است")
                        return self.send(200,update_server_host(ident,host,user,proxy_id,password,location,auto_geoip,proxy_line_id))
                    if action=="add":
                        host=data.get("host","");user=data.get("user","root");identity=data.get("identity","");proxy_id=data.get("proxy_server_id","");proxy_line_id=data.get('proxy_line_id','');location=data.get("location","abroad")
                        auto_geoip=data.get("auto_geoip",True)
                        if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError("شناسه سرور نامعتبر است")
                        if not isinstance(host,str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.:-]{0,252}",host):raise ValueError("آدرس سرور نامعتبر است")
                        if not isinstance(user,str) or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.-]{0,31}",user):raise ValueError("نام کاربری SSH نامعتبر است")
                        if not isinstance(proxy_id,str):raise ValueError("سرور پروکسی نامعتبر است")
                        if not isinstance(proxy_line_id,str):raise ValueError('خط پروکسی نامعتبر است')
                        if proxy_id and proxy_line_id:raise ValueError('برای SSH فقط یک مسیر پروکسی انتخاب کن')
                        if proxy_line_id:
                            proxy_line(proxy_line_id)
                            state=privileged({'op':'xray-config','id':'xray','action':'status'})
                            if not state.get('active'):raise ValueError('خط پروکسی روی سرور مرکزی فعال نیست')
                        if location not in ("iran","abroad"):raise ValueError("موقعیت سرور باید ایران یا خارج باشد")
                        if not isinstance(auto_geoip,bool):raise ValueError("گزینهٔ GeoIP نامعتبر است")
                        geoip_result=None;geoip_error=""
                        try:
                            if auto_geoip:
                                geoip_result=geoip_location(host)
                                location=geoip_result["location"]
                        except Exception as e:geoip_error=str(e)
                        if proxy_id:
                            proxy=next((x for x in server_rows() if x["id"]==proxy_id),None)
                            if not proxy or proxy_id==ident:raise ValueError("سرور پروکسی باید از قبل ثبت شده باشد و با مقصد فرق کند")
                            if proxy.get("proxy_server_id") or proxy.get('proxy_line_id'):raise ValueError("سرور پروکسی انتخابی خودش نباید از پروکسی دیگری عبور کند")
                        with db() as c:
                            if c.execute("SELECT 1 FROM servers WHERE id=?",(ident,)).fetchone():raise ValueError("شناسه سرور تکراری است")
                        private_key=data.get("identity_key","")
                        if private_key:
                            if not isinstance(private_key,str) or len(private_key)>58000 or "PRIVATE KEY-----" not in private_key[:100]:raise ValueError("فایل کلید خصوصی SSH معتبر نیست")
                            keydir=BASE/"ssh-keys";keydir.mkdir(mode=0o700,parents=True,exist_ok=True);os.chmod(keydir,0o700)
                            keypath=keydir/(ident+".key")
                            fd,tmp=tempfile.mkstemp(prefix=".key-",dir=keydir)
                            try:
                                os.fchmod(fd,0o600)
                                with os.fdopen(fd,"w") as f:f.write(private_key);f.flush();os.fsync(f.fileno())
                                os.replace(tmp,keypath)
                            finally:pathlib.Path(tmp).unlink(missing_ok=True)
                            identity=str(keypath)
                        else:identity=str(pathlib.Path(identity).expanduser().resolve()) if identity else ""
                        if identity:
                            keypath=pathlib.Path(identity)
                            if not keypath.is_file() or not os.access(keypath,os.R_OK):raise ValueError("فایل کلید SSH پیدا نشد یا قابل‌خواندن نیست")
                            try:keypath.relative_to(BASE.resolve())
                            except ValueError:raise ValueError(f"کلید خصوصی را داخل مسیر دادهٔ پنل قرار بده: {BASE}/ssh-keys")
                        elif data.get("ssh_password"):
                            srv=bootstrap_server({"id":ident,"host":host,"user":user,"identity":"","proxy_server_id":proxy_id,'proxy_line_id':proxy_line_id},data["ssh_password"])
                            identity=srv["identity"]
                        else:raise ValueError("گذرواژهٔ SSH یا کلید خصوصی را وارد کن")
                        geo_values=(geoip_result["country_code"],geoip_result["country_name"],geoip_result["city"],geoip_result["latitude"],geoip_result["longitude"]) if geoip_result else (None,None,None,None,None)
                        with db() as c:c.execute("INSERT INTO servers(id,host,user,identity,proxy_server_id,proxy_line_id,location,auto_geoip,geoip_host,geo_country_code,geo_country_name,geo_city,geo_latitude,geo_longitude) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",(ident,host,user,identity,proxy_id,proxy_line_id,location,int(auto_geoip),host if geoip_result else "",*geo_values))
                        if data.get("install"):
                            srv={"id":ident,"host":host,"user":user,"identity":identity,"proxy_server_id":proxy_id,'proxy_line_id':proxy_line_id}
                            try:return self.send(201,{"ok":True,"server":ident,"location":location,"geoip":geoip_result,"geoip_error":geoip_error,"install":install_remote(srv)})
                            except Exception as e:return self.send(502,{"error":f"سرور ثبت شد اما نصب ناموفق بود: {e}"})
                        return self.send(201,{"ok":True,"server":ident,"location":location,"geoip":geoip_result,"geoip_error":geoip_error})
                    if action=="delete":
                        srv=next((x for x in server_rows() if x["id"]==ident),None)
                        if not srv:raise ValueError("سرور پیدا نشد")
                        with FORWARD_LOCK,PROXY_LOCK:
                            result=delete_server_records(srv)
                        try:remove_bootstrap_key(srv)
                        except Exception as error:result['cleanup_warnings'].append(f'SSH key: {error}')
                        return self.send(200,result)
                    raise ValueError("عملیات سرور ناشناخته است")
                except sqlite3.IntegrityError:return self.send(409,{"error":"شناسه سرور تکراری است"})
                except Exception as e:return self.send(400,{"error":str(e)})
            server_action=re.fullmatch(r"/api/v1/servers/([a-z0-9][a-z0-9_-]{0,47})/(test|install)",self.path)
            if server_action:
                if role!="admin":return self.send(403,{"error":"admin role required"})
                srv=next((x for x in server_rows() if x["id"]==server_action[1]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                try:
                    if server_action[2]=="test":
                        p=subprocess.run(ssh_argv(srv)+["true"],capture_output=True,text=True,timeout=20)
                        if p.returncode:raise RuntimeError((p.stderr or p.stdout)[-1200:])
                        return self.send(200,{"ok":True,"reachable":True})
                    return self.send(200,install_remote(srv))
                except Exception as e:return self.send(502,{"error":str(e)})
            operator_action=re.fullmatch(r"/api/v1/tunnels/[a-z0-9_-]+/(start|stop|restart|health|delete)",self.path)
            speedtest_action=re.fullmatch(r"/api/v1/tunnels/([a-z0-9_-]+)/speedtest",self.path)
            operator_create=self.path in ("/api/v1/tunnels/native","/api/v1/tunnels/native-pair","/api/v1/tunnels/backhaul-pair","/api/v1/tunnels/pango-pair","/api/v1/tunnels/rebuild","/api/v1/tunnels/backhaul","/api/v1/tunnels/secrets","/api/v1/tunnels/wireguard-pair","/api/v1/tunnels/openvpn-pair","/api/v1/tunnels/mtu-probe") or bool(speedtest_action) or bool(re.fullmatch(r"/api/v1/servers/[a-z0-9][a-z0-9_-]{0,47}/tunnels/(native|backhaul|pango)",self.path))
            if role!="admin" and (self.path not in ("/api/v1/mesh/plan", "/api/v1/mesh/routed-plan", "/api/v1/mesh/routed-inventory-plan", "/api/v1/mesh/routed-inventory-plan-operation", "/api/v1/mesh/routed-status", "/api/v1/mesh/routed-status-operation", "/api/v1/mesh/routed-delete-status") and not (role=="operator" and (operator_action or operator_create))):
                return self.send(403,{"error":"insufficient permissions"})
            try:
                if speedtest_action:
                    data=self.body()
                    if data.get('id')!=speedtest_action[1]:raise ValueError('speed test tunnel ID does not match request path')
                    with SPEEDTEST_LOCK:return self.send(200,tunnel_speedtest(data))
                if self.path=="/api/v1/admin/accounts":
                    data=self.body()
                    action=data.get("action")
                    with db() as c:
                        if action=="list":return self.send(200,{"items":[dict(r) for r in c.execute("SELECT name,role,totp_enabled FROM accounts ORDER BY name")]})
                        name=data.get("name","")
                        if not ID.fullmatch(name):raise ValueError("Invalid account name")
                        if action=="create" and data.get("role") in ("admin","viewer","operator"):
                            password=data.get("password","")
                            if len(password)<12:raise ValueError("password must contain at least 12 characters")
                            c.execute("INSERT INTO accounts(name,role,digest) VALUES(?,?,?)",(name,data["role"],password_digest(password)))
                            c.commit()
                            return self.send(201,{"ok":True})
                        if action=="mfa-reset":
                            if not c.execute("UPDATE accounts SET totp_secret='',totp_pending='',totp_pending_at=0,totp_enabled=0,totp_last_step=-1,recovery_codes='[]' WHERE name=?",(name,)).rowcount:raise ValueError("unknown account")
                            for key,value in list(SESSIONS.items()):
                                if value.get('name')==name:SESSIONS.pop(key,None)
                            c.commit();return self.send(200,{"ok":True})
                        if action=="password":
                            password=data.get("password","")
                            if len(password)<12:raise ValueError("password must contain at least 12 characters")
                            if not c.execute("UPDATE accounts SET digest=? WHERE name=?",(password_digest(password),name)).rowcount:raise ValueError("unknown account")
                            c.commit();return self.send(200,{"ok":True})
                        if action=="revoke" and c.execute("DELETE FROM accounts WHERE name=?",(name,)).rowcount:
                            c.commit()
                            return self.send(200,{"ok":True})
                        raise ValueError("Unknown account or action")
                if self.path=="/api/v1/admin/profiles":
                    req=self.body()
                    result=privileged({**req,"op":"profile"})
                    return self.send(400 if "error" in result else 200,result)
                if self.path=="/api/v1/mesh/routed-plan":
                    return self.send(200,routed_mesh_plan(**self.body()))
                if self.path=="/api/v1/mesh/routed-inventory-plan":
                    data=self.body()
                    return self.send(202,ROUTED_MESH_PLAN_OPERATION.start(
                        lambda report_progress:routed_mesh_plan_async_worker(report_progress,data)))
                if self.path=="/api/v1/mesh/routed-inventory-plan-operation":
                    return self.send(200,ROUTED_MESH_PLAN_OPERATION.status())
                if self.path=="/api/v1/mesh/routed-status":
                    return self.send(202,ROUTED_MESH_STATUS_OPERATION.start(routed_mesh_status_async_worker))
                if self.path=="/api/v1/mesh/routed-status-operation":
                    return self.send(200,ROUTED_MESH_STATUS_OPERATION.status())
                if self.path=="/api/v1/mesh/routed-apply":
                    return self.send(202,ROUTED_MESH_APPLY_OPERATION.start(self.session()["name"]))
                if self.path=="/api/v1/mesh/routed-apply-cancel":
                    return self.send(200,ROUTED_MESH_APPLY_OPERATION.cancel(self.body().get("id")))
                if self.path=="/api/v1/mesh/routed-apply-status":
                    return self.send(200,ROUTED_MESH_APPLY_OPERATION.status(self.body().get("id")))
                if self.path=="/api/v1/mesh/routed-delete":
                    return self.send(202,ROUTED_MESH_DELETE_OPERATION.start(routed_mesh_delete_async_worker))
                if self.path=="/api/v1/mesh/routed-delete-status":
                    return self.send(200,ROUTED_MESH_DELETE_OPERATION.status())
                match=re.fullmatch(r"/api/v1/mesh/(apply|status)/([a-z0-9][a-z0-9_-]{0,47})",self.path)
                if match:
                    result=privileged({"op":"mesh-"+match[1],"id":match[2]})
                    return self.send((202 if match[1]=="apply" else 200) if result.get("ok") else 400,result)
                if self.path=="/api/v1/mesh/plan":
                    plan=mesh_plan(**self.body())
                    return self.send(200,plan)
                if self.path=="/api/v1/tunnels/secrets":
                    data=self.body();ident=data.get("id","");action=data.get("action")
                    if not isinstance(ident,str) or not ID.fullmatch(ident) or action not in ("create","delete"):raise ValueError("invalid secret request")
                    kind=data.get("kind","token")
                    if kind not in ("token","psk"):raise ValueError("invalid secret kind")
                    result=privileged({"op":"secret","id":ident,"action":action,"kind":kind,"value":data.get("value")})
                    return self.send(201 if action=="create" else 200,result)
                if self.path=="/api/v1/tunnels/mtu-probe":
                    data=self.body()
                    return self.send(200,recommended_tunnel_mtu(data.get("server_a"),data.get("server_b"),data.get("host_a"),data.get("host_b"),data.get("transport")))
                if self.path=="/api/v1/tunnels/backhaul-pair":
                    result=create_backhaul_pair(self.body());queue_mesh_reconcile('tunnel-created:'+str(result.get('id','backhaul')))
                    return self.send(201,result)
                if self.path=="/api/v1/tunnels/pango-pair":
                    data=self.body();result=create_pango_pair(data);queue_mesh_reconcile(('tunnel-changed:' if data.get('action')=='update' else 'tunnel-created:')+str(result.get('id','pango')))
                    return self.send(200 if data.get('action')=='update' else 201,result)
                if self.path=="/api/v1/tunnels/backhaul":
                    result=create_instance(self.body());queue_mesh_reconcile('tunnel-created:'+str(result.get('id','backhaul')))
                    return self.send(201,result)
                if self.path=="/api/v1/tunnels/rebuild":
                    data=self.body()
                    return self.send(200,rebuild_tunnel_pair(data.get('id'),data.get('servers'),data.get('configs'),data.get('operation','restart')))
                if self.path=="/api/v1/tunnels/native-pair":
                    data=self.body();result=create_native_pair(data);queue_mesh_reconcile('tunnel-changed:'+str(result.get('id','native')))
                    return self.send(200 if data.get("action")=="update" else 201,result)
                if self.path=="/api/v1/tunnels/native":
                    result=create_native(self.body());queue_mesh_reconcile('tunnel-created:'+str(result.get('id','native')))
                    return self.send(201,result)
                if self.path=="/api/v1/tunnels/wireguard-pair":
                    result=create_wireguard_pair(self.body());queue_mesh_reconcile('tunnel-created:'+str(result.get('id','wireguard')))
                    return self.send(201,result)
                if self.path=="/api/v1/tunnels/openvpn-pair":
                    result=create_openvpn_pair(self.body());queue_mesh_reconcile('tunnel-created:'+str(result.get('id','openvpn')))
                    return self.send(201,result)
                if self.path=="/api/v1/tunnels/openconnect-pair":return self.send(410,{"error":"OpenConnect has been removed from tunnel creation"})
                bits=self.path.strip("/").split("/")
                if len(bits)==5 and bits[:3]==["api","v1","tunnels"] and bits[4] in ("start","stop","restart","health","delete"):
                    ident,op=bits[3],bits[4]
                    if not ID.fullmatch(ident):return self.send(400,{"error":"invalid id"})
                    if op=='restart':
                        data=self.body();return self.send(200,rebuild_tunnel_pair(ident,data.get('servers')))
                    if not find(ident):return self.send(404,{"error":"not found"})
                    item=find(ident)
                    native=item["metadata"].get("native_profile")
                    cleanup=remove_tunnel_from_forward_backends("local",ident) if op=="delete" else None
                    if op=="restart" and item["metadata"].get("transport")=="ipsec-esp-udp":
                        response=restart_ipsec_pair(ident)
                    elif op=="delete":
                        response=remove_tunnel_endpoint(ident,delete_secret=True)
                    elif item["metadata"].get("manager")=="Pango":
                        response=privileged({"op":"pango","id":ident,"action":op})
                    else:
                        response=privileged({"op":"profile","group":"network","id":native,"action":{"status":"status"}.get(op,op)} if native else {"op":op,"id":ident})
                    if not response.get("ok",op=="status"):return self.send(400,response)
                    if op=="delete":
                        with db() as c:c.execute("DELETE FROM tunnel_speedtests WHERE id=?",(ident,))
                        queue_mesh_reconcile('tunnel-deleted:'+ident)
                    if cleanup:response["ha_cleanup"]=cleanup
                    return self.send(200,{"ok":True,"id":ident,"operation":op,**response})
                return self.send(404,{"error":"not found"})
            except Exception as e:return self.send(400,{"error":str(e)})
        def log_message(self,fmt,*args):
            message=fmt%args
            message=re.sub(r"(?i)(password|token|secret)=([^&\s]+)",r"\1=[redacted]",message)
            print("api:",message,file=sys.stderr)
    print(f"API on http://{host}:{port} and https://{host}:{port}; password authentication enabled",flush=True)
    db().close()
    MESH_EVENT_COORDINATOR=MeshEventCoordinator(
        reconcile_mesh_after_topology_change,
        debounce_seconds=0.25,max_batch_seconds=1.0,
        retry_seconds=(1.0,3.0,8.0,20.0,45.0,90.0),
        on_error=lambda message:print(message,file=sys.stderr,flush=True))
    MESH_EVENT_COORDINATOR.start()
    threading.Thread(target=startup_server_cleanup,name="server-reference-cleanup",daemon=True).start()
    threading.Thread(target=geoip_monitor_loop,name="geoip-monitor",daemon=True).start()
    threading.Thread(target=monitor_loop,name="tunnel-health-monitor",daemon=True).start()
    threading.Thread(target=resource_monitor_loop,name="resource-monitor",daemon=True).start()
    threading.Thread(target=mesh_reconcile_loop,name="mesh-auto-reconcile",daemon=True).start()
    threading.Thread(target=mesh_status_warmup,name="mesh-status-warmup",daemon=True).start()
    threading.Thread(target=mesh_view_sync_loop,name="mesh-view-sync",daemon=True).start()
    ThreadingHTTPServer((host,port),H).serve_forever()

def main():
    p=argparse.ArgumentParser(prog="tunnelctl");s=p.add_subparsers(dest="cmd",required=True)
    s.add_parser("init");s.add_parser("list");a=s.add_parser("api");a.add_argument("--host",default="127.0.0.1");a.add_argument("--port",type=int,default=8765)
    b=s.add_parser("backhaul");b.add_argument("args",nargs=argparse.REMAINDER)
    m=s.add_parser("mesh");ms=m.add_subparsers(dest="mesh_cmd",required=True);mp=ms.add_parser("plan");mp.add_argument("--nodes",required=True);mp.add_argument("--pool",default="10.240.0.0/16");mp.add_argument("--topology",choices=("full","hub"),default="full");mp.add_argument("--hub");mp.add_argument("--direction",choices=("direct","reverse"),default="direct");mp.add_argument("--public-nodes");mp.add_argument("--endpoints",help="comma-separated node=host entries")
    rp=ms.add_parser("routed-plan",help="preview routes for a multi-hop routed mesh JSON document");rp.add_argument("--input",required=True,help="JSON file with nodes and links")
    u=s.add_parser("account");u.add_argument("action",choices=("create","edit","revoke","list","password","mfa-reset"));u.add_argument("name",nargs="?");u.add_argument("--role",choices=("viewer","operator","admin"));u.add_argument("--set-password",action="store_true",help="prompt for a new password (edit only)");u.add_argument("--password",help=argparse.SUPPRESS);u.add_argument("--password-stdin",action="store_true",help=argparse.SUPPRESS)
    n=p.parse_args()
    try:
        if n.cmd=="init":db().close();print(f"initialized {DB}; create the first user with: tunnelctl.py account create admin --role admin")
        elif n.cmd=="account":account(n)
        elif n.cmd=="list":print(json.dumps(rows(),separators=(",",":")))
        elif n.cmd=="api":server(n.host,n.port)
        elif n.cmd=="mesh":
            if n.mesh_cmd=="routed-plan":
                payload=json.loads(pathlib.Path(n.input).read_text())
                print(json.dumps(routed_mesh_plan(**payload),indent=2))
            else:
                public=n.public_nodes.split(",") if n.public_nodes else None
                endpoints={}
                if n.endpoints:
                    for pair in n.endpoints.split(","):
                        node,sep,host=pair.partition("=")
                        if not sep or not node or not host:raise ValueError("endpoints use node=host,node=host")
                        endpoints[node.strip()]=host.strip()
                print(json.dumps(mesh_plan(n.nodes.split(","),n.pool,n.topology,n.hub,n.direction,public,endpoints or None),indent=2))
        elif n.cmd=="backhaul":
            if n.args[:1]==["create"]:
                q=argparse.ArgumentParser(add_help=False);q.add_argument("id");q.add_argument("--mode",choices=("server","client"),required=True);ns,rest=q.parse_known_args(n.args[1:]);create_instance({"id":ns.id,"mode":ns.mode,**{}} if not rest else create_from_cli(ns,rest))
            else:
                run(n.args)
                if len(n.args)>1 and n.args[0]=="delete":
                    with db() as c:c.execute("DELETE FROM tunnels WHERE id=?",(n.args[1],))
    except Exception as e:print(f"tunnelctl: {e}",file=sys.stderr);return 1
    return 0

def create_from_cli(ns,rest):
    data={"id":ns.id,"mode":ns.mode};i=0
    while i<len(rest):
        flag=rest[i]
        if not flag.startswith("--"):raise ValueError("unexpected create argument")
        key=flag[2:].replace("-","_")
        if key not in FIELDS:raise ValueError(f"unsupported option {flag}")
        if key in ("accept_udp","proxy_protocol","replace","start"):data[key]=True;i+=1;continue
        if i+1>=len(rest):raise ValueError(f"missing value for {flag}")
        val=rest[i+1]
        if key in ("source_bind","local_ip"):
            data.setdefault(key,[]).append(val)
        else:data[key]=val
        i+=2
    return data
if __name__=="__main__":raise SystemExit(main())
