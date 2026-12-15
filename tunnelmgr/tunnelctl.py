#!/usr/bin/env python3
"""avaTUN API; delegates Backhaul operations to the installed Backhaul manager."""
from __future__ import annotations
import gzip, hashlib
from functools import lru_cache
import base64, hmac, struct
import argparse, getpass, ipaddress, json, math, os, pathlib, re, secrets, shlex, shutil, sqlite3, subprocess, sys, time
import unicodedata
import tarfile, tempfile
import platform
import zlib
import ssl, socket, urllib.request, urllib.parse, urllib.error, signal
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import contextvars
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
import mesh_self_route
import mesh_wg_enrollment as enrollment
import mesh_panel
from ssh_fallback import SSHFallbackRouter, payload_is_read_only, safe_to_retry_via_jump
from mesh_diagnostics import (
    MESH_SNAPSHOT_MAX_RETRIES_PER_READ,
    MESH_SNAPSHOT_MAX_RETRIES_PER_SNAPSHOT,
    MESH_SNAPSHOT_RETRY_DELAY,
    SNAPSHOT_CATEGORY_MARKERS,
    SNAPSHOT_SAFE_CODES,
    MeshSnapshotError,
    format_mesh_snapshot_error,
    has_mesh_host_routes,
    is_transient_snapshot_read_error,
    parse_mesh_profile_status,
    parse_remote_snapshot_error,
    validate_mesh_profile_snapshot,
    verification_failures,
)
from forward_mesh import mesh_address_nodes
from forward_algorithms import is_balancing_algorithm
from server_cleanup import orphaned_server_ids, plan_forward_cleanup, server_proxy_forward_ids
import pango_engine
from telegram_miniapp import allowed_role as telegram_miniapp_role, load_config as load_telegram_miniapp_config, verify_init_data

APP_NAME="avatun"
APP_VERSION="epsilon.15"
BASE=pathlib.Path(os.environ.get("TUNNELMGR_HOME",str(pathlib.Path.home()/".local/share/tunnelmgr")))
DB=BASE/"state.sqlite3"
PANEL_TLS_DIR=pathlib.Path("/etc/tunnelmgr/panel-tls")
GITHUB_DASHBOARD_OWNER="soheil819"
GITHUB_DASHBOARD_REPOSITORY="avameshsystem"
GITHUB_DASHBOARD_CACHE={'expires':0,'value':None}
GITHUB_DASHBOARD_LOCK=threading.Lock()
MANAGER=os.environ.get("BACKHAUL_MANAGER","backhaul-manager")
ID=re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")
SESSIONS={}
PENDING_LOGINS={}
_AUTH_SWEEP_LOCK=threading.Lock()
_AUTH_SWEEPER_NEXT=0.0

def prune_expired_auth():
    global _AUTH_SWEEPER_NEXT
    now=time.time()
    with _AUTH_SWEEP_LOCK:
        stamp=time.monotonic()
        if stamp<_AUTH_SWEEPER_NEXT:return
        _AUTH_SWEEPER_NEXT=stamp+60
        for records in (SESSIONS,PENDING_LOGINS):
            for token,entry in records.copy().items():
                if entry['expires']<now and records.get(token) is entry:records.pop(token,None)
MONITOR_LOCK=threading.Lock();MONITOR_RESOURCES_CONDITION=threading.Condition(MONITOR_LOCK);MONITOR_RESOURCES_REVISION=0;MONITOR_TUNNELS_CONDITION=threading.Condition(MONITOR_LOCK);MONITOR_TUNNELS_REVISION=0;MONITOR_EPOCH=secrets.token_hex(8);MONITOR_TUNNELS={};MONITOR_SERVERS=[];MONITOR_RESOURCES=[]
GEOIP_CACHE={}
FORWARD_LOCK=threading.Lock()
PROXY_LOCK=threading.RLock()
NATIVE_PAIR_LOCK=threading.RLock()
SERVER_HOST_REWRITE_LOCKS={}
SERVER_HOST_REWRITE_LOCKS_GUARD=threading.Lock()
SPEEDTEST_LOCK=threading.Lock()
ROUTED_MESH_APPLY_LOCK=threading.RLock()
_MESH_OPERATION_PHASE=contextvars.ContextVar('mesh_operation_phase',default='')

@contextmanager
def _mesh_phase_scope(phase):
    token=_MESH_OPERATION_PHASE.set(phase)
    try:yield
    finally:_MESH_OPERATION_PHASE.reset(token)
ROUTED_MESH_STATUS_OPERATION=MeshApplyOperation(
    name='routed-mesh-status',phase_prefix='mesh.status')
ROUTED_MESH_PLAN_OPERATION=MeshApplyOperation(
    name='routed-mesh-plan',phase_prefix='mesh.plan')
ROUTED_MESH_DELETE_OPERATION=MeshApplyOperation(
    name='routed-mesh-delete',phase_prefix='mesh.delete')
SHARED_MESH_STATUS_LOCK=threading.Lock()
SHARED_MESH_STATUS={}
SHARED_MESH_STATUS_UPDATED_AT=0
SHARED_MESH_STATUS_PUBLICATION=0
SHARED_MESH_STATUS_LAST_ERROR=None
SHARED_MESH_STATUS_LAST_ATTEMPT=0.0
SHARED_MESH_STATUS_REFRESH_LOCK=threading.Lock()
SHARED_MESH_STATUS_MAX_AGE_SECONDS=120
SHARED_MESH_STATUS_RETRY_SECONDS=15

def cache_shared_mesh_status(result, *, previous_publication=None):
    global MONITOR_TUNNELS_REVISION,SHARED_MESH_STATUS_UPDATED_AT,SHARED_MESH_STATUS_LAST_ERROR
    global SHARED_MESH_STATUS_PUBLICATION
    with SHARED_MESH_STATUS_LOCK:
        if previous_publication is not None and previous_publication!=SHARED_MESH_STATUS_PUBLICATION:
            return None
        SHARED_MESH_STATUS_PUBLICATION=max(SHARED_MESH_STATUS_PUBLICATION+1,time.time_ns()//1_000_000)
        published={**result,'publication':SHARED_MESH_STATUS_PUBLICATION}
        SHARED_MESH_STATUS.clear();SHARED_MESH_STATUS.update(published)
        SHARED_MESH_STATUS_UPDATED_AT=int(time.time())
        SHARED_MESH_STATUS_LAST_ERROR=None
    with MONITOR_TUNNELS_CONDITION:
        MONITOR_TUNNELS_REVISION+=1
        MONITOR_TUNNELS_CONDITION.notify_all()
    return published

def request_mesh_status_refresh(force=False):
    """Coalesce refresh requests and suppress rapid retries after read failures."""
    global SHARED_MESH_STATUS_LAST_ATTEMPT
    with SHARED_MESH_STATUS_REFRESH_LOCK:
        operation=ROUTED_MESH_STATUS_OPERATION.status()
        if operation.get('state') in ('queued','running'):
            return operation
        now=time.monotonic()
        if not force and now-SHARED_MESH_STATUS_LAST_ATTEMPT<SHARED_MESH_STATUS_RETRY_SECONDS:
            return operation
        SHARED_MESH_STATUS_LAST_ATTEMPT=now
        return ROUTED_MESH_STATUS_OPERATION.start(routed_mesh_status_async_worker)

def routed_mesh_status_snapshot(trigger_stale_refresh=True):
    """Return the central cache immediately, with freshness and refresh metadata."""
    with SHARED_MESH_STATUS_LOCK:
        status=dict(SHARED_MESH_STATUS)
        updated_at=SHARED_MESH_STATUS_UPDATED_AT
        last_error=SHARED_MESH_STATUS_LAST_ERROR
    age=max(0,int(time.time())-updated_at) if updated_at else None
    stale=age is None or age>SHARED_MESH_STATUS_MAX_AGE_SECONDS or status.get('stale') is True
    operation=ROUTED_MESH_STATUS_OPERATION.status()
    if trigger_stale_refresh and stale and server_rows():
        operation=request_mesh_status_refresh()
    return {'status':status or None,'updated_at':updated_at or None,'age_seconds':age,
        'stale':stale,'refreshing':operation.get('state') in ('queued','running'),
        'last_error':last_error or (operation.get('error') if operation.get('state')=='failed' else None),
        'refresh':operation}

def mark_shared_mesh_tunnel_loss(server_ids,reason):
    """Fail closed for cached Mesh links when a base tunnel disappears or drops."""
    affected=set(server_ids)
    if not affected:return
    with SHARED_MESH_STATUS_LOCK:
        current=dict(SHARED_MESH_STATUS)
        publication=SHARED_MESH_STATUS_PUBLICATION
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
    cache_shared_mesh_status(status,previous_publication=publication)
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

DB_SCHEMA_VERSION=23

class LatestEventFrame:
    def __init__(self,event):
        self.prefix=f'event: {event}\ndata: '.encode('ascii')
        self.revision=None
        self.payload=None
        self.lock=threading.Lock()

    def encode(self,revision,build):
        with self.lock:
            if self.revision==revision:return self.payload
            payload=self.prefix+json.dumps(build(),ensure_ascii=False,separators=(',',':')).encode()+b'\n\n'
            if self.revision is None or revision>self.revision:
                self.revision,self.payload=revision,payload
            return payload

class ManagedConnection(sqlite3.Connection):
    def __exit__(self,exc_type,exc,tb):
        try:return super().__exit__(exc_type,exc,tb)
        finally:self.close()

def db():
    BASE.mkdir(parents=True,exist_ok=True,mode=0o700)
    connection=sqlite3.connect(DB,factory=ManagedConnection)
    connection.row_factory=sqlite3.Row
    try:
        # Keep schema work out of ordinary reads, including short-lived SSH processes.
        if connection.execute("PRAGMA user_version").fetchone()[0] < DB_SCHEMA_VERSION:
            connection.execute("BEGIN IMMEDIATE")
            if connection.execute("PRAGMA user_version").fetchone()[0] < DB_SCHEMA_VERSION:
                os.chmod(BASE,0o700)
                _migrate_db(connection)
                connection.execute(f"PRAGMA user_version={DB_SCHEMA_VERSION}")
            connection.commit()
        return connection
    except BaseException:
        connection.close()
        raise

def _migrate_db(c):
    from ai_access import migrate as migrate_ai_access
    migrate_ai_access(c)
    from ava_subscriptions import migrate as migrate_ava_subscriptions
    migrate_ava_subscriptions(c)
    from ava_mmd_provider import migrate as migrate_mmd_provider
    migrate_mmd_provider(c)
    from ava_mmd_billing import migrate as migrate_mmd_billing
    migrate_mmd_billing(c)
    c.execute("CREATE TABLE IF NOT EXISTS tunnels(id TEXT PRIMARY KEY,kind TEXT NOT NULL,mode TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,metadata TEXT NOT NULL DEFAULT '{}')")
    legacy=c.execute("SELECT id,metadata FROM tunnels WHERE kind LIKE 'backhaul-%'").fetchall()
    for row in legacy:
        metadata=json.loads(row["metadata"] or "{}")
        if "manager" in metadata:metadata["manager"]="Backhaul"
        c.execute("UPDATE tunnels SET kind='backhaul',metadata=? WHERE id=?",(json.dumps(metadata),row["id"]))
    c.execute("CREATE TABLE IF NOT EXISTS accounts(name TEXT PRIMARY KEY,role TEXT NOT NULL,digest TEXT UNIQUE NOT NULL)")
    from panel_assistant import migrate as migrate_assistant
    migrate_assistant(c)
    c.execute("CREATE TABLE IF NOT EXISTS mobile_admin_devices(token_hash TEXT PRIMARY KEY, name TEXT NOT NULL, auth_stamp TEXT NOT NULL, created INTEGER NOT NULL)")
    c.execute("CREATE INDEX IF NOT EXISTS mobile_admin_devices_by_name ON mobile_admin_devices(name,created)")
    account_columns={r[1] for r in c.execute("PRAGMA table_info(accounts)")}
    for column,definition in (("totp_secret","TEXT NOT NULL DEFAULT ''"),("totp_pending","TEXT NOT NULL DEFAULT ''"),("totp_pending_at","INTEGER NOT NULL DEFAULT 0"),("totp_enabled","INTEGER NOT NULL DEFAULT 0"),("totp_last_step","INTEGER NOT NULL DEFAULT -1"),("recovery_codes","TEXT NOT NULL DEFAULT '[]'"),("theme_palette","TEXT NOT NULL DEFAULT 'teal'"),("layout_theme","TEXT NOT NULL DEFAULT 'classic'")):
        if column not in account_columns:c.execute(f"ALTER TABLE accounts ADD COLUMN {column} {definition}")
    c.execute("""CREATE TRIGGER IF NOT EXISTS revoke_mobile_admin_on_account_update
        AFTER UPDATE OF role,digest,totp_secret,totp_enabled ON accounts
        WHEN OLD.role IS NOT NEW.role OR OLD.digest IS NOT NEW.digest OR
             OLD.totp_secret IS NOT NEW.totp_secret OR OLD.totp_enabled IS NOT NEW.totp_enabled
        BEGIN DELETE FROM mobile_admin_devices WHERE name=OLD.name; END""")
    c.execute("""CREATE TRIGGER IF NOT EXISTS revoke_mobile_admin_on_account_delete
        AFTER DELETE ON accounts BEGIN DELETE FROM mobile_admin_devices WHERE name=OLD.name; END""")
    c.execute("CREATE TABLE IF NOT EXISTS mesh_self_route_results(server_id TEXT PRIMARY KEY,request_id TEXT NOT NULL,result TEXT NOT NULL)")
    c.execute("CREATE TABLE IF NOT EXISTS server_host_rewrites(server_id TEXT PRIMARY KEY,old_host TEXT NOT NULL,new_host TEXT NOT NULL,status TEXT NOT NULL,phase TEXT NOT NULL DEFAULT 'discovering',error TEXT NOT NULL DEFAULT '',attempts INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
    rewrite_columns={r[1] for r in c.execute("PRAGMA table_info(server_host_rewrites)")}
    if 'phase' not in rewrite_columns:c.execute("ALTER TABLE server_host_rewrites ADD COLUMN phase TEXT NOT NULL DEFAULT 'discovering'")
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
def resource_report_settings():
    return resource_report_config()[0]

RESOURCE_REPORT_METRICS=('cpu','memory','swap','disk','network')

def normalize_resource_metrics(value):
    if isinstance(value,str):
        try:value=json.loads(value)
        except (TypeError,ValueError):value=[]
    if not isinstance(value,(list,tuple,set)):value=[]
    return [name for name in RESOURCE_REPORT_METRICS if name in {str(item) for item in value}]

def resource_report_config():
    with db() as c:
        config=c.execute("""
            SELECT ids.id,COALESCE(cfg.telegram_enabled,1),cfg.metrics
            FROM (SELECT id FROM servers UNION SELECT 'local'
                  UNION SELECT server_id FROM resource_report_settings) AS ids
            LEFT JOIN resource_report_settings AS cfg ON cfg.server_id=ids.id
        """).fetchall()
    return ({row[0]:bool(row[1]) for row in config},
            {row[0]:normalize_resource_metrics(row[2]) if row[2] is not None
             else list(RESOURCE_REPORT_METRICS) for row in config})

def resource_report_metrics():
    return resource_report_config()[1]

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

def account_layout_theme(name):
    with db() as c:
        row=c.execute("SELECT layout_theme FROM accounts WHERE name=?",(name,)).fetchone()
    return (row['layout_theme'] if row and row['layout_theme'] in {'classic','atlas'} else 'classic')

def set_account_layout_theme(name,theme):
    if theme not in {'classic','atlas'}:raise ValueError('تم چیدمان نامعتبر است')
    with db() as c:
        if not c.execute("UPDATE accounts SET layout_theme=? WHERE name=?",(theme,name)).rowcount:raise ValueError('حساب کاربری پیدا نشد')
        c.commit()
    return theme

GITHUB_UPDATE_STATUS_PATH=pathlib.Path('/var/lib/tunnelmgr/github-update.json')
BACKHAUL_UPGRADE_NOTICE_PATH=pathlib.Path('/opt/tunnelmgr-backhaul-upgrade-skipped')

def github_update_status():
    path=GITHUB_UPDATE_STATUS_PATH
    try:data=json.loads(path.read_text()) if path.is_file() else {}
    except (OSError,ValueError):data={}
    if not data:
        data={'current_version':APP_VERSION,'latest_version':None,'update_available':False,
              'state':'checking','checked_at':None,'error':None}
    data['current_version']=APP_VERSION
    data['backhaul_upgrade_skipped']=BACKHAUL_UPGRADE_NOTICE_PATH.is_file()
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

def _mobile_outage_events(after, limit=50, latest=False):
    location=pathlib.Path(os.environ.get('TUNNELMGR_TELEGRAM_STATE_DB',str(BASE/'telegram.sqlite3')))
    if not location.is_file():return {'ready':False,'items':[],'cursor':after,'has_more':False}
    reader=sqlite3.connect(location.resolve().as_uri()+'?mode=ro', uri=True, timeout=1)
    reader.row_factory=sqlite3.Row
    try:
        table=reader.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mobile_outage_events'").fetchone()
        if not table:return {'ready':False,'items':[],'cursor':after,'has_more':False}
        direction='DESC' if latest else 'ASC'
        rows=reader.execute('SELECT id,kind,target,state,occurred,started FROM mobile_outage_events WHERE id>? ORDER BY id '+direction+' LIMIT ?', (after,limit+1)).fetchall()
        items=[dict(row) for row in rows[:limit]]
        return {'ready':True,'items':items,'cursor':max((item['id'] for item in items),default=after),'has_more':len(rows)>limit}
    finally:reader.close()

def _device_hash(token):
    return hashlib.sha256(token.encode('ascii')).hexdigest() if isinstance(token,str) and re.fullmatch(r'[A-Za-z0-9_-]{43}',token) else None

def _device_stamp(account):
    return hashlib.sha256(json.dumps([account['digest'], account['totp_secret'], account['totp_enabled']],separators=(',',':')).encode()).hexdigest()

def _device_account(conn, token_hash, name=None):
    row=conn.execute("""SELECT accounts.*, mobile_admin_devices.auth_stamp FROM mobile_admin_devices
        JOIN accounts USING(name) WHERE token_hash=?""",(token_hash,)).fetchone()
    if not row or (name is not None and row['name']!=name) or row['role']!='admin':return None
    return row if hmac.compare_digest(row['auth_stamp'],_device_stamp(row)) else None

def _issue_mobile_admin_device(name, expected_stamp):
    token=secrets.token_urlsafe(32)
    token_hash=_device_hash(token)
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        account=c.execute('SELECT * FROM accounts WHERE name=?',(name,)).fetchone()
        if not account or account['role']!='admin' or not hmac.compare_digest(expected_stamp,_device_stamp(account)):return None
        c.execute('INSERT INTO mobile_admin_devices VALUES(?,?,?,?)',(token_hash,name,expected_stamp,time.time_ns()))
        c.execute('DELETE FROM mobile_admin_devices WHERE name=? AND token_hash NOT IN (SELECT token_hash FROM mobile_admin_devices WHERE name=? ORDER BY created DESC LIMIT 20)',(name,name))
    return token

def _new_session(name,role,mfa_verified=True):
    prune_expired_auth()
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
def find(ident):
    with db() as c:row=c.execute("SELECT * FROM tunnels WHERE id=?",(ident,)).fetchone()
    return dict(row,metadata=json.loads(row['metadata'])) if row else None

def tunnel_speedtest_rows():
    with db() as c:return {row['id']:json.loads(row['result']) for row in c.execute('SELECT id,result FROM tunnel_speedtests')}

def save_tunnel_speedtest(ident,result):
    with db() as c:c.execute('INSERT INTO tunnel_speedtests(id,result,checked_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET result=excluded.result,checked_at=excluded.checked_at',(ident,json.dumps(result,ensure_ascii=False),int(result.get('checked_at',time.time()))))

def attach_speedtests(items):
    results=tunnel_speedtest_rows()
    return [dict(item,speedtest=results.get(item.get('id'))) for item in items]

def _traffic_summary(row):
    if not row:return None
    return {'server_id':row['server_id'],'received_bytes':row['rx_total'],'sent_bytes':row['tx_total'],'total_bytes':row['rx_total']+row['tx_total'],'checked_at':row['checked_at']}

def traffic_totals(scope,ident):
    with db() as c:
        return _traffic_summary(c.execute('SELECT server_id,rx_total,tx_total,checked_at FROM traffic_counters WHERE scope=? AND entity_id=?',(scope,ident)).fetchone())

def _traffic_totals_scope(c,scope):
    return {row['entity_id']:_traffic_summary(row) for row in c.execute(
        'SELECT entity_id,server_id,rx_total,tx_total,checked_at FROM traffic_counters WHERE scope=?',(scope,))}

def tunnel_traffic_index():
    with db() as c:return _traffic_totals_scope(c,'tunnel')

_TRAFFIC_UPSERT="""INSERT INTO traffic_counters
    (scope,entity_id,server_id,rx_raw,tx_raw,rx_total,tx_total,checked_at)
    VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(scope,entity_id) DO UPDATE SET
    rx_total=traffic_counters.rx_total + CASE WHEN excluded.rx_raw>=traffic_counters.rx_raw THEN excluded.rx_raw-traffic_counters.rx_raw ELSE excluded.rx_raw END,
    tx_total=traffic_counters.tx_total + CASE WHEN excluded.tx_raw>=traffic_counters.tx_raw THEN excluded.tx_raw-traffic_counters.tx_raw ELSE excluded.tx_raw END,
    rx_raw=excluded.rx_raw,tx_raw=excluded.tx_raw,checked_at=excluded.checked_at
    WHERE traffic_counters.server_id=excluded.server_id"""

def _traffic_sample(scope,ident,server_id,rx_bytes,tx_bytes,now):
    rx=max(0,int(rx_bytes));tx=max(0,int(tx_bytes))
    if max(rx,tx)>(1<<63)-1:raise ValueError('traffic counter exceeds SQLite integer range')
    return scope,ident,server_id,rx,tx,rx,tx,now

def record_traffic(scope,ident,server_id,rx_bytes,tx_bytes):
    sample=_traffic_sample(scope,ident,server_id,rx_bytes,tx_bytes,int(time.time()))
    with db() as c:
        c.execute(_TRAFFIC_UPSERT,sample)
        return _traffic_summary(c.execute('SELECT server_id,rx_total,tx_total,checked_at FROM traffic_counters WHERE scope=? AND entity_id=?',(scope,ident)).fetchone())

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
    if not endpoints:return
    now=int(time.time())
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        owners=dict(c.execute("SELECT entity_id,server_id FROM traffic_counters WHERE scope='tunnel'"))
        samples=[]
        for ident,sources in endpoints.items():
            owner=owners.get(ident) or ('local' if 'local' in sources else min(sources))
            raw=sources.get(owner)
            if raw:
                try:samples.append(_traffic_sample('tunnel',ident,owner,raw['rx_bytes'],raw['tx_bytes'],now))
                except (KeyError,TypeError,ValueError,OverflowError):continue
        if samples:c.executemany(_TRAFFIC_UPSERT,samples)

def update_forward_traffic_many(forward_sets):
    samples=[];now=int(time.time())
    for server_id,raw_forwards in forward_sets:
        if not isinstance(raw_forwards,dict):continue
        for ident,raw in raw_forwards.items():
            if not ID.fullmatch(str(ident)) or not isinstance(raw,dict):continue
            try:samples.append(_traffic_sample('forward:'+server_id,str(ident),server_id,raw['bytes_in'],raw['bytes_out'],now))
            except (KeyError,TypeError,ValueError,OverflowError):continue
    if samples:
        with db() as c:c.executemany(_TRAFFIC_UPSERT,samples)

def update_forward_traffic(server_id,raw_forwards):
    update_forward_traffic_many(((server_id,raw_forwards),))

def attach_forward_traffic(items):
    items=list(items)
    def scope(item):return 'forward:'+str(item.get('server_id') or 'local')
    if not items:return []
    with db() as c:
        indexes={key:_traffic_totals_scope(c,key) for key in {scope(item) for item in items}}
    return [dict(item,traffic=indexes[scope(item)].get(item['id'])) for item in items]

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
    with pathlib.Path('/proc/stat').open() as source:
        # guest and guest_nice duplicate time already included in user/nice.
        cpu_fields=source.readline().split()[1:9]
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
            try:refresh_forwards_from_inventory(current,remote,previous_local,previous_servers)
            except Exception as error:print(f"forward inventory refresh: {error}",file=sys.stderr,flush=True)
            update_tunnel_traffic(current,remote)
            local_forwards=privileged({'op':'haproxy','id':'forwards','action':'status'})
            update_forward_traffic_many([('local',local_forwards.get('forwards',{})),
                                         *((status['id'],status.get('forward_counters',{})) for status in remote)])
            traffic=tunnel_traffic_index()
            for status in remote:
                for item in status.get('tunnels',[]):
                    item.pop('traffic_raw',None);item['traffic']=traffic.get(item['id'])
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

RESOURCE_ACTIVE_SECONDS=2.0
RESOURCE_IDLE_SECONDS=10.0
RESOURCE_DEMAND_WINDOW=15.0
_RESOURCE_DEMAND=threading.Condition()
_RESOURCE_STREAMS=0
_RESOURCE_DEMAND_UNTIL=0.0

def note_resource_demand():
    global _RESOURCE_DEMAND_UNTIL
    now=time.monotonic()
    with _RESOURCE_DEMAND:
        was_idle=_RESOURCE_STREAMS==0 and _RESOURCE_DEMAND_UNTIL<=now
        _RESOURCE_DEMAND_UNTIL=now+RESOURCE_DEMAND_WINDOW
        if was_idle:_RESOURCE_DEMAND.notify()

def resource_stream_change(delta):
    global _RESOURCE_STREAMS
    with _RESOURCE_DEMAND:
        old=_RESOURCE_STREAMS
        _RESOURCE_STREAMS=max(0,old+delta)
        if old==0 and _RESOURCE_STREAMS:_RESOURCE_DEMAND.notify()

def resource_poll_deadline(started,earliest,live):
    return max(earliest,started+(RESOURCE_ACTIVE_SECONDS if live else RESOURCE_IDLE_SECONDS))

def wait_resource_poll(started):
    earliest=time.monotonic()+0.7
    with _RESOURCE_DEMAND:
        while True:
            now=time.monotonic()
            live=bool(_RESOURCE_STREAMS or _RESOURCE_DEMAND_UNTIL>now)
            delay=resource_poll_deadline(started,earliest,live)-now
            if delay<=0:return
            _RESOURCE_DEMAND.wait(delay)

@lru_cache(maxsize=1)
def _resource_remote_command():
    import inspect
    # The server-specific SSH route stays unchanged; only its payload gets smaller.
    code='import json,os,pathlib,shutil,time\n'+inspect.getsource(resource_snapshot)+'\nprint(json.dumps(resource_snapshot()))'
    return 'runuser -u tunnelmgr -- /usr/bin/python3 -B -c '+shlex.quote(code)

def resource_monitor_loop():
    global MONITOR_RESOURCES
    previous={}
    while True:
        started=time.monotonic()
        try:
            report_settings,report_metrics=resource_report_config()
            servers=server_rows()
            current_ids={'local',*(server['id'] for server in servers)}
            for ident in previous.keys()-current_ids:previous.pop(ident,None)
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
        wait_resource_poll(started)

def server_remote(server,payload):
    if payload.get('op')=='resources' and not server.get('_wg_pinned'):
        return _run_server_remote(server,payload,_resource_remote_command())
    code="import sys,json,subprocess,os,pathlib,shutil,time,ipaddress;sys.path.insert(0,'/opt/tunnelmgr/tunnelmgr');import tunnelctl as t;d=json.load(sys.stdin);op=d.get('op');out=None\nif op=='list':\n out=[]\n for x in t.rows():\n  try:\n   m=x['metadata'];native=m.get('native_profile');r=t.privileged({'op':'profile','group':'network','id':native,'action':'status'} if native else {'op':'status','id':x['id']});x['live']={'active':'ActiveState=active' in r.get('output','')} if native else r.get('status',{});ipsec=m.get('transport') in ('ipsec-ikev2','ipsec-esp-udp','esp');interface=m.get('tun_name') if m.get('manager')=='Backhaul' else (None if ipsec else t.tunnel_interface(x));x['interface_addresses']=t.interface_ip_addresses(interface) if interface else [];x['tun_addresses']=x['interface_addresses'];x['health']={'state':'monitor-only','reachable':None,'checked_at':int(time.time()),'probe_error':'waiting for central TUN peer probe'} if m.get('carrier')=='tun' and m.get('encapsulation')=='ipx' else t.tunnel_health(x)\n  except Exception as e:x['live']={'active':False};x['health']={'state':'error','error':str(e)}\n  x['server_id']="+repr(server['id'])+";out.append(x)\n services=[subprocess.run(['/usr/bin/systemctl','is-active',u],capture_output=True,text=True).stdout.strip() for u in ('tunnelmgr.service','tunnelmgr-privd.service')];out={'items':out,'services':services}\nelif op=='probe':\n out=t.privileged({'op':'probe','id':d['id'],'peer':d['peer'],'interface':d.get('interface'),'local':d.get('local')})\nelif op=='resources':\n out=t.resource_snapshot()\nelif op=='network-info':\n out=t.network_snapshot()\nelif op=='allocation-snapshot':\n out={'items':t.rows(),'network':t.network_snapshot()}\n if d.get('include_network_profiles'):\n  out['network_profiles']=[]\n  listed=t.privileged({'op':'profile','group':'network','id':'inventory','action':'list'})\n  if listed.get('error') or not isinstance(listed.get('items'),list):raise RuntimeError('Could not safely inspect saved network profiles.')\n  for profile_id in listed.get('items',[]):\n   result=t.privileged({'op':'profile','group':'network','id':profile_id,'action':'read'})\n   if result.get('error'):raise RuntimeError('Could not safely inspect saved network profiles.')\n   config=result.get('config')\n   if not config:raise RuntimeError('A network profile changed during allocation; retry after it finishes.')\n   out['network_profiles'].append({'profile_id':profile_id,**{key:config[key] for key in ('kind','interface','vni','port','inner_local','inner_peer') if key in config}})\n if d.get('include_l2tp'):\n  out['l2tp_profiles']=[]\n  for item in out['items']:\n   meta=item.get('metadata') or {};profile=meta.get('native_profile')\n   if meta.get('transport')!='l2tpv3' or not profile:continue\n   result=t.privileged({'op':'profile','group':'network','id':profile,'action':'read'})\n   if not result.get('config'):raise RuntimeError(result.get('error','could not read managed L2TPv3 profile'))\n   out['l2tp_profiles'].append(result['config'])\nelif op=='native-config':\n x=t.find(d['id']);n=x['metadata'].get('native_profile') if x else None\n out=t.privileged({'op':'profile','group':'network','id':n,'action':'read'}) if n else {'error':'native tunnel is missing'}\nelif op=='interface-stats':\n out=t.privileged({'op':'interface-stats','id':d['id'],'interface':d['interface']})\nelif op=='mtu-probe':\n out=t.path_mtu_probe(d['host'])\nelif op=='create':\n out=t.create_instance(d['data']) if d['data'].get('transport')=='backhaul' else t.create_native(d['data'])\nelif op=='config':\n out=t.tunnel_config(d['id'])\nelif op=='validate':\n out=t.validate_tunnel_config(d['data'])\nelif op=='update':\n out=t.update_tunnel(d['data'])\nelif op=='forward-apply':\n out=t.privileged({'op':'haproxy','id':'forwards','action':'apply','rules':d['rules']})\nelif op=='xray-config':\n out=t.privileged({'op':'xray-config','id':'xray','action':d.get('action','apply'),'config':d.get('config')})\nelif op=='forward-status':\n out=t.privileged({'op':'haproxy','id':'forwards','action':'status'})\nelif op=='secret':\n out=t.privileged({'op':'secret','id':d['id'],'action':d['action'],'kind':d.get('kind','token'),'value':d.get('value')})\nelif op=='operate':\n x=t.find(d['id'])\n if not x:raise ValueError('unknown tunnel')\n if d['action']=='delete':\n  out=t.remove_tunnel_endpoint(d['id'],delete_secret=not d.get('for_rebuild',False),for_rebuild=d.get('for_rebuild',False))\n else:\n  n=x['metadata'].get('native_profile');out=t.privileged({'op':'profile','group':'network','id':n,'action':d['action']} if n else {'op':d['action'],'id':d['id']})\nprint(json.dumps(out,ensure_ascii=False))"
    code=code.replace("('kind','interface','vni','port','inner_local','inner_peer')","('kind','interface','vni','port','fou_port','inner_local','inner_peer','mesh_pool','ike_udp_port')",1)
    code=code.replace("m=x['metadata'];native=m.get('native_profile');r=t.privileged(","m=x['metadata'];pango=m.get('manager')=='Pango';native=m.get('native_profile');r=t.privileged({'op':'pango','id':x['id'],'action':'status'} if pango else ",1)
    code=code.replace("x['live']={'active':'ActiveState=active' in r.get('output','')} if native else r.get('status',{})","x['live']={'active':r.get('active',False)} if pango else {'active':'ActiveState=active' in r.get('output','')} if native else r.get('status',{})",1)
    code=code.replace("m.get('manager')=='Backhaul' else (None if ipsec else t.tunnel_interface(x))","m.get('manager') in ('Backhaul','Pango') else (None if ipsec else t.tunnel_interface(x))",1)
    code=code.replace("out=t.create_instance(d['data']) if d['data'].get('transport')=='backhaul' else t.create_native(d['data'])","out=t.create_instance(d['data']) if d['data'].get('transport') in ('backhaul','pango') else t.create_native(d['data'])",1)
    nl=chr(10)
    ike_ops=("elif op=='ike-capability':"+nl
        +" out=t.privileged({'op':'profile','group':'network','id':'ike-capability','action':'ike-capability'})"+nl
        +"elif op=='ike-verify':"+nl
        +" out=t.privileged({'op':'profile','group':'network','id':'native-'+d['id'],'action':'ike-verify'})"+nl
        +"elif op=='ike-rollback':"+nl
        +" out=t.rollback_ike_creation(d['id'],d['owner'])"+nl)
    code=code.replace("elif op=='network-info':",ike_ops+"elif op=='network-info':",1)
    code=code.replace("elif op=='forward-apply':"+nl+" out=t.privileged({'op':'haproxy','id':'forwards','action':'apply','rules':d['rules']})",
        "elif op=='forward-apply':"+nl+" request={'op':'haproxy','id':'forwards','action':'apply','rules':d['rules']}"+nl+" if 'strict_rule_ids' in d:request['strict_rule_ids']=d['strict_rule_ids']"+nl+" out=t.privileged(request)",1)
    code=code.replace("elif op=='forward-status':"+nl+" out=t.privileged({'op':'haproxy','id':'forwards','action':'status'})",
        "elif op=='forward-route-get':"+nl+" out=t.privileged({'op':'forward-route-get','address':d.get('address','')})"+nl+"elif op=='forward-status':"+nl+" out=t.privileged({'op':'haproxy','id':'forwards','action':'status'})",1)
    code=code.replace("elif op=='probe':"+nl+" out=t.privileged(","elif op=='pango':"+nl+" action=d['action'];cfg=dict(d.get('config') or {});cfg.update(id=d['id'],transport='pango');out=t.create_pango_endpoint(cfg,replace=d.get('replace',False)) if action=='create' else t.remove_tunnel_endpoint(d['id']) if action=='delete' else t.validate_tunnel_config(cfg) if action=='validate' else t.privileged({'op':'pango','id':d['id'],'action':action})"+nl+"elif op=='probe':"+nl+" out=t.privileged(",1)
    code=code.replace("n=x['metadata'].get('native_profile');out=t.privileged({'op':'profile','group':'network','id':n,'action':d['action']} if n else {'op':d['action'],'id':d['id']})","meta=x['metadata'];n=meta.get('native_profile');out=t.privileged({'op':'pango','id':d['id'],'action':d['action']} if meta.get('manager')=='Pango' else {'op':'profile','group':'network','id':n,'action':d['action']} if n else {'op':d['action'],'id':d['id']})",1)
    code=code.replace("elif op=='config':","elif op=='logs':"+nl+" x=t.find(d['id']);meta=(x or {}).get('metadata',{});out=t.privileged({'op':'pango','id':d['id'],'action':'logs'} if meta.get('manager')=='Pango' else {'op':'logs','id':d['id']})"+nl+"elif op=='config':",1)
    needle="  x['server_id']="+repr(server['id'])+";out.append(x)"
    replacement="  try:x['traffic_raw']=t.tunnel_counter(x)\n  except Exception:x['traffic_raw']=None\n  x['server_id']="+repr(server['id'])+";out.append(x)"
    code=code.replace(needle,replacement,1)
    code=code.replace("out={'items':out,'services':services}","out={'items':out,'services':services,'forward_counters':t.privileged({'op':'haproxy','id':'forwards','action':'status'}).get('forwards',{}),'app_version':getattr(t,'APP_VERSION','نامشخص')}",1)
    batch_ops=("elif op=='mesh-profile-snapshot':"+nl
        +" import errno as _errno,re as _re"+nl
        +" _snap_retries=[0]"+nl
        +" _snap_retry_delay="+repr(float(MESH_SNAPSHOT_RETRY_DELAY))+nl
        +" _snap_max_read="+repr(int(MESH_SNAPSHOT_MAX_RETRIES_PER_READ))+nl
        +" _snap_max_total="+repr(int(MESH_SNAPSHOT_MAX_RETRIES_PER_SNAPSHOT))+nl
        +" _snap_errnos=(_errno.EINTR,_errno.EAGAIN,_errno.EWOULDBLOCK,_errno.ECONNRESET,_errno.EPIPE,_errno.ECONNREFUSED)"+nl
        +" _snap_markers=('resource temporarily unavailable','connection reset by peer','broken pipe','interrupted system call')"+nl
        +" _snap_categories="+repr(SNAPSHOT_CATEGORY_MARKERS)+nl
        +" _snap_codes="+repr(tuple(sorted(SNAPSHOT_SAFE_CODES - {'privileged_error','snapshot_error'})))+nl
        +" def _snap_fail(step,pid,code,attempts,detail):"+nl
        +"  if code not in _snap_codes:"+nl
        +"   low=str(detail or '').lower()"+nl
        +"   code=next((key for key,markers in _snap_categories if any(m in low for m in markers)), 'privileged_error')"+nl
        +"  safe_pid=pid if _re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,47}', str(pid)) else 'unknown'"+nl
        +"  raise RuntimeError('MESH_SNAPSHOT_ERR|'+step+'|'+safe_pid+'|'+code+'|'+str(attempts)+'|')"+nl
        +" def _snap_transient(exc=None,detail=''):"+nl
        +"  if exc is not None:return isinstance(exc,(InterruptedError,BlockingIOError,ConnectionResetError,BrokenPipeError,ConnectionRefusedError)) or (isinstance(exc,OSError) and getattr(exc,'errno',None) in _snap_errnos)"+nl
        +"  low=str(detail or '').lower();return any(m in low for m in _snap_markers)"+nl
        +" def _snap_call(step,pid,req):"+nl
        +"  attempt=0"+nl
        +"  while True:"+nl
        +"   attempt+=1"+nl
        +"   try:res=t.privileged(req)"+nl
        +"   except Exception as exc:"+nl
        +"    if attempt<=_snap_max_read and _snap_retries[0]<_snap_max_total and _snap_transient(exc=exc):"+nl
        +"     _snap_retries[0]+=1;time.sleep(_snap_retry_delay);continue"+nl
        +"    _snap_fail(step,pid,type(exc).__name__,attempt,f'{type(exc).__name__}: {exc}')"+nl
        +"   if not isinstance(res,dict):"+nl
        +"    _snap_fail(step,pid,'malformed_status_reply' if step=='status' else 'invalid_snapshot_response',attempt,'unexpected reply type '+type(res).__name__)"+nl
        +"   if 'error' in res:"+nl
        +"    err=res.get('error')"+nl
        +"    if attempt<=_snap_max_read and _snap_retries[0]<_snap_max_total and _snap_transient(detail=str(err or '')):"+nl
        +"     _snap_retries[0]+=1;time.sleep(_snap_retry_delay);continue"+nl
        +"    _snap_fail(step,pid,'privileged_error',attempt,err or 'privileged helper returned an empty error')"+nl
        +"   return res"+nl
        +" listed=_snap_call('list','inventory',{'op':'profile','group':'network','id':'inventory','action':'list'})"+nl
        +" if 'items' not in listed:_snap_fail('list','inventory','missing_inventory',1,'profile inventory reply is missing items')"+nl
        +" if not isinstance(listed.get('items'),list) or any(not isinstance(x,str) for x in listed['items']):_snap_fail('list','inventory','malformed_inventory',1,'profile inventory items must be a list of strings')"+nl
        +" items={}"+nl
        +" for profile_id in listed['items']:"+nl
        +"  if not profile_id.startswith('rmesh-'):continue"+nl
        +"  config=_snap_call('read',profile_id,{'op':'profile','group':'network','id':profile_id,'action':'read'})"+nl
        +"  if 'config' not in config or config.get('config') is None:_snap_fail('read',profile_id,'missing_config',1,'profile read reply is missing config')"+nl
        +"  if not isinstance(config.get('config'),dict) or not config['config']:_snap_fail('read',profile_id,'malformed_config',1,'profile read reply config is malformed')"+nl
        +"  entry={'config':config['config']}"+nl
        +"  if d.get('include_status'):"+nl
        +"   status=_snap_call('status',profile_id,{'op':'profile','group':'network','id':profile_id,'action':'status'})"+nl
        +"   if 'ok' in status and status.get('ok') is not True:_snap_fail('status',profile_id,'status_not_ok',1,'status reply reported ok='+repr(status.get('ok')))"+nl
        +"   if 'output' not in status or status.get('output') is None:_snap_fail('status',profile_id,'missing_status_output',1,'status reply is missing output field')"+nl
        +"   if not isinstance(status.get('output'),str) or not status['output'].strip():_snap_fail('status',profile_id,'malformed_status_output',1,'status reply output is empty or non-string')"+nl
        +"   entry['status']=status"+nl
        +"  items[profile_id]=entry"+nl
        +" out={'items':items}"+nl)
    route_ops="elif op=='mesh-keygen':"+nl+" private=subprocess.run(['/usr/bin/wg','genkey'],capture_output=True,text=True,check=True,timeout=5).stdout.strip()"+nl+" public=subprocess.run(['/usr/bin/wg','pubkey'],input=private+'\\n',capture_output=True,text=True,check=True,timeout=5).stdout.strip()"+nl+" out={'private_key':private,'public_key':public}"+nl+"elif op=='mesh-profile':"+nl+" request=d.get('request',{})"+nl+" profile_id=str(request.get('id',''));action=request.get('action')"+nl+" allowed=profile_id=='inventory' and action=='list' or profile_id.startswith('rmesh-') and action in ('read','status','validate','create','update','prepare','start','stop','delete','mesh-legacy-cold-check') or profile_id.startswith('rmesh-ipsec-') and action=='mesh-legacy-cold-retire' or profile_id=='rmesh-wg-route-address' and action in ('mesh-route-reconcile','mesh-wg-boot-arm','mesh-wg-boot-disarm') or profile_id=='rmesh-routes' and action in ('mesh-legacy-address-attest','mesh-legacy-routing-pause','mesh-legacy-routing-restore')"+nl+" if request.get('op')!='profile' or request.get('group')!='network' or not allowed:raise ValueError('invalid routed mesh profile request')"+nl+" out=t.privileged(request)"+nl+"elif op=='mesh-view-store':"+nl+" snapshot=d.get('snapshot')"+nl+" if not isinstance(snapshot,dict) or snapshot.get('schema')!=1 or snapshot.get('source')!='central' or not isinstance(snapshot.get('nodes'),list) or not isinstance(snapshot.get('links'),list):raise ValueError('invalid shared Mesh view')"+nl+" raw=json.dumps(snapshot,ensure_ascii=False,separators=(',',':'))"+nl+" if len(raw.encode('utf-8'))>1000000:raise ValueError('shared Mesh view is too large')"+nl+" dest=pathlib.Path('/var/lib/tunnelmgr/shared-mesh-view.json');dest.parent.mkdir(mode=0o700,parents=True,exist_ok=True)"+nl+" tmp=dest.with_name(dest.name+'.tmp');tmp.write_text(raw,encoding='utf-8');os.chmod(tmp,0o600);os.replace(tmp,dest)"+nl+" out={'ok':True}"+nl+"elif op=='network-info':"+nl+" out=t.network_snapshot()"
    route_ops=route_ops.replace("elif op=='mesh-profile':",batch_ops+"elif op=='mesh-profile':",1)
    code=code.replace("elif op=='network-info':"+nl+" out=t.network_snapshot()",route_ops,1)
    route_dispatch=("elif op=='mesh-route-exchange':"+nl
        +" out=t.mesh_self_route.exchange(t.BASE,d.get('offer'),d.get('receipt')) if hasattr(t,'mesh_self_route') else {'ok':True,'unsupported':True}"+nl)
    code=code.replace("elif op=='network-info':",route_dispatch+"elif op=='network-info':",1)
    code=code.replace("elif op=='network-info':",
        "elif op=='mesh-wg-host-check':"+nl+" out=t.mesh_wg_host_check(d.get('links'),static=d.get('static',False))"+nl+
        "elif op=='mesh-wg-verify':"+nl+" out=t.mesh_wg_verify_host(d.get('checks'))"+nl+
        "elif op=='network-info':",1)
    code=code.replace("out=t.network_snapshot()", "out=t.network_snapshot()"+nl+
        " if d.get('mesh_base_inventory') is True:out['base_tunnels']=[{'id':x['id'],'device':t.tunnel_interface(x)} for x in t.rows()]",1)
    guarded_code="import json\ntry:\n exec(compile("+repr(code)+", '<tunnelmgr-remote>', 'exec'))\nexcept Exception as exc:\n print(json.dumps({'error':str(exc)},ensure_ascii=False))"
    if server.get('_wg_pinned'):
        registry={s['id']:s for s in server_rows()} if server.get('proxy_server_id') else None
        return enrollment.mesh_transport(server, BASE, guarded_code, payload, registry)
    remote="runuser -u tunnelmgr -- env TUNNELMGR_HOME=/var/lib/tunnelmgr /usr/bin/python3 -c "+shlex.quote(guarded_code)
    return _run_server_remote(server,payload,remote)

def _run_server_remote(server,payload,remote):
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
        if payload.get('op')=='mesh-route-exchange':direct_timeout=15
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
    except json.JSONDecodeError as e:raise RuntimeError("invalid response from remote tunnel manager") from e
    if isinstance(result,dict) and result.get("error"):raise RuntimeError(result["error"])
    return result

def _mesh_wg_error(sid, error, fallback):
    # Older managers return exception text over SSH. Never reflect arbitrary
    # remote text (which may include command output or secrets) into the panel.
    node = 'Core (local)' if sid == 'local' else sid
    reason = str(error)
    label = 'The isolated Mesh WireGuard backend'
    messages = {
        f'{label} is not enabled on this host':
            'مجوز WireGuard Mesh فعال نیست. در پنل «ساخت/اعمال Mesh» را بزنید و فهرست نودها را بررسی کنید.',
        f'The enable file for {label} is unsafe':
            'مجوز ناامن است. مالکیت root، نوع فایل و مجوز نوشتن فایل mesh-wireguard-experimental و پوشهٔ /etc/tunnelmgr را بررسی کنید.',
        f'The enable file for {label} cannot be checked':
            'حساب tunnelmgr نمی‌تواند مجوز را بررسی کند. دسترسی به /etc/tunnelmgr را بررسی کنید.',
        'A separate migration is required for active or unverified Mesh profiles':
            'پروفایل Mesh فعال یا تأییدنشده وجود دارد. پیش از ساخت، وضعیت مش قبلی و نیاز به مهاجرت را بررسی کنید.',
        'Mesh WireGuard requires complete UDP listener inventory': 'فهرست پورت‌های UDP ناقص است.',
        'Base tunnel is no longer registered': 'تونل پایه دیگر ثبت نشده است.',
        'Base tunnel has no supported dedicated interface': 'تونل پایه باید رابط اختصاصی L3 داشته باشد.',
        'The selected endpoints do not match the registered base tunnel': 'آدرس‌های داخلی با تونل ثبت‌شده مطابقت ندارند.',
        'Mesh UDP endpoints must be private base tunnel addresses': 'فقط آدرس‌های خصوصی داخل تونل پایه مجازند.',
        'Base tunnel is not an eligible live L3 device': 'رابط L3 تونل پایه غیرفعال یا پشتیبانی‌نشده است.',
        'Base source address was not observed on its device': 'آدرس داخلی مبدأ روی رابط تونل پایه پیدا نشد.',
        'Base peer route does not use the exact expected device and source': 'مسیر همتا مستقیماً از رابط و مبدأ تونل پایه عبور نمی‌کند.',
        'Base tunnel peer did not respond through its own interface': 'همتا از داخل رابط تونل پایه به ping پاسخ نداد.',
    }
    for tool in ('/usr/bin/wg', '/usr/sbin/ip', '/usr/bin/ping', '/usr/sbin/nft', '/usr/sbin/sysctl'):
        messages[f'Mesh tool unavailable: {tool}'] = f'ابزار {tool} موجود یا قابل اجرا نیست.'
    return ValueError(f'{node} — {messages.get(reason, fallback)}')


def _require_mesh_controller():
    from mesh_wg_profile import require_lab_opt_in
    try:
        require_lab_opt_in()
    except ValueError as error:
        raise _mesh_wg_error('local', error, 'مجوز WireGuard Mesh قابل تأیید نیست.') from None


def mesh_wg_host_check(links, static=False):
    """Read-only probes of registered base tunnels on an opted-in lab host."""
    from dataclasses import asdict
    from mesh_wg_profile import require_lab_opt_in, require_mesh_tools
    from mesh_wg_underlay import verify_underlay, _ip, l2tp_link_candidate
    require_lab_opt_in()
    require_mesh_tools()
    if not isinstance(links,list) or not 1<=len(links)<=128:
        raise ValueError('Invalid Mesh base-tunnel inventory request')
    snapshot=network_snapshot()
    if snapshot.get('udp_inventory_ok') is not True:
        raise RuntimeError('Mesh WireGuard requires complete UDP listener inventory')
    if type(static) is not bool:
        raise ValueError('Invalid WireGuard Mesh preflight mode')
    if not static and (snapshot.get('tcp_inventory_ok') is not True or 179 in snapshot['tcp_ports']):
        raise RuntimeError('Mesh lab BGP cannot reserve TCP 179')
    slots=set()
    for family in ('-4','-6'):
        for row in ip_json(family,'rule','show')+ip_json(family,'route','show','table','all'):
            try:table=int(row.get('table'))
            except (TypeError,ValueError):table=0
            priority=row.get('priority')
            if 51001<=table<=53048:slots.add(table-51000)
            if type(priority) is int and 1001<=priority<=3048:slots.add(priority-1000)
    evidence={}
    for requested in links:
        if not isinstance(requested,dict) or set(requested)!={'id','tunnel','source','endpoint'}:
            raise ValueError('Malformed Mesh link evidence request')
        ident,tunnel=requested['id'],requested['tunnel']
        if not all(isinstance(value,str) and ID.fullmatch(value) for value in (ident,tunnel)) or ident in evidence:
            raise ValueError('Invalid Mesh base tunnel identity')
        item=find(tunnel)
        if not item:
            raise ValueError('Base tunnel is no longer registered')
        meta=item.get('metadata') or {}
        device=tunnel_interface(item)
        if (not isinstance(device,str) or not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}',device)
                or device=='lo' or device.startswith('amw')):
            raise ValueError('Base tunnel has no supported dedicated interface')
        source,peer=(_ip(requested[x]) for x in ('source','endpoint'))
        declared=(meta.get('tun_local'),meta.get('tun_remote'))
        if any(not isinstance(value,str) for value in declared) or (
                source,peer)!=tuple(str(ipaddress.IPv4Interface(value).ip) for value in declared):
            raise ValueError('The selected endpoints do not match the registered base tunnel')
        facts=[ip_json('-details','link','show','dev',device),
               ip_json('-4','addr','show','dev',device),
               ip_json('-4','route','get',peer,'from',source)]
        if any(len(part)!=1 for part in facts):
            raise ValueError('A single verified base path is required')
        l2tp_attested=False
        if meta.get('transport')=='l2tpv3' and l2tp_link_candidate(facts[0][0]):
            profile=meta.get('native_profile')
            if isinstance(profile,str) and ID.fullmatch(profile):
                proof=privileged(dict(op='profile',group='network',id=profile,action='mesh-l2tp-proof',
                                      interface=device,source=str(source),endpoint=str(peer)),timeout=10)
                l2tp_attested=proof.get('ok') is True
        found=verify_underlay(device,source,peer,link=facts[0][0],address=facts[1][0],route=facts[2][0],
                             l2tp_attested=l2tp_attested)
        probe=subprocess.run(['/usr/bin/ping','-4','-n','-c','1','-W','2','-I',device,peer],
                             capture_output=True,timeout=4)
        if probe.returncode!=0:
            raise ValueError('Base tunnel peer did not respond through its own interface')
        evidence[ident]=asdict(found)
    return dict(ok=True,evidence=evidence,reservations=dict(ready=True,slots=sorted(slots),
                interfaces=snapshot['interfaces'],udp_ports=snapshot['udp_ports']))


def _mesh_wg_blocking_profiles(sid,servers,rows):
    blocked=[]
    for ident,row in sorted(rows.items()):
        cfg=row.get('config')
        if not isinstance(cfg,dict) or cfg.get('kind')!='ipsec-xfrm' or not ident.startswith('rmesh-ipsec-'):
            blocked.append(ident)
            continue
        result=_routed_mesh_profile_action(sid,servers,ident,'mesh-legacy-cold-check')
        if not isinstance(result,dict) or result.get('ok') is not True or result.get('cold') is not True:
            blocked.append(ident)
    return blocked


def _hot_stage_baseline(sid,servers,rows,expected_pool):
    from mesh_wg_route_host import validate_borrowed
    saved={ident:entry['config'] for ident,entry in rows.items()}
    for ident,cfg in saved.items():
        kind=cfg.get('kind')
        if ((ident,kind) not in {('rmesh-routes','routes'),('rmesh-bgp','mesh-bgp')}
                and not (ident.startswith('rmesh-ipsec-') and kind=='ipsec-xfrm')):
            raise ValueError('The active legacy Mesh generation is mixed or already staged')
    if not {'rmesh-routes','rmesh-bgp'}<=saved.keys():
        raise ValueError('A complete active legacy Mesh source is required')
    source=saved['rmesh-routes'].get('mesh_ip')
    if any(saved[ident].get('mesh_ip')!=source or saved[ident].get('mesh_pool')!=expected_pool
           for ident in ('rmesh-routes','rmesh-bgp')):
        raise ValueError('Migration must use the exact legacy Mesh pool and IP')
    receipt=_routed_mesh_profile_call(sid,servers,{'op':'profile','group':'network',
        'id':'rmesh-routes','action':'mesh-legacy-address-attest'})
    if not isinstance(receipt,dict) or receipt.get('ok') is not True or receipt.get('pool')!=expected_pool:
        raise ValueError('The old Mesh address could not be attested')
    borrowed=receipt.get('borrowed')
    if not isinstance(borrowed,dict):
        raise ValueError('No verified old Mesh address binding')
    validate_borrowed({'source':source},borrowed)
    return saved,borrowed


def routed_mesh_wireguard_preflight(material=False, *, static=False, migrate=False):
    """Verify every proposed endpoint without creating profiles or keys."""
    from mesh_wg_profile import require_lab_opt_in,require_migration_opt_in,underlay
    if migrate and not static:raise ValueError('Hot staging only supports static WireGuard')
    if migrate:require_migration_opt_in()
    else:require_lab_opt_in()
    plan=(routed_mesh_live_plan(wireguard_only=True,skip_isolated=True) if static and not migrate
          else routed_mesh_live_plan(wireguard_only=True) if static else routed_mesh_live_plan())
    if not plan.get('ready'):
        pair=next(iter(plan.get('disconnected',[])),{})
        raise ValueError(f"{pair.get('from','Core')} ↔ {pair.get('to','Mesh')} — مسیر پیوسته روی تونل‌های پایه پیدا نشد. پیش‌نمایش مسیر را بررسی کنید.")
    servers={item['id']:dict(item,_wg_pinned=True) for item in server_rows()}
    if static and not 1 <= len(servers) <= 7:
        raise ValueError('برای WireGuard Mesh باید بین ۲ تا ۸ نود با احتساب Core وجود داشته باشد.')
    requests={node['id']:[] for node in plan['nodes']}
    for link in plan['links']:
        if not link.get('up'):
            continue
        for sid in (link['a'],link['b']):
            base=link['underlay'][sid]
            requests[sid].append(dict(id=link['id'],tunnel=base['tunnel_id'],
                                      source=base['source'],endpoint=base['endpoint']))
    evidence={}; reservations={}
    for sid in ('local',*servers):
        links=requests.get(sid)
        failure='وضعیت پروفایل‌های قبلی Mesh قابل تأیید نیست. دسترسی به مدیر نود را بررسی کنید.'
        try:
            previous=_routed_mesh_profile_snapshot(sid,servers,phase='lab.preflight')
            if migrate:
                baseline,borrowed=_hot_stage_baseline(sid,servers,previous,plan['address_pools']['mesh_pool'])
            elif _mesh_wg_blocking_profiles(sid,servers,previous):
                raise ValueError('A separate migration is required for active or unverified Mesh profiles')
            if links is None:
                # Excluded hosts still have to prove they do not hold a live generation.
                continue
            failure='بررسی تونل‌های پایه کامل نشد. دسترسی، نسخهٔ نود و مسیرهای داخلی را بررسی کنید.'
            if sid=='local':
                reply=mesh_wg_host_check(links,static=True) if static else mesh_wg_host_check(links)
            else:
                request={'op':'mesh-wg-host-check','links':links}
                if static:request['static']=True
                reply=server_remote(servers[sid],request)
            if reply.get('ok') is not True or set(reply['evidence'])!={row['id'] for row in links}:
                raise ValueError('The node did not verify every requested base tunnel')
            failure='شواهد مسیر داخلی یا فهرست منابع نود ناقص است.'
            resources=reply['reservations']
            if resources.get('ready') is not True or not all(
                    isinstance(resources.get(field),list) for field in ('udp_ports','interfaces','slots')):
                raise ValueError('Incomplete Mesh resources')
            reservations[sid]=dict(resources)
            if migrate:
                reservations[sid].update(legacy_snapshot=baseline,borrowed=borrowed)
            for row in links:
                ident=row['id']
                verified=underlay(reply['evidence'][ident])
                if (verified.local, verified.peer) != (row['source'], row['endpoint']):
                    raise ValueError('The selected endpoints do not match the registered base tunnel')
                evidence[ident,sid]=verified
        except Exception as error:
            if migrate:
                raise RuntimeError(f'{sid}: attested unchanged legacy IP, migration opt-in and verified base paths are required') from None
            raise _mesh_wg_error(sid,error,failure) from None
    if migrate:
        plan={**plan,'nodes':[{**node,'mesh_ip':reservations[node['id']]['borrowed']['source']}
                              for node in plan['nodes']]}
        if len({node['mesh_ip'] for node in plan['nodes']})!=len(plan['nodes']):
            raise ValueError('Original Mesh addresses are duplicated')
    if material:
        return plan,servers,evidence,reservations
    checked={'ok':True,'nodes':len(requests),'verified_endpoints':sum(map(len,requests.values()))}
    if plan.get('excluded_nodes'):checked['excluded_nodes']=plan['excluded_nodes']
    return checked


def mesh_wg_verify_host(checks):
    from mesh_wg_profile import require_lab_opt_in
    from mesh_wg_underlay import _ip
    require_lab_opt_in()
    if not isinstance(checks,list) or not 1<=len(checks)<=32:
        raise ValueError('Invalid WireGuard Mesh checks')
    for check in checks:
        if not isinstance(check,dict) or set(check)!={'source','peer','devices','routed'}:
            raise ValueError('Invalid WireGuard Mesh check')
        source,peer=_ip(check['source']),_ip(check['peer'])
        devices=check['devices']
        if (not isinstance(devices,list) or not 1<=len(devices)<=32
                or any(not isinstance(dev,str) or not re.fullmatch(r'amw[a-f0-9]{8}',dev) for dev in devices)
                or (type(check['routed']) is not bool and check['routed']!='static')):
            raise ValueError('Invalid WireGuard Mesh interface')
        rows=ip_json('-4','route','get',peer,'from',source)
        if len(rows)!=1 or rows[0].get('dev') not in devices:
            return {'ok':False}
        device=rows[0]['dev']
        owned=ip_json('-details','link','show','dev',device)
        if (len(owned)!=1 or owned[0].get('ifalias')!='avamesh-wg:'+device
                or (owned[0].get('linkinfo') or {}).get('info_kind')!='wireguard'):
            return {'ok':False}
        if check['routed']=='static':
            installed=ip_json('-4','route','show','table','54000','proto','185','exact',peer+'/32')
            if (str(rows[0].get('table'))!='54000' or len(installed)!=1
                    or installed[0].get('dev')!=device or installed[0].get('prefsrc')!=source
                    or installed[0].get('dst') not in {peer,peer+'/32'}):
                return {'ok':False}
        elif check['routed']:
            installed=ip_json('-4','route','show','proto','bird','exact',peer+'/32')
            if not any(row.get('dst') in {peer,peer+'/32'} for row in installed):
                return {'ok':False}
        result=subprocess.run(['/usr/bin/ping','-4','-n','-c','1','-W','1','-I',device,'-I',source,peer],
                              capture_output=True,timeout=3)
        if result.returncode:
            return {'ok':False}
    return {'ok':True}


def mesh_wireguard_apply_process(inventory,automatic,progress, *, static=False,migrate=False,enroll_fresh_boot=False):
    from mesh_wg_apply import apply_fresh_generation
    from mesh_wg_plan import profiles_for_mesh
    from mesh_wg_profile import require_lab_opt_in,require_migration_opt_in
    global MONITOR_SERVERS,MONITOR_TUNNELS
    if enroll_fresh_boot and (migrate or not static):
        raise ValueError('Fresh Mesh boot enrollment needs a fresh static generation')
    if migrate and not static:raise ValueError('Hot staging only supports static WireGuard')
    if migrate:require_migration_opt_in()
    else:require_lab_opt_in()
    if automatic:
        raise ValueError('Automatic reconciliation is unavailable on the Mesh WireGuard lab backend')
    MONITOR_SERVERS,MONITOR_TUNNELS=inventory
    options={'static':True} if static else {}
    if migrate:options['migrate']=True
    plan,servers,evidence,reservations=routed_mesh_wireguard_preflight(material=True,**options)
    if _BUILD_APPROVAL.get():
        roster,approval=_BUILD_APPROVAL.get()
        if (roster!=enrollment.generation(mesh_panel.live(sys.modules[__name__])) or approval['mode']!='fresh'
                or mesh_panel.path_digest(plan,evidence)!=approval['digest']):
            raise ValueError(enrollment.STALE)
    if len(servers)>7:
        raise ValueError('The laboratory Apply supports at most eight nodes')
    existing={node['id']:{} for node in plan['nodes']}
    keys={(link,sid):_routed_mesh_keypair(sid,servers) for link,sid in sorted(evidence)}
    configured=profiles_for_mesh(plan,evidence=evidence,keys=keys,reservations=reservations,existing=existing,static_routes=static)

    def do(sid,ident,action,cfg=None,expected=None):
        result=_routed_mesh_profile_action(sid,servers,ident,action,cfg,expected)
        if not isinstance(result,dict) or result.get('ok') is not True:
            raise RuntimeError('Bad reply from Mesh profile manager')
        return result

    def check(groups):
        pending=set(groups)
        deadline=time.monotonic()+35
        while pending and time.monotonic()<deadline:
            for sid in tuple(sorted(pending)):
                rows=groups[sid]
                value=mesh_wg_verify_host(rows) if sid=='local' else server_remote(
                    servers[sid],{'op':'mesh-wg-verify','checks':rows})
                if isinstance(value,dict) and value.get('ok') is True:
                    pending.discard(sid)
            if pending:
                time.sleep(0.5)
        return not pending

    def links(profiles):
        return check({sid:[dict(source=cfg['inner_local'].split('/')[0],peer=cfg['inner_peer'].split('/')[0],
                                devices=[cfg['interface']],routed=False)
                           for cfg in rows.values() if cfg['kind']=='mesh-wireguard']
                      for sid,rows in profiles.items()})

    def forwarding(profiles):
        addresses={sid:rows['rmesh-bgp']['mesh_ip'] for sid,rows in profiles.items()}
        return check({sid:[dict(source=addresses[sid],peer=addr,routed=True,
                                devices=[cfg['interface'] for cfg in rows.values() if cfg['kind']=='mesh-wireguard'])
                           for other,addr in addresses.items() if other!=sid]
                      for sid,rows in profiles.items()})

    def snapshot(sid):
        return _routed_mesh_profile_snapshot(sid,servers,phase='lab.apply')

    def progress_adapter(phase):
        progress('mesh.apply.phase.wireguard_'+phase)

    def inventory(sid):
        rows=snapshot(sid)
        if migrate:
            baseline,borrowed=_hot_stage_baseline(sid,servers,rows,plan['address_pools']['mesh_pool'])
            old=reservations[sid]
            if baseline!=old['legacy_snapshot'] or borrowed!=old['borrowed']:
                raise ValueError('The original Mesh generation changed after attestation')
            return []
        return _mesh_wg_blocking_profiles(sid,servers,rows)

    callbacks=dict(inventory=inventory,
        validate=lambda sid,ident,cfg:do(sid,ident,'validate',cfg),
        create=lambda sid,ident,cfg:do(sid,ident,'create',cfg),
        start=lambda sid,ident:do(sid,ident,'start'),
        read=lambda sid,ident:(snapshot(sid).get(ident) or {}).get('config'),
        delete=lambda sid,ident,cfg:do(sid,ident,'delete',expected=cfg),
        progress=progress_adapter)
    if not static:
        return apply_fresh_generation(configured,verify_links=links,
                                      verify_forwarding=forwarding,**callbacks)
    from mesh_wg_static_apply import apply_static_generation
    tokens={sid:secrets.token_hex(12) for sid in configured}
    def route_profile(sid,manifest,stage,up):
        kind='mesh-wg-route-address' if stage else 'mesh-wg-route-select'
        ident='r'+kind
        cfg=dict(kind=kind,token=tokens[sid],table=54000,priority=3200,manifest=manifest)
        if migrate:cfg['borrowed']=reservations[sid]['borrowed']
        if up:
            do(sid,ident,'validate',cfg)
            do(sid,ident,'create',cfg)
            do(sid,ident,'start')
        else:
            current=callbacks['read'](sid,ident)
            if current is None:return
            if current!=cfg:
                raise RuntimeError('Static Mesh route profile changed during rollback')
            do(sid,ident,'delete',expected=cfg)
    def static_forwarding(generation):
        return check({sid:[dict(source=row['routes']['source'],peer=route['prefix'].split('/')[0],
                                devices=[route['device']],routed='static')
                           for route in row['routes']['routes']]
                      for sid,row in generation.items()})
    def set_boot(sid,arm):
        token=tokens[sid]
        result=_routed_mesh_profile_call(sid,servers,{
            'op':'profile','group':'network','id':'rmesh-wg-route-address',
            'action':'mesh-wg-boot-arm' if arm else 'mesh-wg-boot-disarm','token':token})
        return (isinstance(result,dict) and result.get('ok') is True
                and result.get('token')==token and result.get('armed') is arm)
    boot_callbacks=dict(enroll_boot=lambda sid:set_boot(sid,True),
                        disarm_boot=lambda sid:set_boot(sid,False)) if enroll_fresh_boot else {}
    result=apply_static_generation(configured,**callbacks,**boot_callbacks,
        verify_links=lambda items:links({sid:row['links'] for sid,row in items.items()}),
        stage=lambda sid,manifest:route_profile(sid,manifest,True,True),
        activate=lambda sid,manifest:route_profile(sid,manifest,False,True),
        deactivate=lambda sid,manifest:route_profile(sid,manifest,False,False),
        unstage=lambda sid,manifest:route_profile(sid,manifest,True,False),
        verify_forwarding=static_forwarding,
        confirm=lambda:progress('mesh.apply.phase.cleanup_old'))
    if migrate:
        # Keep every old profile, address and routing service intact at this stage.
        return {**result,'migration_staged':True,
                'legacy_profiles_preserved':sum(len(v['legacy_snapshot']) for v in reservations.values())}
    if enroll_fresh_boot:
        result={**result,'boot_enrolled':True}
    # Retiring cold IPsec records requires a separate, reviewed scope.
    return {**result,'excluded_nodes':plan.get('excluded_nodes',[])} if plan.get('excluded_nodes') else result


def mesh_wireguard_reconcile_process(inventory,progress):
    from mesh_wg_profile import require_lab_opt_in, underlay, validate
    from mesh_wg_reconcile import (MeshLinkStageRejected,apply_verified_updates,compiled_addition,compute_updates,
        installed_generation,join_candidates,leaf_updates,leave_candidates,profile_id,proven_removed,
        route_references,stage_pair,topology_additions)
    require_lab_opt_in()
    global MONITOR_SERVERS,MONITOR_TUNNELS
    MONITOR_SERVERS,MONITOR_TUNNELS=inventory
    servers={row['id']:dict(row,_wg_pinned=True) for row in server_rows()}
    if not 1<=len(servers)<=7:
        raise ValueError('Static Mesh reconcile requires a registered laboratory topology')
    nodes=('local',*sorted(servers))

    def snapshot(sid):
        profiles=_routed_mesh_profile_snapshot(sid,servers,phase='lab.reconcile')
        config={}
        for ident,row in profiles.items():
            body=row['config']
            if body.get('kind')=='ipsec-xfrm' and ident.startswith('rmesh-ipsec-'):
                result=_routed_mesh_profile_action(sid,servers,ident,'mesh-legacy-cold-check')
                if isinstance(result,dict) and result.get('ok') is True and result.get('cold') is True:
                    continue
            config[ident]=body
        return config

    def execute(sid,ident,verb,**kwargs):
        out=_routed_mesh_profile_action(sid,servers,ident,verb,**kwargs)
        if not isinstance(out,dict) or out.get('ok') is not True:
            raise RuntimeError('A Mesh node did not acknowledge a profile change')
        return out

    def fresh_registry(sid):
        if sid=='local':
            return {**network_snapshot(),'base_tunnels':[
                {'id':x['id'],'device':tunnel_interface(x)} for x in rows()]}
        return server_remote(servers[sid],{'op':'network-info','mesh_base_inventory':True})

    progress('mesh.apply.phase.wireguard_reconcile_inventory')
    with ThreadPoolExecutor(max_workers=len(nodes)) as pool:
        snapshots=dict(zip(nodes,pool.map(snapshot,nodes)))
    if not any('rmesh-wg-route-address' in rows for rows in snapshots.values()):
        return {'ok':True,'nodes':0,'routes_changed':0,'skipped':'not_provisioned'}
    try:plan=routed_mesh_live_plan(wireguard_only=True)
    except (RuntimeError,ValueError,OSError,subprocess.SubprocessError):
        # A stale inventory may block topology edits, not existing-link failover.
        plan=None
    visible={profile_id(edge['id']) for edge in plan['links']} if plan else set()
    present={}
    for sid,inventory_rows in snapshots.items():
        for ident,cfg in inventory_rows.items():
            if cfg.get('kind')=='mesh-wireguard':
                validate(cfg,ident)
                present.setdefault(ident,{})[sid]=cfg
    absence_candidates={k:v for k,v in present.items() if plan and k not in visible}
    registry={}
    if absence_candidates:
        # Use a fresh, complete, pinned inventory. A cached red link, missing
        # monitor sample or unreachable node cannot authorize a deletion.
        with ThreadPoolExecutor(max_workers=len(nodes)) as pool:
            try:registry=dict(zip(nodes,pool.map(fresh_registry,nodes)))
            except (RuntimeError,OSError,subprocess.TimeoutExpired):pass
    retired={ident:pair for ident,pair in absence_candidates.items()
             if proven_removed(ident,pair,registry)}
    leases={sid:rows.get('rmesh-wg-route-address') for sid,rows in snapshots.items() if rows}
    for ident,pair in retired.items():
        # Can resume a partial deletion after a crash only when the exact
        # surviving owned interface is unused and its carrier is still absent.
        if len(pair)==1 and all(row is not None for row in leases.values()) and not route_references(leases,pair):
            for sid in pair:snapshots[sid].pop(ident)
    configs,members=installed_generation(snapshots)
    if not configs:return {'ok':True,'nodes':0,'routes_changed':0,'skipped':'not_provisioned'}
    mesh_pool=next(iter(configs.values()))['manifest']['pool']
    if plan and plan['address_pools']['mesh_pool']!=mesh_pool:
        plan=None

    def verify(sid,checks):
        reply=mesh_wg_verify_host(checks) if sid=='local' else server_remote(
            servers[sid],{'op':'mesh-wg-verify','checks':checks})
        if not isinstance(reply,dict) or type(reply.get('ok')) is not bool:
            raise RuntimeError('A Mesh node did not report endpoint health')
        return reply['ok']

    def endpoint_ready(sid,cfg):
        return verify(sid,[dict(source=cfg['inner_local'].split('/')[0],peer=cfg['inner_peer'].split('/')[0],
                                devices=[cfg['interface']],routed=False)])

    def verify_pair(pair):
        deadline=time.monotonic()+12
        while True:
            try:
                if all(endpoint_ready(sid,cfg) for sid,cfg in sorted(pair.items())):return True
            except (RuntimeError,OSError,subprocess.SubprocessError):pass
            if time.monotonic()>=deadline:return False
            time.sleep(.5)

    def compile_link(edge,leases,pairs):
        evidence,reservations={},{}
        for sid in (edge['a'],edge['b']):
            base=edge['underlay'][sid]
            request=dict(id=edge['id'],tunnel=base['tunnel_id'],source=base['source'],endpoint=base['endpoint'])
            reply=mesh_wg_host_check([request],static=True) if sid=='local' else server_remote(
                servers[sid],{'op':'mesh-wg-host-check','links':[request],'static':True})
            if reply.get('ok') is not True or set(reply['evidence'])!={edge['id']}:
                raise RuntimeError('Incomplete base-link proof')
            evidence[edge['id'],sid]=underlay(reply['evidence'][edge['id']])
            reservations[sid]=reply['reservations']
        keys={(edge['id'],sid):_routed_mesh_keypair(sid,servers) for sid in reservations}
        return compiled_addition(edge,pool=mesh_pool,link_pool=plan['address_pools']['link_pool'],
            configs=leases,members=pairs,evidence=evidence,keys=keys,reservations=reservations)

    def read(sid,ident):return snapshot(sid).get(ident)

    added=[]
    failed=[]
    for edge in topology_additions(plan,present) if plan else []:
        if edge['a'] not in configs or edge['b'] not in configs:
            continue
        ident=profile_id(edge['id'])
        progress('mesh.apply.phase.wireguard_attest_link:'+ident)
        try:
            pair=compile_link(edge,configs,members)
        except (RuntimeError,ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError):
            failed.append(ident)
            continue
        try:stage_pair(ident,pair,action=execute,read=read,verify=verify_pair,progress=progress)
        except MeshLinkStageRejected:
            failed.append(ident)
            continue
        members[ident]=pair
        added.append(ident)

    progress('mesh.apply.phase.wireguard_reconcile_probe')
    endpoints=[(ident,sid,cfg) for ident,peers in sorted(members.items()) if ident not in retired
               for sid,cfg in sorted(peers.items())]
    with ThreadPoolExecutor(max_workers=max(1,min(len(endpoints),8))) as pool:
        results=list(pool.map(lambda row:endpoint_ready(*row[1:]),endpoints))
    unhealthy={ident for (ident,_,_),ok in zip(endpoints,results) if not ok}
    healthy=set(members)-unhealthy-set(retired)
    updates=compute_updates(configs,members,healthy)

    def write(sid,previous,prefix,replacement):
        reply=_routed_mesh_profile_call(sid,servers,{
            'op':'profile','group':'network','id':'rmesh-wg-route-address',
            'action':'mesh-route-reconcile','previous':previous,'prefix':prefix,
            'replacement':replacement})
        if not isinstance(reply,dict) or reply.get('ok') is not True:
            raise RuntimeError('The Mesh node did not acknowledge a route update')
        return reply.get('config')

    def verify_routes(updates,leases=None):
        if leases is None:leases=configs
        checks={}
        for sid,prefix,route in updates:
            if route is not None:
                checks.setdefault(sid,[]).append(dict(source=leases[sid]['manifest']['source'],
                    peer=prefix.split('/')[0],devices=[route['device']],routed='static'))
        with ThreadPoolExecutor(max_workers=max(1,len(checks))) as pool:
            return all(pool.map(lambda entry:verify(*entry),checks.items()))

    # Finish a verified route transaction once it begins; cancelling midway
    # must not leave the fleet on inconsistent next hops.
    if updates:progress('mesh.apply.phase.wireguard_commit_routes')
    current=apply_verified_updates(configs,updates,write,verify_routes)
    removed=[]
    if retired:
        progress('mesh.apply.phase.cleanup_old')
        with ThreadPoolExecutor(max_workers=len(nodes)) as pool:
            registry=dict(zip(nodes,pool.map(fresh_registry,nodes)))
        for ident,pair in sorted(retired.items()):
            if route_references(current,pair) or not proven_removed(ident,pair,registry):
                continue
            for sid,cfg in sorted(pair.items()):
                if snapshot(sid).get(ident)!=cfg:
                    raise RuntimeError('A retired Mesh profile changed before cleanup')
                execute(sid,ident,'delete',previous=cfg)
            removed.append(ident)
    members={pid:pair for pid,pair in members.items() if pid not in removed}
    left=[]
    # Fresh host inventory (not only the cached monitor) is required before
    # retiring any host lease. Never delete a managed server registration.
    route_only=[sid for sid in current if not any(sid in pair for pair in members.values())]
    if plan and route_only and len(current)>2:
        if not retired:
            try:
                with ThreadPoolExecutor(max_workers=len(nodes)) as pool:
                    registry=dict(zip(nodes,pool.map(fresh_registry,nodes)))
            except (RuntimeError,OSError,subprocess.SubprocessError):
                registry={}
        leave_snapshots={**snapshots,**{sid:snapshot(sid) for sid in route_only}}
        if registry:
            import mesh_removal as removal
            roster={node.name:node for node in mesh_panel.live(sys.modules[__name__])}
            for sid in leave_candidates(plan,current,members,registry,leave_snapshots):
                if sid not in roster:
                    continue
                progress('mesh.apply.phase.wireguard_leave:'+sid)
                removal_plan={'transaction':secrets.token_hex(32),'scope':'active',
                              'digests':{sid:removal.digest(leave_snapshots[sid])}}
                outcome=mesh_panel.node_action(sys.modules[__name__],roster[sid],removal_plan,'remove')
                if outcome.get('state')=='restored':
                    continue
                if outcome.get('state')!='removed' or snapshot(sid):
                    raise RuntimeError('Mesh membership removal could not be verified: '+sid)
                current.pop(sid)
                left.append(sid)

    joined=[]
    # Admit one verified attachment per new node. Once it is a member, the
    # ordinary reconcile path can add its other eligible links on later runs.
    if not left:
        for sid,edge in join_candidates(plan,current,members):
            if sid in current or snapshot(sid):
                continue
            ident=profile_id(edge['id'])
            progress('mesh.apply.phase.wireguard_join:'+sid)
            try:
                from mesh_wg_addresses import allocate_mesh_addresses
                addresses={node:cfg['manifest']['source'] for node,cfg in current.items()}
                address=allocate_mesh_addresses((*current,sid),mesh_pool,addresses)[sid]
                lease=dict(kind='mesh-wg-route-address',token=secrets.token_hex(12),table=54000,priority=3200,
                           manifest=dict(source=address,pool=mesh_pool,terminal='unreachable',routes=[]))
                expanded={**current,sid:lease}
                pair=compile_link(edge,expanded,members)
                candidates={**members,ident:pair}
                join_routes=leaf_updates(expanded,candidates,healthy|{ident},sid)
            except (RuntimeError,ValueError,TypeError,KeyError,OSError,subprocess.SubprocessError):
                failed.append(ident)
                continue
            try:
                stage_pair(ident,pair,action=execute,read=read,verify=verify_pair,progress=progress)
            except MeshLinkStageRejected:
                failed.append(ident)
                continue
            from mesh_wg_reconcile import commit_leaf_join
            def arm():
                reply=_routed_mesh_profile_call(sid,servers,{
                    'op':'profile','group':'network','id':'rmesh-wg-route-address',
                    'action':'mesh-wg-boot-arm','token':lease['token']})
                if reply.get('ok') is not True or reply.get('token')!=lease['token'] or reply.get('armed') is not True:
                    raise RuntimeError('Mesh boot enrollment could not be verified: '+sid)
            try:
                current=commit_leaf_join(sid,ident,pair,expanded,join_routes,action=execute,read=read,
                    write=write,verify=lambda changes:verify_routes(changes,expanded),arm=arm)
            except MeshLinkStageRejected:
                failed.append(ident)
                continue
            members=candidates
            healthy.add(ident)
            updates.extend(join_routes)
            added.append(ident)
            joined.append(sid)

    result={'ok':True,'nodes':len(current),'routes_changed':len(updates),
            'links_added':len(added),'links_removed':len(removed),
            'healthy_links':len(healthy),'pending_links':failed,
            'topology_readable':plan is not None}
    if joined:result['nodes_joined']=joined
    if left:result['nodes_left']=left
    if updates or added or removed or left:
        result['status']=_routed_mesh_static_status(progress=progress)
    return result


def mesh_wireguard_static_apply_process(inventory,automatic,progress,*,enroll_fresh_boot=False):
    if automatic:return mesh_wireguard_reconcile_process(inventory,progress)
    return mesh_wireguard_apply_process(inventory,automatic,progress,static=True,enroll_fresh_boot=enroll_fresh_boot)


def mesh_wireguard_hot_stage_process(inventory,automatic,progress):
    return mesh_wireguard_apply_process(inventory,automatic,progress,static=True,migrate=True)


def mesh_wireguard_pause_legacy_process(inventory,automatic,progress):
    """Lab only: verify all replacement paths, then pause only old routing."""
    from mesh_wg_profile import require_legacy_pause_opt_in
    from mesh_wg_route_profile import validate as validate_routes
    require_legacy_pause_opt_in()
    if automatic:raise ValueError('The lab legacy pause requires a separate request')
    servers={row['id']:dict(row,_wg_pinned=True) for row in server_rows()}
    if not 1<=len(servers)<=7:
        raise ValueError('A registered laboratory topology is required')
    nodes=('local',*sorted(servers))
    manifests={}
    for sid in nodes:
        rows=_routed_mesh_profile_snapshot(sid,servers,phase='lab.migration.pause')
        address=(rows.get('rmesh-wg-route-address') or {}).get('config')
        selector=(rows.get('rmesh-wg-route-select') or {}).get('config')
        validate_routes(address,'rmesh-wg-route-address')
        validate_routes(selector,'rmesh-wg-route-select')
        if address!={**selector,'kind':'mesh-wg-route-address'} or not address.get('borrowed'):
            raise ValueError('Every node must retain its staged legacy address binding')
        manifests[sid]=address['manifest']
    ips={row['source']+'/32' for row in manifests.values()}
    if len(ips)!=len(nodes) or len({row['pool'] for row in manifests.values()})!=1:
        raise ValueError('A consistent staged Mesh address pool is required')
    def verify_paths(step):
        for sid,manifest in manifests.items():
            progress('mesh.apply.phase.wireguard_migration_'+step+':'+sid)
            if {row['prefix'] for row in manifest['routes']}!=ips-{manifest['source']+'/32'}:
                raise ValueError('A staged node lacks a route to another original Mesh IP')
            checks=[dict(source=manifest['source'],peer=row['prefix'].split('/')[0],
                         devices=[row['device']],routed='static') for row in manifest['routes']]
            reply=mesh_wg_verify_host(checks) if sid=='local' else server_remote(
                servers[sid],{'op':'mesh-wg-verify','checks':checks})
            if not isinstance(reply,dict) or reply.get('ok') is not True:
                raise ValueError('End-to-end staged WireGuard traffic was not verified')

    verify_paths('verify')

    attempted=[]
    progress('mesh.apply.phase.cleanup_old')
    try:
        for sid in nodes:
            attempted.append(sid)
            reply=_routed_mesh_profile_call(sid,servers,{
                'op':'profile','group':'network','id':'rmesh-routes','action':'mesh-legacy-routing-pause'})
            if (not isinstance(reply,dict) or reply.get('ok') is not True
                    or reply.get('paused') is not True or reply.get('rollback_saved') is not True):
                raise RuntimeError('A node did not confirm the dedicated legacy pause')
        verify_paths('confirm')
    except Exception:
        uncertain=[]
        for sid in reversed(attempted):
            try:
                reply=_routed_mesh_profile_call(sid,servers,{
                    'op':'profile','group':'network','id':'rmesh-routes','action':'mesh-legacy-routing-restore'})
                if not isinstance(reply,dict) or reply.get('restored') is not True:
                    uncertain.append(sid)
            except Exception:
                uncertain.append(sid)
        if uncertain:
            raise RuntimeError('Legacy pause failed and recovery needs review on: '+', '.join(uncertain)) from None
        raise RuntimeError('Legacy pause failed; prior routing restored') from None
    return {'ok':True,'nodes':len(nodes),'legacy_routing_paused':True,'legacy_profiles_retained':True}


def routed_mesh_live_plan(data=None,progress=None,*,wireguard_only=False,skip_isolated=False):
    """Serialize read-only Mesh planning against apply, reconcile, and delete."""
    if progress is not None:progress('mesh.plan.phase.waiting_for_lock')
    if not ROUTED_MESH_APPLY_LOCK.acquire(timeout=ROUTED_MESH_LOCK_WAIT_SECONDS):
        raise RuntimeError('Mesh is busy with another operation; wait for it to finish, then refresh.')
    try:
        options={'wireguard_only':True} if wireguard_only else {}
        if skip_isolated:options['skip_isolated']=True
        return _routed_mesh_live_plan_locked(data,progress=progress,**options)
    finally:
        ROUTED_MESH_APPLY_LOCK.release()

def _routed_mesh_live_plan_locked(data=None,progress=None,*,wireguard_only=False,skip_isolated=False):
    """Create a read-only routed-mesh plan from the latest server inventory."""
    def report(phase):
        if progress is not None:progress(phase)

    data=data or {}
    if not isinstance(data,dict) or set(data)-{'link_pool','mesh_pool','max_paths'}:
        raise ValueError('Unexpected routed mesh inventory option')
    with MONITOR_LOCK:
        statuses=[dict(item,tunnels=list(item.get('tunnels',[]))) for item in MONITOR_SERVERS]
        local_health=dict(MONITOR_TUNNELS)
    local={'id':'local','reachable':True,'tunnels':[]}
    for item in rows():
        health=local_health.get(item['id'],{})
        local['tunnels'].append({**item,'health':health,
            'live':{'active':health.get('reachable') is True}})
    servers={item['id']:dict(item,_wg_pinned=wireguard_only) for item in server_rows()}
    # MONITOR_SERVERS is refreshed periodically, so it can briefly retain a
    # deleted server after the authoritative server record has been removed.
    # Drop those stale rows before using the inventory to make remote calls.
    statuses=[item for item in statuses if item.get('id')=='local' or item.get('id') in servers]
    statuses=[local if item.get('id')=='local' else item for item in statuses]
    status_ids={item.get('id') for item in statuses}
    if 'local' not in status_ids:statuses.insert(0,local)
    if set(servers)-status_ids:
        missing=', '.join(sorted(set(servers)-status_ids))
        raise RuntimeError(f'{missing} — Server tunnel inventory is still loading; retry shortly')
    snapshots={'local':network_snapshot()}
    remotes=[item for item in statuses if item.get('id')!='local']
    report('mesh.plan.phase.read_network:local')
    with ThreadPoolExecutor(max_workers=min(8,max(1,len(remotes)))) as pool:
        def read_network(status):
            report(f"mesh.plan.phase.read_network:{status['id']}")
            try:
                return status['id'],server_remote(servers[status['id']],{'op':'network-info'})
            except Exception:
                if not wireguard_only:
                    raise
                raise RuntimeError(f"{status['id']} — دریافت اطلاعات شبکه ممکن نشد. از دکمهٔ ساخت Mesh هویت میزبان و واسطه را تأیید و اتصال را بررسی کنید.") from None
        results=list(pool.map(read_network,remotes))
    snapshots.update(results)
    # Our own deterministic XFRM/WireGuard devices must not look like
    # collisions when an already-applied mesh is previewed or reconciled.
    # Keep every unrelated interface in the collision check.
    mesh_profiles={}
    profile_requests=[('local',None)] + [(sid,server) for sid,server in servers.items()]
    outer_phase=_MESH_OPERATION_PHASE.get()
    plan_phase=f'{outer_phase}.plan.list_profiles' if outer_phase else 'plan.list_profiles'
    def managed_mesh_interfaces(entry):
        sid,server=entry
        report(f'mesh.plan.phase.list_profiles:{sid}')
        try:
            profile_configs={profile_id:entry['config'] for profile_id,entry
                in _routed_mesh_profile_snapshot(sid,servers,phase=plan_phase).items()}
        except MeshSnapshotError:
            raise
        except Exception as error:
            raise format_mesh_snapshot_error(
                phase=plan_phase,node_id=sid,profile_id='inventory',
                step='list',detail=error) from error
        try:
            return sid,managed_mesh_resources(profile_configs,wireguard_only=wireguard_only)
        except ValueError:
            if not wireguard_only:
                raise
            raise ValueError(f'{sid} — اطلاعات پروفایل قبلی Mesh نامعتبر است. وضعیت قبلی را پیش از مهاجرت بررسی کنید.') from None
    with ThreadPoolExecutor(max_workers=min(8,max(1,len(profile_requests)))) as pool:
        mesh_profiles=dict(pool.map(managed_mesh_interfaces,profile_requests))
    for sid,owned in mesh_profiles.items():
        if sid not in snapshots:continue
        snapshots[sid]=filter_owned_mesh_resources(snapshots[sid],owned)
    resources=list(mesh_profiles.values())
    current_link_pools=sorted({pool for row in resources for pool in row['link_pools']})
    current_mesh_pools=sorted({pool for row in resources for pool in row['mesh_pools']})
    if wireguard_only:
        static_link_pools=sorted({pool for row in resources for pool in row['static_link_pools']})
        static_mesh_pools=sorted({pool for row in resources for pool in row['static_mesh_pools']})
        if static_link_pools:current_link_pools=static_link_pools
        if static_mesh_pools:current_mesh_pools=static_mesh_pools
    mesh_pool=data.get('mesh_pool')
    if mesh_pool is None:
        mesh_pool=choose_private_pool(snapshots,preferred=current_mesh_pools,
            candidates=MESH_POOL_CANDIDATES,unavailable=([data['link_pool']] if 'link_pool' in data else ()))
    link_pool=data.get('link_pool')
    if link_pool is None:
        link_pool=choose_private_pool(snapshots,preferred=current_link_pools,
            candidates=LINK_POOL_CANDIDATES,unavailable=(mesh_pool,))
    return routed_mesh_inventory_plan(statuses,snapshots,
        link_pool=link_pool,
        mesh_pool=mesh_pool,
        max_paths=data.get('max_paths',16),**({'wireguard_only':True} if wireguard_only else {}),
        **({'skip_isolated':True} if skip_isolated else {}))

def routed_mesh_plan_async_worker(report_progress,data=None):
    """Build a live inventory preview outside the HTTP request."""
    report_progress('mesh.plan.phase.check_inventory')
    result=routed_mesh_live_plan(data,progress=report_progress,wireguard_only=True,skip_isolated=True)
    report_progress('mesh.plan.phase.completed')
    return result

def _routed_mesh_profile_call(server_id,servers,request):
    result=privileged(request,timeout=120) if server_id=='local' else server_remote(servers[server_id],{'op':'mesh-profile','request':request})
    if isinstance(result,dict) and result.get('error'):raise RuntimeError(result['error'])
    return result

def _routed_mesh_profile_snapshot(server_id,servers,include_status=False,phase=None):
    """Read all managed Mesh configs (and optionally their status) in one SSH round trip."""
    active_phase=phase or _MESH_OPERATION_PHASE.get() or 'snapshot'
    if server_id!='local':
        try:
            result=server_remote(servers[server_id],{
                'op':'mesh-profile-snapshot','include_status':bool(include_status)})
        except MeshSnapshotError:
            raise
        except Exception as error:
            parsed=parse_remote_snapshot_error(str(error))
            if parsed is not None:
                raise format_mesh_snapshot_error(
                    phase=active_phase,node_id=server_id,profile_id=parsed['profile'],
                    step=parsed['step'],detail=parsed['detail'],
                    explicit_code=parsed['explicit_code'],attempts=parsed['attempts']) from None
            raise format_mesh_snapshot_error(
                phase=active_phase,node_id=server_id,profile_id='inventory',
                step='snapshot',detail=error) from None
    else:
        retries=0
        def local_call(step,profile_id,request):
            nonlocal retries
            attempt=0
            while True:
                attempt+=1
                try:
                    response=privileged(request,timeout=30)
                except Exception as error:
                    if (attempt<=MESH_SNAPSHOT_MAX_RETRIES_PER_READ
                            and retries<MESH_SNAPSHOT_MAX_RETRIES_PER_SNAPSHOT
                            and is_transient_snapshot_read_error(exc=error)):
                        retries+=1
                        time.sleep(MESH_SNAPSHOT_RETRY_DELAY)
                        continue
                    raise format_mesh_snapshot_error(
                        phase=active_phase,node_id=server_id,profile_id=profile_id,
                        step=step,detail=f'{type(error).__name__}: {error}',
                        explicit_code=type(error).__name__,attempts=attempt) from None
                if not isinstance(response,dict):
                    raise format_mesh_snapshot_error(
                        phase=active_phase,node_id=server_id,profile_id=profile_id,
                        step=step,detail=f'unexpected reply type {type(response).__name__}',
                        explicit_code='malformed_status_reply' if step=='status' else 'invalid_snapshot_response',
                        attempts=attempt)
                if 'error' in response:
                    err=response.get('error')
                    if (attempt<=MESH_SNAPSHOT_MAX_RETRIES_PER_READ
                            and retries<MESH_SNAPSHOT_MAX_RETRIES_PER_SNAPSHOT
                            and is_transient_snapshot_read_error(detail=str(err or ''))):
                        retries+=1
                        time.sleep(MESH_SNAPSHOT_RETRY_DELAY)
                        continue
                    raise format_mesh_snapshot_error(
                        phase=active_phase,node_id=server_id,profile_id=profile_id,
                        step=step,detail=err or 'privileged helper returned an empty error',
                        explicit_code='privileged_error',attempts=attempt)
                return response

        listed=local_call('list','inventory',{'op':'profile','group':'network','id':'inventory','action':'list'})
        if 'items' not in listed:
            raise format_mesh_snapshot_error(
                phase=active_phase,node_id=server_id,profile_id='inventory',
                step='list',explicit_code='missing_inventory',
                detail='profile inventory reply is missing items')
        if not isinstance(listed.get('items'),list) or any(not isinstance(x,str) for x in listed['items']):
            raise format_mesh_snapshot_error(
                phase=active_phase,node_id=server_id,profile_id='inventory',
                step='list',explicit_code='malformed_inventory',
                detail='profile inventory items must be a list of strings')
        items={}
        for profile_id in listed['items']:
            if not profile_id.startswith('rmesh-'):continue
            config=local_call('read',profile_id,{'op':'profile','group':'network','id':profile_id,'action':'read'})
            if 'config' not in config or config.get('config') is None:
                raise format_mesh_snapshot_error(
                    phase=active_phase,node_id=server_id,profile_id=profile_id,
                    step='read',explicit_code='missing_config',
                    detail='profile read reply is missing config')
            if not isinstance(config.get('config'),dict) or not config['config']:
                raise format_mesh_snapshot_error(
                    phase=active_phase,node_id=server_id,profile_id=profile_id,
                    step='read',explicit_code='malformed_config',
                    detail='profile read reply config is malformed')
            entry={'config':config['config']}
            if include_status:
                status=local_call('status',profile_id,{'op':'profile','group':'network','id':profile_id,'action':'status'})
                entry['status']=status
            items[profile_id]=entry
        result={'items':items}
    return validate_mesh_profile_snapshot(
        result,node_id=server_id,phase=active_phase,include_status=bool(include_status))

def _routed_mesh_validate_profiles(servers,desired,progress=None):
    """Validate every generated profile on its target before changing live Mesh state."""
    for server_id in sorted(desired):
        if progress is not None:progress(f'mesh.apply.phase.validate_profiles_server:{server_id}')
        for profile_id,config in sorted(desired[server_id].items()):
            try:
                _routed_mesh_profile_call(server_id,servers,{
                    'op':'profile','group':'network','id':profile_id,
                    'action':'validate','config':config})
            except Exception as error:
                raise RuntimeError(
                    f'Mesh profile validation failed on {server_id}/{profile_id}: {error}') from error

def _routed_mesh_keypair(server_id,servers):
    if server_id=='local':
        private=subprocess.run(['/usr/bin/wg','genkey'],capture_output=True,text=True,check=True,timeout=5).stdout.strip()
        public=subprocess.run(['/usr/bin/wg','pubkey'],input=private+'\n',capture_output=True,text=True,check=True,timeout=5).stdout.strip()
        return {'private_key':private,'public_key':public}
    return server_remote(servers[server_id],{'op':'mesh-keygen'})

def _routed_mesh_profile_action(server_id,servers,profile_id,action,config=None,previous=None):
    request={'op':'profile','group':'network','id':profile_id,'action':action}
    if config is not None:request['config']=config
    if previous is not None:request['previous']=previous
    return _routed_mesh_profile_call(server_id,servers,request)

def _routed_mesh_ipsec_status(progress=None):
    def report(phase):
        if progress is not None:progress(phase)

    servers={item['id']:item for item in server_rows()}
    outer_phase=_MESH_OPERATION_PHASE.get()
    status_scope=outer_phase or 'status'
    status_phase=f'{status_scope}.read_profiles'
    report('mesh.status.phase.check_topology')
    with _mesh_phase_scope(status_scope):
        plan=routed_mesh_live_plan()
    node_ids={node['id'] for node in plan.get('nodes',[])}
    if node_ids!={'local',*servers}:raise RuntimeError('Mesh status does not match the registered server inventory; refresh and retry.')
    def inspect_node(server_id):
        report(f'mesh.status.phase.list_profiles:{server_id}')
        states={}
        profile_snapshot=_routed_mesh_profile_snapshot(
            server_id,servers,include_status=True,phase=status_phase)
        for profile_id,entry in profile_snapshot.items():
            report(f'mesh.status.phase.read_profile:{server_id}:{profile_id}')
            config=entry['config']
            parsed=parse_mesh_profile_status(
                config,entry['status'],node_id=server_id,
                profile_id=profile_id,phase=status_phase)
            states[profile_id]={'active':parsed['active'],'unit_active':parsed['unit_active'],
                                'ipsec':parsed['ipsec'],'config':config,'bird':parsed['bird']}
        return server_id,states
    with ThreadPoolExecutor(max_workers=min(8,max(1,len(node_ids)))) as pool:
        states_by_node=dict(pool.map(inspect_node,node_ids))
    if not any(states_by_node.values()):
        result=empty_routed_mesh_status(plan)
        cache_shared_mesh_status(result)
        return result
    existing={sid:{pid:entry['config'] for pid,entry in states.items() if entry.get('config')}
              for sid,states in states_by_node.items()}
    # A healthy underlay does not guarantee that its Mesh CHILD_SA is active.
    # Treat a failed/inactive XFRM profile as a failed edge so status reflects
    # the forwarding graph BIRD can actually use, not just the backhaul graph.
    plan=dict(plan)
    effective_links=[]
    retryable_links=[]
    for link in plan['links']:
        profile_id=_link_profile_id(link['id'])
        endpoints=(link['a'],link['b'])
        ipsec_ready=all(
            (states_by_node.get(sid,{}).get(profile_id,{}).get('config') or {}).get('active') is True
            and states_by_node.get(sid,{}).get(profile_id,{}).get('active') is True
            for sid in endpoints)
        if link.get('up') and not ipsec_ready:
            retryable_links.append(link['id'])
        effective_links.append(dict(link,up=bool(link.get('up') and ipsec_ready)))
    plan['links']=effective_links
    possible_links={link['id'] for link in effective_links if link.get('up')}
    plan['ready']=mesh_graph_connected(node_ids,effective_links,possible_links)
    desired=desired_mesh_profiles(plan,existing)
    node_plans={node['id']:node for node in plan['nodes']}
    desired_ids={sid:set(configs) for sid,configs in desired.items()}
    configured={sid:{pid:states_by_node[sid].get(pid,{}).get('config')==config
                      for pid,config in configs.items()} for sid,configs in desired.items()}
    def peer_up(server_id, local_ip, peer_ip):
        bird=states_by_node.get(server_id,{}).get('rmesh-bgp',{}).get('bird') or {}
        rows=desired[server_id]['rmesh-bgp']['peers']
        rows=sorted(rows,key=lambda row:(int(ipaddress.IPv4Address(row['peer_ip'])),
                                         int(ipaddress.IPv4Address(row['local_ip'])),row['interface']))
        for row in rows:
            if row['local_ip']==local_ip and row['peer_ip']==peer_ip:
                return bool((bird.get('active') is True) and
                    any(peer.get('name')==peer_protocol_name(row) and peer.get('state')=='up' for peer in bird.get('peers',[])) and
                    any(session.get('address')==peer_ip and session.get('state')=='up' for session in bird.get('bfd_sessions',[])))
        return False
    nodes=[]
    for sid,node in node_plans.items():
        route_state=states_by_node.get(sid,{}).get('rmesh-routes',{})
        bgp_state=states_by_node.get(sid,{}).get('rmesh-bgp',{}).get('bird') or {}
        is_configured=all(configured[sid].values())
        # A node stays active when a redundant XFRM edge is unavailable. The
        # edge's own health/configuration is reported on the link row; treating
        # that one edge as a node-wide outage would defeat Mesh failover.
        required={f"{peer['mesh_ip']}/32" for peer_id,peer in node_plans.items() if peer_id!=sid}
        is_active=bool(route_state.get('active') and has_mesh_host_routes(bgp_state,required))
        nodes.append({'id':sid,'mesh_ip':node['mesh_ip'],'active':is_active,'configured':is_configured,
                      'routes':int(bgp_state.get('route_count') or 0),
                      'links':sum(sid in (link['a'],link['b']) for link in plan['links'])})
    links=[]
    for link in plan['links']:
        pid=_link_profile_id(link['id'])
        ends=(link['a'],link['b'])
        is_configured=all(configured[sid].get(pid,False) for sid in ends)
        active=bool(link.get('up') and is_configured and
                    peer_up(link['a'],link['locals'][link['a']],link['locals'][link['b']]) and
                    peer_up(link['b'],link['locals'][link['b']],link['locals'][link['a']]))
        links.append({'id':link['id'],'a':link['a'],'b':link['b'],'active':active,
                      'configured':is_configured,'interfaces':link['interfaces'],'locals':link['locals']})
    stale=[{'server':sid,'id':pid} for sid,rows in states_by_node.items() for pid in rows if pid not in desired_ids[sid]]
    routes=sum(node['routes'] for node in nodes)
    observed={sid:(states.get('rmesh-bgp',{}).get('bird') or {})
              for sid,states in states_by_node.items()}
    healthy_links=healthy_mesh_links(node_ids,plan['links'],desired,observed)
    routing_verified=bool(plan.get('ready') and nodes and
                 all(node['active'] and node['configured'] for node in nodes) and
                 all(link['configured'] for link in links) and
                 mesh_graph_connected(node_ids,plan['links'],healthy_links))
    applied=routing_verified and not stale
    result={'ok':True,'installed':True,'applied':applied,'routing_verified':routing_verified,'ready':bool(plan.get('ready')),'nodes':nodes,'links':links,
            'node_count':len(nodes),'link_count':len(links),'active_link_count':sum(link['active'] for link in links),
            'route_count':routes,'address_pools':plan.get('address_pools',{}),'stale_profiles':stale,
            'warnings':plan.get('warnings',[]),'notices':plan.get('notices',[]),
            'retryable_links':retryable_links}
    cache_shared_mesh_status(result)
    return result

def _routed_mesh_wireguard_status_legacy():
    """Read installed routed-mesh links and route-profile state for the panel map."""
    servers={item['id']:item for item in server_rows()}
    plan=routed_mesh_live_plan()
    node_ids=[node['id'] for node in plan.get('nodes',[])]
    if set(node_ids)!={'local',*servers}:
        raise RuntimeError('Mesh status does not match the registered server inventory; refresh and retry.')
    def inspect_node(server_id):
        listed=_routed_mesh_profile_call(server_id,servers,{'op':'profile','group':'network','id':'inventory','action':'list'})
        profile_ids=[profile_id for profile_id in listed.get('items',[]) if profile_id.startswith('rmesh-')]
        states={}
        for profile_id in profile_ids:
            status=_routed_mesh_profile_call(server_id,servers,{'op':'profile','group':'network','id':profile_id,'action':'status'})
            config=_routed_mesh_profile_call(server_id,servers,{'op':'profile','group':'network','id':profile_id,'action':'read'}).get('config')
            states[profile_id]={'active':'ActiveState=active' in status.get('output',''),'config':config}
        return server_id,states
    with ThreadPoolExecutor(max_workers=min(8,max(1,len(node_ids)))) as pool:
        profile_states=dict(pool.map(inspect_node,node_ids))
    node_plans={node['id']:node for node in plan['nodes']}
    expected_profile_ids={server_id:{'rmesh-routes'} for server_id in node_plans}
    expected_link_configs={}
    for link in plan['links']:
        profile_id='rmesh-'+link['id']
        for server_id,peer_id in ((link['a'],link['b']),(link['b'],link['a'])):
            expected_profile_ids[server_id].add(profile_id)
            underlay=link['underlay'][server_id]
            peer_underlay=link['underlay'][peer_id]
            expected_link_configs[(server_id,profile_id)]={
                'kind':'wireguard','interface':link['interfaces'][server_id],
                'outer_peer':underlay['endpoint'],'inner_local':link['locals'][server_id]+'/31',
                'inner_peer':link['locals'][peer_id]+'/31','listen_port':underlay['listen_port'],
                'endpoint_port':peer_underlay['listen_port'],'keepalive':25,'mtu':1300,
                'allowed_ips':[plan['address_pools']['mesh_pool']]}
    nodes=[]
    for server_id,node in node_plans.items():
        requirements=sorted({'rmesh-'+link['id'] for link in plan['links'] if server_id in (link['a'],link['b'])})
        route_rows=[{'prefix':route['prefix'],'nexthops':[{'via':hop['via'],'interface':hop['interface']} for hop in route['nexthops']]}
                    for route in node['routes']]
        expected_route={'kind':'routes','mesh_ip':node['mesh_ip'],
            'mesh_pool':plan['address_pools']['mesh_pool'],'fallback_metric':256,
            'routes':route_rows,'requires':requirements}
        entry=profile_states.get(server_id,{}).get('rmesh-routes',{})
        configured=entry.get('config')==expected_route
        active=entry.get('active',False) and configured
        nodes.append({'id':server_id,'mesh_ip':node['mesh_ip'],'active':active,'configured':configured,
            'routes':len(node.get('routes',[])),'links':sum(server_id in (link['a'],link['b']) for link in plan['links'])})
    links=[]
    for link in plan['links']:
        profile_id='rmesh-'+link['id']
        ends={server_id:profile_states.get(server_id,{}).get(profile_id,{}) for server_id in (link['a'],link['b'])}
        configured=all(entry.get('config') is not None and all(entry['config'].get(key)==value
            for key,value in expected_link_configs[(server_id,profile_id)].items())
            for server_id,entry in ends.items())
        active=configured and all(entry.get('active',False) for entry in ends.values())
        links.append({'id':link['id'],'a':link['a'],'b':link['b'],'active':active,
            'configured':configured,
            'interfaces':link['interfaces'],'locals':link['locals']})
    stale_profiles=[{'server':server_id,'id':profile_id}
        for server_id,profiles in profile_states.items()
        for profile_id in profiles if profile_id not in expected_profile_ids.get(server_id,set())]
    route_count=sum(node['routes'] for node in nodes)
    applied=bool(plan.get('ready') and nodes and all(node['active'] and node['configured'] for node in nodes)
        and links and all(link['active'] and link['configured'] for link in links) and not stale_profiles)
    result={'ok':True,'applied':applied,'ready':bool(plan.get('ready')),'nodes':nodes,'links':links,
        'node_count':len(nodes),'link_count':len(links),'active_link_count':sum(link['active'] for link in links),
        'route_count':route_count,'address_pools':plan.get('address_pools',{}),
        'stale_profiles':stale_profiles,'warnings':plan.get('warnings',[]),'notices':plan.get('notices',[])}
    cache_shared_mesh_status(result)
    return result

def _routed_mesh_static_status(progress=None):
    """Report only installed static Mesh; never ask old IPsec or BIRD for status."""
    from mesh_wg_reconcile import compute_updates,installed_generation

    def report(phase):
        if progress is not None:progress(phase)

    servers={row['id']:dict(row,_wg_pinned=True) for row in server_rows()}
    node_ids=('local',*sorted(servers))
    def inventory(sid):
        rows=_routed_mesh_profile_snapshot(sid,servers,include_status=False,phase='status.read_profiles')
        return sid,{ident:entry['config'] for ident,entry in rows.items()}

    report('mesh.status.phase.check_topology')
    with ThreadPoolExecutor(max_workers=min(8,len(node_ids))) as pool:
        snapshots=dict(pool.map(inventory,node_ids))
    mesh_rows={sid:{ident:cfg for ident,cfg in rows.items() if ident.startswith('rmesh-wg-')}
               for sid,rows in snapshots.items()}
    legacy=[{'server':sid,'id':ident} for sid,rows in snapshots.items()
            for ident in sorted(rows) if ident not in mesh_rows[sid]]
    result=dict(empty_routed_mesh_status({}),backend='wireguard-static',legacy_profiles=len(legacy),
                forwarding_verified=False,routing_verified=False)
    if not any(mesh_rows.values()):
        if legacy:
            result.update(installed=True,state='legacy',stale_profiles=legacy,
                          nodes=[{'id':sid,'active':None} for sid in node_ids],node_count=len(node_ids))
        else:
            result.update(state='absent')
        return result

    try:
        configs,members=installed_generation(mesh_rows)
        if not configs:
            raise ValueError('Missing WireGuard address leases')
        # This is a read-only consistency check: no update is applied here.
        compute_updates(configs,members,set(members))
        if any(cfg['table']!=54000 for cfg in configs.values()):
            raise ValueError('Unknown WireGuard routing table')
    except ValueError:
        result.update(installed=True,state='unknown',stale_profiles=legacy,
                      nodes=[{'id':sid,'active':None} for sid in node_ids],node_count=len(node_ids))
        return result

    def verify(sid,checks):
        try:
            reply=mesh_wg_verify_host(checks) if sid=='local' else server_remote(
                servers[sid],{'op':'mesh-wg-verify','checks':checks})
        except (RuntimeError,OSError,subprocess.TimeoutExpired):
            return None
        return reply['ok'] if isinstance(reply,dict) and type(reply.get('ok')) is bool else None

    def inspect_link(item):
        ident,ends=item
        a,b=sorted(ends)
        def local_ip(cfg):return cfg['inner_local'].split('/')[0]
        ready=[]
        for sid,config in sorted(ends.items()):
            ready.append(verify(sid,[dict(source=local_ip(config),peer=config['inner_peer'].split('/')[0],
                                          devices=[config['interface']],routed=False)]))
        return {'id':ident,'a':a,'b':b,'active':False if False in ready else (True if all(ready) else None),'configured':True,
                'locals':{sid:local_ip(cfg) for sid,cfg in ends.items()}}

    def inspect_routes(sid):
        manifest=configs[sid]['manifest']
        rows=manifest['routes']
        destinations={cfg['manifest']['source']+'/32' for other,cfg in configs.items() if other!=sid}
        complete={row['prefix'] for row in rows}==destinations
        verified=bool(rows) and verify(sid,[dict(source=manifest['source'],peer=row['prefix'].split('/')[0],
                                                devices=[row['device']],routed='static') for row in rows])
        return {'id':sid,'mesh_ip':manifest['source'],'active':complete and verified,
                'configured':complete,'routes':len(rows),'verified_routes':len(rows) if verified else 0}

    report('mesh.status.phase.wireguard_probe')
    with ThreadPoolExecutor(max_workers=8) as pool:
        links=list(pool.map(inspect_link,sorted(members.items())))
        nodes=list(pool.map(inspect_routes,sorted(configs)))
    forwarding=all(node['active'] is True for node in nodes)
    inactive=[row['id'] for row in links if row['active'] is False]
    unknown=any(row['active'] is None for row in nodes+links)
    result.update(installed=True,ready=not unknown,applied=forwarding and not legacy and not unknown,
                  state='mixed' if legacy else ('unknown' if unknown else ('verified' if forwarding else 'degraded')),
                  forwarding_verified=forwarding,routing_verified=forwarding,
                  nodes=nodes,links=links,stale_profiles=legacy,
                  retryable_links=inactive,node_count=len(nodes),link_count=len(links),
                  active_link_count=sum(row['active'] is True for row in links),
                  route_count=sum(node['routes'] for node in nodes),
                  verified_route_count=sum(node['verified_routes'] for node in nodes),
                  excluded_nodes=sorted(set(node_ids)-set(configs)),
                  address_pools={'mesh_pool':next(iter(configs.values()))['manifest']['pool']})
    return result


def routed_mesh_status(progress=None):
    """Read static WireGuard Mesh status under the same lock as Apply."""
    if progress is not None:progress('mesh.status.phase.waiting_for_lock')
    if not ROUTED_MESH_APPLY_LOCK.acquire(timeout=ROUTED_MESH_STATUS_LOCK_WAIT_SECONDS):
        raise RuntimeError('Mesh is busy with another operation; live status read stopped after waiting four minutes.')
    try:
        result=_routed_mesh_static_status(progress=progress)
        return cache_shared_mesh_status(result)
    finally:
        ROUTED_MESH_APPLY_LOCK.release()

def routed_mesh_status_async_worker(report_progress):
    """Refresh live Mesh state in a worker so slow SSH reads cannot hold HTTP open."""
    report_progress('mesh.status.phase.check_topology')
    try:
        result=routed_mesh_status(progress=report_progress)
        if not isinstance(result,dict) or not isinstance(result.get('nodes'),list):
            keys=','.join(sorted(result)) if isinstance(result,dict) else type(result).__name__
            raise RuntimeError(f'پاسخ داخلی وضعیت Mesh معتبر نیست؛ فیلدها: {keys}')
        report_progress('mesh.status.phase.completed')
        return result
    except Exception as error:
        global SHARED_MESH_STATUS_LAST_ERROR
        with SHARED_MESH_STATUS_LOCK:SHARED_MESH_STATUS_LAST_ERROR=str(error)[:500]
        raise

def shared_mesh_view_snapshot():
    """Build a secret-free display snapshot of the central Mesh topology."""
    layout=load_mesh_layout()
    servers={item['id']:item for item in server_rows()}
    with MONITOR_LOCK:
        statuses=[dict(item,tunnels=list(item.get('tunnels',[]))) for item in MONITOR_SERVERS]
        local_health=dict(MONITOR_TUNNELS)
    with SHARED_MESH_STATUS_LOCK:mesh_status=dict(SHARED_MESH_STATUS)
    status_by_id={item.get('id'):item for item in statuses}
    mesh_nodes={item.get('id'):item for item in mesh_status.get('nodes',[]) if isinstance(item,dict)}
    nodes=[{'id':'local','name':'سرور مرکزی','host':'سرور پنل','location':'abroad','reachable':True,
            'mesh_ip':mesh_nodes.get('local',{}).get('mesh_ip'),'active':mesh_nodes.get('local',{}).get('active'),
            'configured':mesh_nodes.get('local',{}).get('configured')}]
    for ident,server in sorted(servers.items()):
        monitored=status_by_id.get(ident,{})
        mesh_node=mesh_nodes.get(ident,{})
        nodes.append({'id':ident,'name':ident,'host':server.get('host',''),'location':server.get('location','abroad'),
            'reachable':monitored.get('reachable'),'mesh_ip':mesh_node.get('mesh_ip'),
            'active':mesh_node.get('active'),'configured':mesh_node.get('configured')})
    known={node['id'] for node in nodes}
    host_to_id={str(node.get('host','')).strip().lower():node['id'] for node in nodes if node.get('host')}
    all_tunnels=[dict(item,server_id='local',health=local_health.get(item.get('id'),{})) for item in rows()]
    for status in statuses:
        if status.get('id')=='local':continue
        all_tunnels.extend(dict(item,server_id=str(status.get('id')),health=item.get('health') or {})
                           for item in status.get('tunnels',[]) if isinstance(item,dict))
    counts={}
    for tunnel in all_tunnels:
        ident=tunnel['server_id']
        counts[ident]=counts.get(ident,0)+1
    for node in nodes:
        ident=node['id']
        monitored=status_by_id.get(ident,{})
        version=APP_VERSION if ident=='local' else monitored.get('app_version')
        services=monitored.get('services')
        node['app_version']=version if isinstance(version,str) and re.fullmatch(r'[a-z]+\.\d{1,4}|\d+(?:\.\d+){1,3}',version) else None
        node['panel_active']=all(value=='active' for value in services) if isinstance(services,list) and services else None
        node['tunnel_count']=counts.get(ident,0) if ident=='local' or monitored.get('reachable') is True else None
    by_tunnel={}
    for tunnel in all_tunnels:by_tunnel.setdefault(str(tunnel.get('id','')),[]).append(tunnel)
    groups={}
    def add_link(a,b,kind,active):
        if a==b or a not in known or b not in known:return
        a,b=sorted((a,b));key=(a,b)
        group=groups.setdefault(key,{'id':'pair:'+a+':'+b,'a':a,'b':b,'tunnel_count':0,'mesh_count':0,'active_count':0})
        group[kind+'_count']+=1
        if active:group['active_count']+=1
    for ident,items in by_tunnel.items():
        if not ident:continue
        endpoints=list({str(item.get('server_id') or 'local'):item for item in items}.values())
        active=any((item.get('health') or {}).get('state')=='up' for item in items)
        if len(endpoints)>1:
            source=str(endpoints[0].get('server_id') or 'local')
            for endpoint in endpoints[1:]:add_link(source,str(endpoint.get('server_id') or 'local'),'tunnel',active)
        elif endpoints:
            item=endpoints[0];source=str(item.get('server_id') or 'local');meta=item.get('metadata') or {}
            peer=str(meta.get('outer_peer') or meta.get('peer') or '').strip().lower()
            if peer.startswith('[') and ']:' in peer:peer=peer[1:peer.index(']')]
            elif peer.count(':')==1:peer=peer.rsplit(':',1)[0]
            target=host_to_id.get(peer)
            if target:add_link(source,target,'tunnel',active)
    for link in mesh_status.get('links',[]):
        if isinstance(link,dict) and link.get('a') in known and link.get('b') in known:
            add_link(link['a'],link['b'],'mesh',link.get('active') is True)
    links=[]
    for group in sorted(groups.values(),key=lambda item:(item['a'],item['b'])):
        group['count']=group['tunnel_count']+group['mesh_count']
        group['active']=group['active_count']==group['count']
        links.append(group)
    tunnel_count=sum(link['tunnel_count'] for link in links)
    mesh_link_count=sum(link['mesh_count'] for link in links)
    display_tunnels=[]
    for tunnel in all_tunnels:
        metadata=tunnel.get('metadata') or {}
        display_tunnels.append({'id':str(tunnel.get('id','')),'server_id':str(tunnel.get('server_id') or 'local'),
            'metadata':{key:metadata[key] for key in ('peer','outer_peer') if isinstance(metadata,dict) and metadata.get(key)},
            'health':{'state':(tunnel.get('health') or {}).get('state','unknown')}})
    display_mesh_nodes=[{'id':item.get('id'),'mesh_ip':item.get('mesh_ip')} for item in mesh_nodes.values()]
    display_mesh_links=[{key:item.get(key) for key in ('id','a','b','active','locals')}
                        for item in mesh_status.get('links',[]) if isinstance(item,dict)]
    return {'schema':1,'source':'central','generated_at':int(time.time()),'applied':bool(mesh_status.get('applied')),
        'ready':bool(mesh_status.get('ready')),'node_count':len(nodes),'link_count':tunnel_count+mesh_link_count,
        'link_pair_count':len(links),'tunnel_count':tunnel_count,'mesh_link_count':mesh_link_count,
        'active_link_count':sum(link['active_count'] for link in links),
        'route_count':int(mesh_status.get('route_count') or 0),'nodes':nodes,'links':links,'positions':layout['positions'],
        'tunnels':display_tunnels,'mesh_nodes':display_mesh_nodes,'mesh_links':display_mesh_links}

def load_mesh_layout():
    path=BASE/'mesh-layout.json'
    try:
        value=json.loads(path.read_text())
        if not isinstance(value,dict) or value.get('schema')!=1 or not isinstance(value.get('positions'),dict):return {'schema':1,'positions':{}}
        positions={}
        for ident,point in value['positions'].items():
            if not isinstance(ident,str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',ident) or not isinstance(point,dict):continue
            try:x=float(point.get('x'));y=float(point.get('y'))
            except (TypeError,ValueError):continue
            if not math.isfinite(x) or not math.isfinite(y) or not 0<=x<=1520 or not 0<=y<=5000:continue
            positions[ident]={'x':x,'y':y}
        return {'schema':1,'positions':positions,'updated_at':int(value.get('updated_at') or 0)}
    except (OSError,ValueError,TypeError,json.JSONDecodeError):return {'schema':1,'positions':{}}

def store_mesh_layout(data):
    positions=data.get('positions') if isinstance(data,dict) else None
    if not isinstance(positions,dict) or len(positions)>128:raise ValueError('invalid Mesh layout positions')
    clean={}
    for ident,point in positions.items():
        if not isinstance(ident,str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}',ident) or not isinstance(point,dict):raise ValueError('invalid Mesh layout entry')
        try:x=float(point.get('x'));y=float(point.get('y'))
        except (TypeError,ValueError):raise ValueError('invalid Mesh layout coordinates')
        if not math.isfinite(x) or not math.isfinite(y) or not 0<=x<=1520 or not 0<=y<=5000:raise ValueError('Mesh layout coordinates are out of range')
        clean[ident]={'x':round(x,2),'y':round(y,2)}
    payload={'schema':1,'positions':clean,'updated_at':int(time.time())}
    raw=json.dumps(payload,separators=(',',':'))
    if len(raw)>32000:raise ValueError('Mesh layout is too large')
    BASE.mkdir(mode=0o700,parents=True,exist_ok=True)
    path=BASE/'mesh-layout.json';tmp=path.with_name(path.name+'.tmp')
    tmp.write_text(raw,encoding='utf-8');os.chmod(tmp,0o600);os.replace(tmp,path)
    return payload

def available_self_route_lines():
    state=privileged({'op':'xray-config','id':'xray','action':'status'})
    if state.get('active') is not True:return []
    return [line['id'] for line in proxy_line_summaries() if line.get('private_ready') is True]


def probe_self_route(candidate,host_key):
    if not isinstance(host_key,str) or not mesh_self_route.PUBKEY.fullmatch(host_key):
        raise ValueError('کلید عمومی SSH اسلیو در مسیر فعلی در دسترس نیست')
    with tempfile.TemporaryDirectory(prefix='avatun-route-') as directory:
        pinned=pathlib.Path(directory)/'known_hosts'
        pinned.write_text('avatun-route-target '+host_key+'\n')
        args=ssh_argv(candidate,connect_timeout=10,multiplex=False)
        # Substituting only a host-key verified candidate protects this operation
        # when a new proxy sends the connection to a different SSH server.
        for option in ('StrictHostKeyChecking=no','UserKnownHostsFile=/dev/null'):
            index=args.index(option)
            del args[index-1:index+1]
        args[-1:-1]=['-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+str(pinned),
                    '-o','HostKeyAlias=avatun-route-target','-o','HostKeyAlgorithms=ssh-ed25519',
                    '-o','ControlMaster=no','-o','ControlPath=none','-o','UpdateHostKeys=no']
        result=subprocess.run(args+['true'],capture_output=True,timeout=22)
        if result.returncode:raise ValueError('آزمون SSH مسیر جدید ناموفق بود؛ مسیر قبلی حفظ شد')


def process_self_route_request(server,request,host_key):
    key=request.get('id') if isinstance(request,dict) else None
    if not isinstance(key,str) or not mesh_self_route.TOKEN.fullmatch(key):return None
    ident=server['id']
    now=int(time.time())
    with db() as c:
        prior=c.execute('SELECT result FROM mesh_self_route_results WHERE server_id=? AND request_id=?',(ident,key)).fetchone()
    if prior:return json.loads(prior['result'])
    def receipt(ok,message):
        return {'id':key,'ok':ok,'message':message}
    try:
        entries=server_rows();current=next(x for x in entries if x['id']==ident)
        live_lines=available_self_route_lines()
        offer=mesh_self_route.make_offer(current,entries,live_lines,now=now)
        jump,line=mesh_self_route.validate_request(current,request,offer,now)
        if request['route']!=offer['current']:
            probe_self_route({**current,'proxy_server_id':jump,'proxy_line_id':line},host_key)
        result=receipt(True,'مسیر جدید تأیید و ذخیره شد.')
    except (ValueError,subprocess.TimeoutExpired,StopIteration,OSError,RuntimeError) as error:
        result=receipt(False,str(error) if type(error) is ValueError else 'آزمون مسیر کامل نشد؛ مسیر قبلی حفظ شد.')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        prior=c.execute('SELECT result FROM mesh_self_route_results WHERE server_id=? AND request_id=?',(ident,key)).fetchone()
        if prior:return json.loads(prior['result'])
        if result['ok']:
            row=c.execute('SELECT * FROM servers WHERE id=?',(ident,)).fetchone()
            base_fields=('host','user','identity','proxy_server_id','proxy_line_id')
            target=c.execute('SELECT * FROM servers WHERE id=?',(jump,)).fetchone() if jump else None
            tested=next((item for item in entries if item['id']==jump),None)
            dependent=c.execute('SELECT 1 FROM servers WHERE proxy_server_id=? AND id!=?',(ident,ident)).fetchone()
            line_exists=not line or c.execute('SELECT 1 FROM proxy_lines WHERE id=?',(line,)).fetchone()
            target_changed=jump and (not target or not tested or any(target[k]!=tested.get(k) for k in base_fields))
            if not row or any(row[k]!=current.get(k) for k in base_fields) or target_changed or not line_exists or (dependent and (jump or line)):
                result=receipt(False,'تنظیمات پنل مرکزی هم‌زمان تغییر کرد؛ دوباره تلاش کن.')
            elif int(time.time()) >= request['expires']:
                result=receipt(False,'مهلت درخواست تمام شد؛ مسیر قبلی حفظ شد.')
            else:
                c.execute('UPDATE servers SET proxy_server_id=?,proxy_line_id=? WHERE id=?',(jump,line,ident))
        c.execute('INSERT INTO mesh_self_route_results VALUES(?,?,?) ON CONFLICT(server_id) DO UPDATE SET request_id=excluded.request_id,result=excluded.result',
                  (ident,key,json.dumps(result,ensure_ascii=False)))
    if result['ok']:
        previous=SSH_FALLBACK_ROUTER.preferred(ident)
        if previous:SSH_FALLBACK_ROUTER.failed(ident,previous)
    return result


def mesh_view_sync_loop():
    """Push changed, read-only topology snapshots to all registered servers."""
    sent={};receipts={}
    while True:
        try:
            snapshot=shared_mesh_view_snapshot()
            fingerprint=json.dumps({key:value for key,value in snapshot.items() if key!='generated_at'},sort_keys=True,separators=(',',':'))
            now=time.monotonic()
            servers=server_rows()
            try:outbounds=available_self_route_lines() if servers else []
            except (OSError,ValueError,RuntimeError):outbounds=[]
            def sync(server):
                ident=server['id']
                previous=sent.get(ident)
                try:
                    if not previous or previous[0]!=fingerprint or now-previous[1]>=300:
                        server_remote(server,{'op':'mesh-view-store','snapshot':{**snapshot,'recipient_id':ident}})
                        sent[ident]=(fingerprint,now,True)
                    if sent[ident][2]:
                        offer=mesh_self_route.make_offer(server,servers,outbounds)
                        route=server_remote(server,{'op':'mesh-route-exchange','offer':offer,'receipt':receipts.get(ident)})
                        if route.get('unsupported'):
                            sent[ident]=(fingerprint,now,False)
                        elif route.get('pending'):
                            result=process_self_route_request(server,route['pending'],route.get('host_key'))
                            if result:receipts[ident]=result
                        else:receipts.pop(ident,None)
                except Exception as error:return ident,str(error)[-250:]
                return ident,None
            with ThreadPoolExecutor(max_workers=min(8,max(1,len(servers)))) as pool:
                results=list(pool.map(sync,servers))
            for ident,error in results:
                if error:print(f'shared Mesh view sync to {ident}: {error}',file=sys.stderr,flush=True)
        except Exception as error:
            print(f'shared Mesh view sync: {error}',file=sys.stderr,flush=True)
        registered={server['id'] for server in server_rows()}
        for cache in (sent,receipts):
            for stale in set(cache)-registered:cache.pop(stale,None)
        time.sleep(15)


def mesh_wg_candidates():
    # The general refresh also sends unbound probes and queries legacy services.
    # Only use monitor data to nominate candidates. Fresh creation re-reads the
    # registry, addresses, routes and bound peer probes on both ends in preflight.
    with MONITOR_LOCK:
        return list(MONITOR_SERVERS), dict(MONITOR_TUNNELS)


def mesh_apply_inventory():
    global MONITOR_TUNNELS,MONITOR_SERVERS
    servers=server_rows()
    current=rows()
    with ThreadPoolExecutor(max_workers=min(8,max(1,len(current)))) as pool:
        local_health=list(pool.map(tunnel_health,current))
    for item,health in zip(current,local_health):item['health']=health
    with ThreadPoolExecutor(max_workers=min(8,max(1,len(servers)))) as pool:
        remote=list(pool.map(server_probe,servers))
    probe_tunnel_links(current,remote,{server['id']:server for server in servers})
    local={item['id']:item.get('health',{}) for item in current}
    services=[subprocess.run(['/usr/bin/systemctl','is-active',unit],capture_output=True,text=True).stdout.strip()
              for unit in ('tunnelmgr.service','tunnelmgr-privd.service')]
    local_status={'id':'local','name':'سرور مرکزی','host':'سرور پنل','reachable':True,
                  'services':services,'tunnels':[],'app_version':APP_VERSION}
    refreshed=[local_status,*remote]
    with MONITOR_LOCK:
        previous_ids={(row.get('id'),item.get('id')) for row in MONITOR_SERVERS
                      for item in row.get('tunnels',[]) if isinstance(item,dict)}
        current_ids={(row.get('id'),item.get('id')) for row in refreshed
                     for item in row.get('tunnels',[]) if isinstance(item,dict)}
        MONITOR_TUNNELS,MONITOR_SERVERS=local,refreshed
        inventory=(list(MONITOR_SERVERS),dict(MONITOR_TUNNELS))
    if previous_ids!=current_ids:
        print(f'Mesh apply refreshed tunnel inventory: {len(current_ids)} endpoint records across {len(refreshed)} nodes',
              file=sys.stderr,flush=True)
    return inventory

def _reject_legacy_mesh_on_wireguard_lab():
    from mesh_wg_profile import require_lab_opt_in
    try:
        require_lab_opt_in()
    except ValueError:
        return
    raise ValueError('Legacy Mesh Apply and Delete are disabled on a WireGuard lab controller')


_BUILD_APPROVAL=contextvars.ContextVar('mesh_build_approval',default=None)


def mesh_apply_process(inventory,automatic,progress,*,approval=None):
    token=_BUILD_APPROVAL.set(approval)
    try:
        if approval:
            nodes=mesh_panel.live(sys.modules[__name__])
            if approval[0]!=enrollment.generation(nodes):
                raise ValueError(enrollment.STALE)
            if approval[1]['mode']=='existing' and mesh_panel.ready(sys.modules[__name__],nodes)!=approval[1]:
                raise ValueError(enrollment.STALE)
        return _mesh_apply_checked(inventory,automatic,progress)
    finally:
        _BUILD_APPROVAL.reset(token)


def _mesh_apply_checked(inventory,automatic,progress):
    """The normal panel job never falls back to the legacy routing engine."""
    _require_mesh_controller()
    if automatic:
        return mesh_wireguard_static_apply_process(inventory,automatic,progress)

    # Repeated Apply on an installed generation must not generate new keys,
    # allocate new addresses, or stage a second set of interfaces.
    local=_routed_mesh_profile_snapshot('local',{},phase='apply.check_generation')
    approval=_BUILD_APPROVAL.get()
    if (approval and approval[1]['mode']=='existing') or any(ident.startswith('rmesh-wg-') for ident in local):
        if _BUILD_APPROVAL.get() and _BUILD_APPROVAL.get()[1]['mode']!='existing':
            raise ValueError(enrollment.STALE)
        result=mesh_wireguard_reconcile_process(inventory,progress)
        if result.get('skipped'):
            raise ValueError('The installed WireGuard Mesh is incomplete; no new generation was staged')
        status=_routed_mesh_static_status(progress=progress)
        return {**result,'backend':'wireguard-static','forwarding_verified':status['forwarding_verified'],
                'links':status['link_count'],'status':status,'cleanup_warnings':status['stale_profiles']}

    from mesh_wg_cold_boot import _BOOT_GATE
    enroll=os.path.lexists(_BOOT_GATE)
    result=(mesh_wireguard_static_apply_process(inventory,automatic,progress,enroll_fresh_boot=True)
            if enroll else mesh_wireguard_static_apply_process(inventory,automatic,progress))
    return {**result,'backend':'wireguard-static','forwarding_verified':True,
            'links':result['link_endpoints']//2,'cleanup_warnings':result.get('legacy_retained',[])}

def cache_apply_result(result):
    if isinstance(result.get('status'),dict):
        cache_shared_mesh_status(result['status'])

MESH_CONSENT = enrollment.Coordinator()


def mesh_consent_request(action, body, session, authorized):
    if action == 'cancel':
        return MESH_CONSENT.cancel(session,body)

    def current():
        return enrollment.roster(server_rows(), BASE)

    primary = ROUTED_MESH_APPLY_OPERATION
    other_jobs = (ROUTED_MESH_WG_LAB_OPERATION, ROUTED_MESH_WG_MIGRATION_OPERATION,
                  ROUTED_MESH_WG_PAUSE_LEGACY_OPERATION)
    priority = body.get('scope') == 'active' and (
        (action == 'preview' and set(body) == {'scope'})
        or (action == 'remove' and set(body) == {'ticket','confirm','scope'}))
    with MESH_CONSENT.exclusive():
        if priority:
            if not authorized():
                raise ValueError(enrollment.STALE)
            if action == 'remove':
                MESH_CONSENT.check_removal_ticket(session,body)
        live_job = primary.status()
        pending = live_job['state'] in ('queued','running')
        if (any(job.status()['state'] in ('queued','running') for job in other_jobs)
                or (pending and not (priority and live_job.get('automatic')))):
            raise ValueError(enrollment.BUSY)
        if priority:
            # Admission blocks new reconcile jobs while the current one finishes
            # its safe route transaction. Never cancel it or preempt the lock.
            deadline = time.monotonic() + ROUTED_MESH_LOCK_WAIT_SECONDS
            if ((pending and not primary.wait_idle(ROUTED_MESH_LOCK_WAIT_SECONDS))
                    or not ROUTED_MESH_APPLY_LOCK.acquire(timeout=max(0,deadline-time.monotonic()))):
                raise ValueError(enrollment.BUSY)
        elif not ROUTED_MESH_APPLY_LOCK.acquire(blocking=False):
            raise ValueError(enrollment.BUSY)
        try:
            if priority and not authorized():
                raise ValueError(enrollment.STALE)
            if action == 'review' and not body:
                return MESH_CONSENT.review(session,current,privileged)
            if action == 'enable':
                return MESH_CONSENT.confirm(session,body,current,privileged,authorized)
            reply=mesh_panel.dispatch(sys.modules[__name__],action,body,session,authorized)
            if action in ('remove','restore'):
                if body.get('scope')=='active':
                    # The exact all-node removal receipt is enough to retire the
                    # active graph immediately. The next live read classifies any
                    # surviving legacy Mesh or re-verifies restored/uncertain state.
                    removed=reply.get('result')=='removed'
                    status={**empty_routed_mesh_status({}),'state':'unknown','stale':True,
                            'installed':not removed,'wireguard_removed':removed}
                    reply={**reply,'status':cache_shared_mesh_status(status)}
                # If an older status worker is queued, its read uses the same
                # lock and will run after this mutation and cache publication.
                try:request_mesh_status_refresh(force=True)
                except Exception as error:
                    print(f'Mesh maintenance status refresh: {type(error).__name__}',file=sys.stderr,flush=True)
            return reply
        finally:
            ROUTED_MESH_APPLY_LOCK.release()


ROUTED_MESH_APPLY_OPERATION=MeshApplyJob(
    ROUTED_MESH_APPLY_LOCK,mesh_wg_candidates,mesh_apply_process,cache_apply_result)
ROUTED_MESH_WG_LAB_OPERATION=MeshApplyJob(
    ROUTED_MESH_APPLY_LOCK,mesh_wg_candidates,mesh_wireguard_static_apply_process,lambda result:None)
ROUTED_MESH_WG_MIGRATION_OPERATION=MeshApplyJob(
    ROUTED_MESH_APPLY_LOCK,mesh_wg_candidates,mesh_wireguard_hot_stage_process,lambda result:None)
ROUTED_MESH_WG_PAUSE_LEGACY_OPERATION=MeshApplyJob(
    ROUTED_MESH_APPLY_LOCK,mesh_wg_candidates,mesh_wireguard_pause_legacy_process,lambda result:None)


def routed_mesh_delete(progress=None):
    _reject_legacy_mesh_on_wireguard_lab()
    """Remove every managed Mesh profile from the panel and registered nodes."""
    def report(phase):
        if progress is not None:progress(phase)

    report('mesh.delete.phase.waiting_for_lock')
    if not ROUTED_MESH_APPLY_LOCK.acquire(timeout=240):
        raise RuntimeError('Mesh remained busy for four minutes; refresh the Mesh state and retry.')
    try:
        servers={item['id']:item for item in server_rows()}
        nodes=('local',*sorted(servers))
        def list_profiles(server_id):
            report(f'mesh.delete.phase.list_profiles:{server_id}')
            result=_routed_mesh_profile_call(server_id,servers,{
                'op':'profile','group':'network','id':'inventory','action':'list'})
            return result.get('items',[])
        # Old route profiles can outlive their link profiles. Update older
        # remote managers before deleting so they can clean dangling `requires`.
        inventories={node:list_profiles(node) for node in nodes}
        stale_dependency_nodes=[]
        for node,profile_ids in inventories.items():
            if 'rmesh-routes' not in profile_ids:continue
            report(f'mesh.delete.phase.inspect_routes:{node}')
            route=_routed_mesh_profile_call(node,servers,{
                'op':'profile','group':'network','id':'rmesh-routes','action':'read'}).get('config') or {}
            missing=set(route.get('requires',[]))-set(profile_ids)
            if missing and node!='local':stale_dependency_nodes.append(node)
        upgraded_servers=[]
        for node in stale_dependency_nodes:
            report(f'mesh.delete.phase.sync_server:{node}')
            version=server_remote(servers[node],{'op':'list'}).get('app_version')
            if not supports_orphan_route_cleanup(version):
                install_remote(servers[node]);upgraded_servers.append(node)
        def delete_profile(server_id,profile_id):
            _routed_mesh_profile_action(server_id,servers,profile_id,'delete')
        result=delete_mesh_profiles(nodes,list_profiles,delete_profile,progress=progress)
        result['node_count']=len(nodes)
        result['upgraded_servers']=upgraded_servers
        return result
    finally:
        ROUTED_MESH_APPLY_LOCK.release()

def routed_mesh_delete_async_worker(report_progress):
    """Remove Mesh profiles in a worker so slow remote cleanup cannot time out HTTP."""
    report_progress('mesh.delete.phase.check_inventory')
    result=routed_mesh_delete(progress=report_progress)
    report_progress('mesh.delete.phase.completed')
    return result

def _routed_mesh_ipsec_apply_locked(auto_reconcile=False, progress=None):
    def report(phase):
        if progress is not None:
            progress(phase)

    servers={item['id']:item for item in server_rows()}
    report('mesh.apply.phase.check_topology')
    with _mesh_phase_scope('apply.preflight'):
        plan=routed_mesh_live_plan(progress=report)
    if not plan.get('ready'):
        raise ValueError('IPsec/BGP Mesh needs a connected graph over the existing tunnel IPs before applying.')
    node_ids={node['id'] for node in plan['nodes']}
    all_servers={'local',*servers}
    if node_ids!=all_servers:raise ValueError('The Mesh plan changed while inventory was loading; retry.')
    # Upgrading a remote manager is a separate, potentially disruptive
    # operation and must never precede a fail-closed Mesh snapshot.
    upgraded=[]
    if not auto_reconcile:
        for sid,server in servers.items():
            version=server_remote(server,{'op':'list'}).get('app_version')
            if mesh_manager_needs_update(version,APP_VERSION):
                raise ValueError(f'{sid}: update the remote manager separately before applying Mesh.')

    current={sid:{} for sid in all_servers}
    active={sid:{} for sid in all_servers}
    preflight_phase='apply.preflight.read_profiles'
    for sid in sorted(all_servers):
        report(f'mesh.apply.phase.read_profiles:{sid}')
        profile_snapshot=_routed_mesh_profile_snapshot(
            sid,servers,include_status=True,phase=preflight_phase)
        for pid,entry in profile_snapshot.items():
            config=entry['config']
            parsed=parse_mesh_profile_status(
                config,entry['status'],node_id=sid,
                profile_id=pid,phase=preflight_phase)
            current[sid][pid]=config
            active[sid][pid]=parsed['active']
    desired=desired_mesh_profiles(plan,current)
    # Automatic reconciliation is only allowed after an administrator has
    # explicitly installed this backend at least once.
    if auto_reconcile and not any('rmesh-bgp' in rows for rows in current.values()):
        return {'ok':True,'skipped':True,'reason':'Mesh has not been initialized'}

    report('mesh.apply.phase.validate_profiles')
    _routed_mesh_validate_profiles(servers,desired,progress=report)

    changes=[];tracked_changes=set()
    def ensure_profile(sid,pid,config,start):
        old=current[sid].get(pid)
        was_active=active[sid].get(pid,False)
        change_key=(sid,pid)
        if old!=config:
            if change_key not in tracked_changes:
                changes.append({'server':sid,'id':pid,'old':old,'active':was_active})
                tracked_changes.add(change_key)
            seamless_bgp=bool(was_active and old and old.get('kind')=='mesh-bgp' and config.get('kind')=='mesh-bgp')
            if was_active and not seamless_bgp:_routed_mesh_profile_action(sid,servers,pid,'stop')
            if old:_routed_mesh_profile_action(sid,servers,pid,'update',config,old)
            else:_routed_mesh_profile_action(sid,servers,pid,'create',config)
            current[sid][pid]=config;active[sid][pid]=seamless_bgp
        if start and not active[sid].get(pid,False):
            if change_key not in tracked_changes:
                changes.append({'server':sid,'id':pid,'old':current[sid].get(pid),'active':False});tracked_changes.add(change_key)
            _routed_mesh_profile_action(sid,servers,pid,'start');active[sid][pid]=True
        elif not start and active[sid].get(pid,False):
            if change_key not in tracked_changes:
                changes.append({'server':sid,'id':pid,'old':current[sid].get(pid),'active':True});tracked_changes.add(change_key)
            _routed_mesh_profile_action(sid,servers,pid,'stop');active[sid][pid]=False

    def read_bird(sid):
        status=_routed_mesh_profile_call(sid,servers,{'op':'profile','group':'network','id':'rmesh-bgp','action':'status'})
        marker='MESH_BGP_STATUS='
        output=status.get('output','')
        if marker not in output:return None
        try:return json.loads(output.rsplit(marker,1)[1].strip())
        except ValueError:return None

    try:
        # Bring up XFRM links first while the existing Mesh still forwards.
        report('mesh.apply.phase.prepare_ipsec')
        for sid in sorted(all_servers):
            report(f'mesh.apply.phase.prepare_ipsec_server:{sid}')
            for pid,config in desired[sid].items():
                if config['kind']=='ipsec-xfrm' and current[sid].get(pid)!=config:
                    ensure_profile(sid,pid,config,False)
        # Persisted profile JSON is not enough: load every peer's swanctl
        # connection before starting any endpoint, or the first IKE_INIT can
        # arrive while its remote charon still has no matching IKE config.
        report('mesh.apply.phase.load_ipsec_peers')
        for sid in sorted(all_servers):
            report(f'mesh.apply.phase.load_ipsec_peers_server:{sid}')
            for pid,config in desired[sid].items():
                if config['kind']=='ipsec-xfrm' and config['active']:
                    _routed_mesh_profile_action(sid,servers,pid,'prepare')
        # Both peers now have their CHILD_SA definitions loaded before either
        # side initiates, avoiding early IKE negotiation against an unprepared
        # responder.
        report('mesh.apply.phase.activate_ipsec')
        failed_links=set()
        link_by_profile={_link_profile_id(link['id']):link for link in plan['links']}
        for sid in sorted(all_servers):
            for pid,config in desired[sid].items():
                if config['kind']=='ipsec-xfrm':
                    link=link_by_profile.get(pid)
                    if link and link['id'] in failed_links:
                        continue
                    report(f'mesh.apply.phase.activate_ipsec_link:{sid}:{pid}')
                    if not config['active']:
                        ensure_profile(sid,pid,config,False)
                        continue
                    try:
                        ensure_profile(sid,pid,config,True)
                    except Exception as error:
                        if link is None:
                            raise
                        failed_links.add(link['id'])
                        print(f"Mesh link {link['id']} could not activate IPsec; checking alternate paths: {error}",
                              file=sys.stderr,flush=True)
                        for endpoint in (link['a'],link['b']):
                            state=_routed_mesh_profile_call(endpoint,servers,{
                                'op':'profile','group':'network','id':pid,'action':'status'})
                            active[endpoint][pid]='ActiveState=active' in state.get('output','')
                            inactive=dict(desired[endpoint][pid]);inactive['active']=False
                            ensure_profile(endpoint,pid,inactive,False)
                            desired[endpoint][pid]=inactive
        if failed_links:
            plan=dict(plan)
            plan['links']=[dict(link,up=False) if link['id'] in failed_links else link
                           for link in plan['links']]
            from mesh_routing import replan_mesh_routes
            plan=replan_mesh_routes(plan)
            if not plan['ready']:
                raise RuntimeError('An IPsec link failed and the remaining healthy tunnel paths do not connect every Mesh node.')
            desired=desired_mesh_profiles(plan,current)
            _routed_mesh_validate_profiles(servers,desired,progress=report)
        # Install BIRD before replacing the old route profile. The old route
        # profile retains the Mesh loopback address while BGP converges.
        report('mesh.apply.phase.start_bgp')
        for sid in sorted(all_servers):
            report(f'mesh.apply.phase.start_bgp_server:{sid}')
            ensure_profile(sid,'rmesh-bgp',desired[sid]['rmesh-bgp'],True)
        deadline=time.monotonic()+25
        expected_peers={sid:len(desired[sid]['rmesh-bgp']['peers']) for sid in all_servers}
        report('mesh.apply.phase.wait_bgp')
        while time.monotonic()<deadline:
            observed={}
            healthy=True
            for sid in all_servers:
                node_status=read_bird(sid) or {}
                observed[sid]=node_status
                if (not node_status.get('active') or
                        len(node_status.get('peers',[]))!=expected_peers[sid]):
                    healthy=False;break
            if healthy:
                active_links=healthy_mesh_links(all_servers,plan['links'],desired,observed)
                healthy=mesh_graph_connected(all_servers,plan['links'],active_links)
            if healthy:break
            time.sleep(0.5)
        else:
            raise RuntimeError('BGP/BFD did not establish a connected path across all Mesh nodes; old Mesh routes were kept.')

        report('mesh.apply.phase.apply_routes')
        for sid in sorted(all_servers):
            report(f'mesh.apply.phase.apply_routes_server:{sid}')
            ensure_profile(sid,'rmesh-routes',desired[sid]['rmesh-routes'],True)
        # Wait until BIRD has installed the other nodes' Mesh host routes.
        deadline=time.monotonic()+15
        report('mesh.apply.phase.verify_routes')
        mesh_hosts={node['id']:f"{node['mesh_ip']}/32" for node in plan['nodes']}
        while time.monotonic()<deadline:
            if all(has_mesh_host_routes(read_bird(sid) or {},
                    {prefix for peer,prefix in mesh_hosts.items() if peer!=sid})
                    for sid in all_servers):break
            time.sleep(0.5)
        else:
            raise RuntimeError('BGP sessions are up but Mesh routes did not appear in the kernel; deployment is rolled back.')

        # Still reversible here: validate the new forwarding graph before
        # ever deleting old profiles. Stale inventory is not a traffic failure.
        report('mesh.apply.phase.final_check')
        with _mesh_phase_scope('apply.final_check'):
            status=_routed_mesh_ipsec_status(progress=report)
        if not status.get('routing_verified'):
            failures=verification_failures(dict(status,stale_profiles=[]))
            raise RuntimeError('Mesh final verification failed: '+
                               '; '.join(failures or ['new forwarding graph is not verified']))
        # Keep obsolete profiles for explicit, separate retirement. Snapshot,
        # audit or cleanup failures cannot trigger destructive post-commit rollback.
        return {'ok':True,'ready':True,'backend':'ipsec-bgp-bfd','nodes':len(all_servers),
                'links':len(plan['links']),'upgraded_servers':upgraded,'status':status,
                'cleanup_pending':bool(status.get('stale_profiles')),
                'cleanup_warnings':[]}
    except Exception:
        # Roll back profile changes in reverse order. Because route profiles
        # are changed last, the old WireGuard forwarding is restored first.
        for change in reversed(changes):
            sid,pid,old=change['server'],change['id'],change['old']
            report(f'mesh.apply.phase.rollback:{sid}:{pid}')
            try:
                state=_routed_mesh_profile_call(sid,servers,{'op':'profile','group':'network','id':pid,'action':'status'})
                # BIRD supports an in-place configure. Keep an existing routing
                # daemon forwarding while restoring its previous peer set.
                if ('ActiveState=active' in state.get('output','')
                        and (pid!='rmesh-bgp' or old is None)):
                    _routed_mesh_profile_action(sid,servers,pid,'stop')
            except Exception:pass
            try:
                if old is None:_routed_mesh_profile_action(sid,servers,pid,'delete')
                else:
                    current_config=current[sid].get(pid)
                    if current_config!=old:_routed_mesh_profile_action(sid,servers,pid,'update',old,current_config)
                    if change['active']:_routed_mesh_profile_action(sid,servers,pid,'start')
            except Exception as rollback_error:
                print(f'Mesh rollback warning {sid}/{pid}: {rollback_error}',file=sys.stderr,flush=True)
        raise

def queue_mesh_reconcile(reason,urgent=False):
    coordinator=MESH_EVENT_COORDINATOR
    if coordinator is not None:
        try:coordinator.notify(reason,urgent=urgent)
        except Exception as error:print(f'Mesh event queue: {error}',file=sys.stderr,flush=True)

def reconcile_mesh_after_topology_change(reasons):
    """Update an existing Mesh after a base tunnel is added or removed."""
    # Slave managers have only their local tunnel inventory and cannot
    # reconcile the central multi-server Mesh.
    if not server_rows():
        return
    from mesh_wg_profile import _GATE,require_lab_opt_in
    if not os.path.lexists(_GATE):
        # Never renew a legacy Mesh behind the operator's back.
        return
    require_lab_opt_in()
    operation=MESH_CONSENT.start(ROUTED_MESH_APPLY_OPERATION,
        'reconcile: '+', '.join(reasons)[:320],automatic=True)
    if operation['state']=='cancelled':return
    if operation['state']!='completed':raise RuntimeError(operation['error'])
    result=operation['result']
    print('routed Mesh topology reconciled after '+', '.join(reasons)+': '
          f"{result.get('healthy_links',result.get('links',0))} links across {result.get('nodes',0)} nodes",
          file=sys.stderr,flush=True)

def _routed_mesh_apply_locked(auto_reconcile=False):
    servers={item['id']:item for item in server_rows()}
    initial_plan=routed_mesh_live_plan()
    if not initial_plan.get('ready'):
        raise ValueError('Mesh plan is not connected across all registered servers; resolve disconnected nodes before applying.')
    # Remote managers need the route-profile validation/runtime shipped with
    # this controller. Upgrade nodes one at a time so existing links can come
    # back before the next node is touched.
    upgraded=[]
    if not auto_reconcile:
        for server_id,server in servers.items():
            install_remote(server)
            upgraded.append(server_id)
    plan=routed_mesh_live_plan()
    if not plan.get('ready'):
        raise ValueError('Mesh plan is not connected across all registered servers; resolve disconnected nodes before applying.')
    node_ids=[node['id'] for node in plan['nodes']]
    all_servers={'local',*servers}
    if set(node_ids)!=all_servers:raise ValueError('The routed mesh plan changed while servers were being prepared; refresh and retry.')
    link_profiles={}
    configs={sid:{} for sid in all_servers}
    profile_state={}
    for sid in all_servers:
        listed=_routed_mesh_profile_call(sid,servers,{'op':'profile','group':'network','id':'inventory','action':'list'})
        ids=set(listed.get('items',[]))
        profile_state[sid]={}
        for profile_id in ids:
            if profile_id.startswith('rmesh-'):
                current=_routed_mesh_profile_call(sid,servers,{'op':'profile','group':'network','id':profile_id,'action':'read'}).get('config')
                if current:profile_state[sid][profile_id]=current
    for link in plan['links']:
        profile_id='rmesh-'+link['id']
        link_profiles[link['id']]=profile_id
        a,b=link['a'],link['b']
        old_a=profile_state[a].get(profile_id,{})
        old_b=profile_state[b].get(profile_id,{})
        reusable=(old_a.get('kind')=='wireguard' and old_b.get('kind')=='wireguard'
                  and old_a.get('private_key') and old_a.get('peer_public_key')
                  and old_b.get('private_key') and old_b.get('peer_public_key'))
        if reusable:
            # Each peer stores its own private key and the remote public key.
            # The reciprocal public key is therefore available at the other
            # endpoint, so reapplying an unchanged plan does not rotate keys.
            keys={a:{'private_key':old_a['private_key'],'public_key':old_b['peer_public_key']},
                  b:{'private_key':old_b['private_key'],'public_key':old_a['peer_public_key']}}
        else:
            keys={sid:_routed_mesh_keypair(sid,servers) for sid in (a,b)}
        for sid,peer_sid in ((a,b),(b,a)):
            underlay=link['underlay'][sid];peer_underlay=link['underlay'][peer_sid]
            config={'kind':'wireguard','interface':link['interfaces'][sid],
                'outer_peer':underlay['endpoint'],'inner_local':link['locals'][sid]+'/31',
                'inner_peer':link['locals'][peer_sid]+'/31','private_key':keys[sid]['private_key'],
                'peer_public_key':keys[peer_sid]['public_key'],'listen_port':underlay['listen_port'],
                'endpoint_port':peer_underlay['listen_port'],'keepalive':25,'mtu':1300,
                'allowed_ips':[plan['address_pools']['mesh_pool']]}
            configs[sid][profile_id]=config
    routes_by_node={node['id']:node for node in plan['nodes']}
    route_profiles={}
    for sid,node in routes_by_node.items():
        route_profile='rmesh-routes';route_profiles[sid]=route_profile
        requirements=sorted({link_profiles[link['id']] for link in plan['links'] if sid in (link['a'],link['b'])})
        route_rows=[]
        for route in node['routes']:
            route_rows.append({'prefix':route['prefix'],'nexthops':[{'via':hop['via'],'interface':hop['interface']} for hop in route['nexthops']]})
        configs[sid][route_profile]={'kind':'routes','mesh_ip':node['mesh_ip'],
            'mesh_pool':plan['address_pools']['mesh_pool'],'fallback_metric':256,
            'routes':route_rows,'requires':requirements}

    changes=[]
    def apply_config(sid,profile_id,config,start):
        old=profile_state[sid].get(profile_id)
        status=_routed_mesh_profile_call(sid,servers,{'op':'profile','group':'network','id':profile_id,'action':'status'}) if old else {}
        was_active='ActiveState=active' in status.get('output','')
        changed=old!=config
        if not old or changed:
            changes.append({'server':sid,'id':profile_id,'old':old,'was_active':was_active})
            if was_active:_routed_mesh_profile_action(sid,servers,profile_id,'stop')
            if old:_routed_mesh_profile_action(sid,servers,profile_id,'update',config,old)
            else:_routed_mesh_profile_action(sid,servers,profile_id,'create',config)
            profile_state[sid][profile_id]=config
        if start and (changed or not was_active):
            _routed_mesh_profile_action(sid,servers,profile_id,'start')

    try:
        for sid in sorted(all_servers):
            for profile_id,config in configs[sid].items():
                if profile_id!='rmesh-routes':apply_config(sid,profile_id,config,False)
        for sid in sorted(all_servers):
            for profile_id,config in configs[sid].items():
                if profile_id!='rmesh-routes':apply_config(sid,profile_id,config,True)
        for sid in sorted(all_servers):apply_config(sid,route_profiles[sid],configs[sid]['rmesh-routes'],True)
        # Route profiles now point only at the desired topology. Remove any
        # leftover WireGuard interfaces for tunnels that disappeared later.
        cleanup_warnings=[]
        for sid in sorted(all_servers):
            desired=set(configs[sid])
            for profile_id in sorted(set(profile_state[sid])-desired):
                try:
                    _routed_mesh_profile_action(sid,servers,profile_id,'delete')
                    profile_state[sid].pop(profile_id,None)
                except Exception as error:
                    cleanup_warnings.append({'server':sid,'profile':profile_id,'error':str(error)[-300:]})
        return {'ok':True,'ready':True,'nodes':len(node_ids),'links':len(plan['links']),
                'routes':sum(len(node['routes']) for node in plan['nodes']),
                'upgraded_servers':upgraded,'warnings':plan.get('warnings',[]),
                'cleanup_warnings':cleanup_warnings}
    except Exception:
        for change in reversed(changes):
            sid=change['server'];profile_id=change['id'];old=change['old']
            try:
                status=_routed_mesh_profile_call(sid,servers,{'op':'profile','group':'network','id':profile_id,'action':'status'})
                if 'ActiveState=active' in status.get('output',''):_routed_mesh_profile_action(sid,servers,profile_id,'stop')
            except Exception:pass
            try:
                if old is None:_routed_mesh_profile_action(sid,servers,profile_id,'delete')
                else:
                    current=profile_state[sid].get(profile_id)
                    if current!=old:_routed_mesh_profile_action(sid,servers,profile_id,'update',old,current)
                    if change['was_active']:_routed_mesh_profile_action(sid,servers,profile_id,'start')
            except Exception:pass
        raise

def mesh_reconcile_loop():
    """Audit drift periodically. Inventory events schedule immediate repairs."""
    while True:
        time.sleep(300)
        try:
            if not server_rows():continue
            with MONITOR_LOCK:
                if not MONITOR_SERVERS:continue
            if ROUTED_MESH_APPLY_OPERATION.status()['state'] in ('running','queued'):continue
            # A status read includes the current plan and installed profiles.
            status=routed_mesh_status()
            if not status.get('installed') or status.get('state') not in ('verified','degraded','unknown'):
                continue
            # Even a healthy overlay may be missing a new carrier. An unknown
            # runtime after a partial cleanup also gets a fresh read-only check.
            queue_mesh_reconcile('stable-topology-drift')
        except Exception as error:
            print(f'routed Mesh reconciliation: {error}',file=sys.stderr,flush=True)

def mesh_status_warmup():
    """Start a coalesced initial status read once the server monitor is ready."""
    servers=server_rows()
    if not servers:return
    expected={'local',*(server['id'] for server in servers)}
    for _ in range(12):
        with MONITOR_LOCK:loaded={row.get('id') for row in MONITOR_SERVERS}
        if expected.issubset(loaded):break
        time.sleep(5)
    else:
        print('routed Mesh status warmup: server inventory did not finish loading',file=sys.stderr,flush=True)
        return
    try:
        operation=request_mesh_status_refresh(force=True)
        print(f"routed Mesh status warmup started: {operation.get('id','already running')}",
              file=sys.stderr,flush=True)
        # Preserve startup drift repair while the slow read itself remains coalesced.
        deadline=time.monotonic()+360
        while time.monotonic()<deadline:
            operation=ROUTED_MESH_STATUS_OPERATION.status()
            if operation.get('state')=='completed':
                status=operation.get('result') or {}
                if status.get('installed') and status.get('ready') and (
                        not status.get('applied') or status.get('retryable_links')):
                    queue_mesh_reconcile('startup-mesh-drift')
                break
            if operation.get('state')=='failed':break
            time.sleep(1)
    except Exception as error:
        print(f'routed Mesh status warmup: {error}',file=sys.stderr,flush=True)

def mesh_status_refresh_loop():
    """Refresh Mesh state centrally on a bounded cadence, independent of clients."""
    while True:
        time.sleep(SHARED_MESH_STATUS_MAX_AGE_SECONDS)
        try:
            if not server_rows():continue
            with MONITOR_LOCK:
                if not MONITOR_SERVERS:continue
            request_mesh_status_refresh()
        except Exception as error:
            print(f'routed Mesh status refresh: {error}',file=sys.stderr,flush=True)

SLAVE_SYNC_PACKAGES=("ca-certificates","curl","python3","iproute2","iputils-ping","haproxy","wireguard-tools","openvpn","iperf3","strongswan-swanctl","charon-systemd","libstrongswan-extra-plugins","libcharon-extra-plugins","bird2","openssl","certbot","kmod","qrencode","openssh-client","python3-cryptography")

def slave_package_lock():
    lock={}
    for package in SLAVE_SYNC_PACKAGES:
        result=subprocess.run(['/usr/bin/dpkg-query','-W','-f=${db:Status-Abbrev}\\t${Version}',package],capture_output=True,text=True,timeout=10)
        fields=result.stdout.strip().split('\t',1)
        if result.returncode==0 and len(fields)==2 and fields[0].startswith('ii') and fields[1]:lock[package]=fields[1]
    if not lock:raise RuntimeError('Could not read installed Debian package versions on the central server')
    release=platform.freedesktop_os_release()
    return {'central_os':{key:release.get(key,'') for key in ('ID','VERSION_ID','VERSION_CODENAME','UBUNTU_CODENAME')},'packages':lock}

def remote_bundle_files(folder):
    # Installed Python imports may leave root-only caches. They aren't release inputs
    # and aren't portable across Python versions or installations.
    for directory, subdirs, names in os.walk(folder):
        subdirs[:] = [name for name in subdirs if name != '__pycache__']
        for name in names:
            if name.endswith(('.pyc','.pyo')):continue
            path=pathlib.Path(directory)/name
            if path.is_file():yield path

def remote_ipsec_preflight(server):
    script=pathlib.Path(__file__).resolve().parents[1]/"scripts/check-strongswan-preflight.sh"
    p=subprocess.run(ssh_argv(server)+["sh -s"],input=script.read_bytes(),capture_output=True,timeout=20)
    if p.returncode==78:
        details=p.stderr.decode(errors="replace").strip()
        if details.startswith("AVATUN_IPSEC_CONFLICT:"):
            return {"ok":False,"code":"ipsec-conflict","output":details[:1200]}
    if p.returncode or b"AVATUN_IPSEC_PREFLIGHT_OK" not in p.stdout.splitlines():
        details=(p.stderr or p.stdout).decode(errors="replace").strip()
        raise RuntimeError("IPsec preflight could not complete: "+details[-700:])
    mode="isolated-mmd" if b"AVATUN_IPSEC_MODE=isolated-mmd" in p.stdout.splitlines() else "system"
    result={"ok":True,"mode":mode}
    if mode=="isolated-mmd":
        result["ike_runtime_ready"]=b"AVATUN_IPSEC_RUNTIME=ready" in p.stdout.splitlines()
    return result

def install_remote(server):
    check=remote_ipsec_preflight(server)
    if not check["ok"]:raise RuntimeError(check["output"])
    root=pathlib.Path(__file__).resolve().parents[1]
    backhaul_bundle=root/"vendor/backhaul-release"
    if not backhaul_bundle.is_dir():
        backhaul_bundle=root/"vendor/backhaul"
    remote_scripts=("install-preview.sh","install-xray-core.py","mesh-deploy.py","mesh-worker.py","github-update.py","sync-dependencies.py","check-strongswan-preflight.sh","update-release.sh","github-update-bootstrap.sh","tunnelmgr")
    missing=[name for name in remote_scripts if not (root/"scripts"/name).is_file()]
    if missing:raise RuntimeError("Central panel is missing remote installer files: "+", ".join(missing)+". Update the central panel, then retry.")
    allowed_signers=root/"packaging/avaTUN-release-allowed-signers"
    if not allowed_signers.is_file():raise RuntimeError("Central panel is missing the pinned release signing key; update it before installing a managed server.")
    isolated=check.get("mode")=="isolated-mmd"
    package_config={}
    if not isolated:
        stats=privileged({'op':'haproxy-stats','id':'forwards','action':'read'})
        if not stats.get('ok'):raise RuntimeError(stats.get('error','Could not read HAProxy statistics configuration'))
        package_config={'runtime/haproxy-stats.json':stats['config'],
                        'runtime/slave-package-lock.json':slave_package_lock()}
    with tempfile.NamedTemporaryFile(suffix=".tgz") as bundle:
        with tarfile.open(bundle.name,"w:gz") as tf:
            import io
            for name,data in package_config.items():
                content=json.dumps(data,sort_keys=True).encode()
                member=tarfile.TarInfo(name);member.size=len(content);member.mode=0o600
                tf.addfile(member,io.BytesIO(content))
            for folder in ("tunnelmgr","web","packaging/systemd","packaging/tmpfiles.d","vendor/pango"):
                for p in remote_bundle_files(root/folder):
                    tf.add(p,arcname=str(p.relative_to(root)))
            for p in remote_bundle_files(backhaul_bundle):
                tf.add(p,arcname=str(pathlib.Path("vendor/backhaul")/p.relative_to(backhaul_bundle)))
            tf.add(allowed_signers,arcname=str(allowed_signers.relative_to(root)))
            for name in remote_scripts:
                p=root/"scripts"/name
                tf.add(p,arcname=f"scripts/{name}")
            xray=pathlib.Path('/opt/tunnelmgr/bin/xray')
            arch={'x86_64':'linux-amd64','aarch64':'linux-arm64'}.get(platform.machine().lower())
            if not isolated and arch and xray.is_file():tf.add(xray,arcname=f'runtime/xray-core-{arch}')
        payload=pathlib.Path(bundle.name).read_bytes()
    script="update-release.sh" if isolated else "install-preview.sh"
    remote="set -eu; umask 077; stage=$(mktemp -d /tmp/tunnelmgr-bootstrap.XXXXXXXX); trap 'rm -rf -- \"$stage\"' EXIT; tar -xzf - -C \"$stage\"; "+("AVATUN_INSTALL_EXPECT_ISOLATED=1 " if isolated else "")+"sh \"$stage/scripts/"+script+"\""
    p=subprocess.run(ssh_argv(server)+[remote],input=payload,capture_output=True,timeout=600)
    if p.returncode:raise RuntimeError((p.stderr or p.stdout).decode(errors="replace")[-5000:])
    output=p.stdout.decode(errors="replace")[-5000:]
    actual_version=None
    last_error=None
    for attempt in range(6):
        try:
            remote_status=server_remote(server,{'op':'list'})
            actual_version=remote_status.get('app_version') if isinstance(remote_status,dict) else None
            if actual_version==APP_VERSION:break
        except Exception as error:
            last_error=error
        if attempt<5:time.sleep(2)
    if actual_version!=APP_VERSION:
        detail=f"Installer finished, but remote verification found {actual_version or 'no version'}; expected {APP_VERSION}."
        if last_error:detail+=f" Last verification error: {last_error}"
        raise RuntimeError(detail+" "+output)
    return {"ok":True,"app_version":actual_version,"output":output}
def save(ident,mode,metadata):
    with db() as c:c.execute("INSERT INTO tunnels(id,kind,mode,metadata) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET mode=excluded.mode,metadata=excluded.metadata",(ident,"backhaul",mode,json.dumps(metadata)))

def forward_rows():
    with db() as c:return [json.loads(r["config"]) for r in c.execute("SELECT config FROM port_forwards ORDER BY id")]

def proxy_line_path(ident):
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid proxy line ID')
    return BASE/'proxy-lines'/(ident+'.json')

def proxy_lines():
    with db() as c:rows=[json.loads(r['metadata']) for r in c.execute('SELECT metadata FROM proxy_lines ORDER BY id')]
    result=[]
    for meta in rows:
        path=proxy_line_path(meta['id'])
        try:secret=json.loads(path.read_text())
        except Exception as error:raise RuntimeError(f"proxy line {meta['id']} configuration is unreadable") from error
        result.append({**meta,'outbound':secret['outbound']})
    return result

def proxy_line(ident):
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid proxy line ID')
    with db() as c:row=c.execute('SELECT metadata FROM proxy_lines WHERE id=?',(ident,)).fetchone()
    if not row:raise ValueError('proxy line not found')
    metadata=json.loads(row['metadata'])
    try:secret=json.loads(proxy_line_path(ident).read_text())
    except Exception as error:raise RuntimeError('proxy line private config is missing or unreadable') from error
    return {**metadata,'outbound':secret['outbound']}

def proxy_line_summaries():
    with db() as c:stored=[json.loads(row['metadata']) for row in c.execute('SELECT metadata FROM proxy_lines ORDER BY id')]
    items=[]
    for line in stored:
        item={key:line.get(key) for key in ('id','label','protocol','address','port','created_at','socks_port')}
        try:
            secret=json.loads(proxy_line_path(item['id']).read_text())
            item['private_ready']=isinstance(secret.get('outbound'),dict)
        except (OSError,ValueError,TypeError,AttributeError):item['private_ready']=False
        items.append(item)
    return items

def proxy_local_status():
    """Report local Xray state without ever returning a share link or raw config."""
    try:service=privileged({'op':'xray-config','id':'xray','action':'status','include_inventory':True})
    except (OSError,ValueError):service={'ok':False,'active':False,'state':'unknown'}
    inventory=service.pop('inventory',{})
    available=service.get('inventory_available') is True
    live_lines={item['id']:item for item in inventory.get('lines',[])}
    live_forwards={item['id']:item for item in inventory.get('forwards',[])}
    lines=proxy_line_summaries()
    forwards=_host_proxy_forwards('local')
    known_lines={line['id'] for line in lines}
    known_forwards={row['id'] for row in forwards}
    lines=[{**line,'installed':line['id'] in live_lines if available else None,
            'listening':live_lines.get(line['id'],{}).get('listening')} for line in lines]
    forwards=[{**row,'installed':row['id'] in live_forwards if available else None,
               'listening':live_forwards.get(row['id'],{}).get('listening')} for row in forwards]
    lines.extend({**line,'installed':True,'runtime_only':True} for ident,line in live_lines.items() if ident not in known_lines)
    forwards.extend({**row,'installed':True,'runtime_only':True,'server_id':'local'} for ident,row in live_forwards.items() if ident not in known_forwards)
    return {'items':lines,'forwards':forwards,'service':service,
            'read_only':not available or bool(live_lines.keys()-known_lines or live_forwards.keys()-known_forwards)}


def proxy_forward_rows():
    with db() as c:return [json.loads(r['config']) for r in c.execute('SELECT config FROM proxy_forwards ORDER BY id')]

def _write_proxy_line(line):
    directory=BASE/'proxy-lines';directory.mkdir(mode=0o700,parents=True,exist_ok=True);os.chmod(directory,0o700)
    path=proxy_line_path(line['id']);fd,tmp=tempfile.mkstemp(prefix='.line-',dir=directory)
    try:
        os.fchmod(fd,0o600)
        with os.fdopen(fd,'w') as stream:json.dump({'outbound':line['outbound']},stream,separators=(',',':'));stream.flush();os.fsync(stream.fileno())
        os.replace(tmp,path);path.chmod(0o600)
    finally:pathlib.Path(tmp).unlink(missing_ok=True)

def _proxy_socks_port(ident):
    used={int(line['socks_port']) for line in proxy_lines()}
    start=20000+int(hashlib.sha256(ident.encode()).hexdigest()[:8],16)%10000
    for offset in range(10000):
        port=20000+(start-20000+offset)%10000
        if port not in used:return port
    raise ValueError('no local SOCKS listener port is available')

def _host_proxy_forwards(server_id,override=None):
    rows=proxy_forward_rows() if override is None else override
    return [item for item in rows if item.get('server_id','local')==server_id]

def proxy_host_config(server_id,forwards_override=None):
    forwards=_host_proxy_forwards(server_id,forwards_override)
    if server_id=='local':
        lines=proxy_lines()
        ssh_lines=[line['id'] for line in lines]
    else:
        lines=[proxy_line(ident) for ident in sorted({item['line_id'] for item in forwards})]
        ssh_lines=[]
    from xray_profiles import build_config
    return build_config(lines,ssh_lines,forwards)

def apply_proxy_host(server_id,forwards_override=None,*,retiring_forward=None,retiring_line=None,new_forward=None,new_line=None):
    forwards=_host_proxy_forwards(server_id,forwards_override)
    if server_id=='local':
        with db() as c:known_lines=[row['id'] for row in c.execute('SELECT id FROM proxy_lines')]
        known_forwards=[row['id'] for row in _host_proxy_forwards('local')]
        has_lines=bool(known_lines)
        if retiring_line:known_lines.append(retiring_line)
        if retiring_forward:known_forwards.append(retiring_forward)
        request={'op':'xray-config','id':'xray','known_proxy_ids':{'lines':[key for key in known_lines if key!=new_line],'forwards':[key for key in known_forwards if key!=new_forward]}}
        if not has_lines and not forwards:
            result=privileged({**request,'action':'remove'})
        else:
            config=proxy_host_config(server_id,forwards_override)
            result=privileged({**request,'action':'apply','config':config})
        if not isinstance(result,dict) or result.get('ok') is not True:
            raise RuntimeError((result.get('error') if isinstance(result,dict) else None) or 'Xray did not confirm the configuration change')
        return result
    server=next((row for row in server_rows() if row['id']==server_id),None)
    if not server:raise ValueError('port-forward server is no longer registered')
    if not forwards:return server_remote(server,{'op':'xray-config','action':'remove'})
    config=proxy_host_config(server_id,forwards_override)
    return server_remote(server,{'op':'xray-config','action':'apply','config':config})

def save_proxy_forward(data,action):
    ident=data.get('id','');server_id=data.get('server_id','local');line_id=data.get('line_id','')
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('شناسهٔ فوروارد نامعتبر است')
    if not isinstance(server_id,str) or (server_id!='local' and not any(row['id']==server_id for row in server_rows())):raise ValueError('سرور شنود در فهرست مدیریت‌شده‌ها نیست')
    if not isinstance(line_id,str) or not ID.fullmatch(line_id):raise ValueError('خط پروکسی را انتخاب کن')
    proxy_line(line_id)
    listen_ip=str(data.get('listen_ip','0.0.0.0')).strip()
    try:listen_ip=str(ipaddress.ip_address(listen_ip))
    except ValueError as error:raise ValueError('آدرس شنود باید IPv4 یا IPv6 باشد') from error
    listen_port=data.get('listen_port');target_port=data.get('target_port')
    if type(listen_port) is not int or not 1<=listen_port<=65535 or type(target_port) is not int or not 1<=target_port<=65535:raise ValueError('پورت‌ها باید بین ۱ تا ۶۵۵۳۵ باشند')
    target_host=str(data.get('target_host','')).strip()
    from xray_profiles import _safe_host
    target_host=_safe_host(target_host)
    network=data.get('network','tcp')
    if network not in ('tcp','udp'):raise ValueError('نوع اتصال باید TCP یا UDP باشد')
    item={'id':ident,'server_id':server_id,'line_id':line_id,'listen_ip':listen_ip,'listen_port':listen_port,'target_host':target_host,'target_port':target_port,'network':network,'enabled':True}
    with PROXY_LOCK:
        current=proxy_forward_rows();existing=next((row for row in current if row['id']==ident),None)
        if action=='create' and existing:raise ValueError('شناسهٔ فوروارد تکراری است')
        if action=='update' and (not existing or existing.get('server_id','local')!=server_id):raise ValueError('فوروارد روی این سرور پیدا نشد')
        if action not in ('create','update'):raise ValueError('عملیات فوروارد نامعتبر است')
        for row in current:
            if row['id']==ident:continue
            if row.get('server_id','local')==server_id and row.get('listen_port')==listen_port:
                raise ValueError('این پورت قبلاً برای خط پروکسی روی همین سرور استفاده شده است')
        for row in forward_rows():
            if row.get('server_id','local')==server_id and row.get('listen_port')==listen_port:
                raise ValueError('این پورت در HAProxy همین سرور استفاده شده است')
        desired=[row for row in current if row['id']!=ident]+[item]
        with db() as c:c.execute('INSERT INTO proxy_forwards(id,config) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config',(ident,json.dumps(item)))
        try:
            service=apply_proxy_host(server_id,desired,new_forward=ident if action=='create' else None)
        except Exception:
            if existing:
                with db() as c:c.execute('UPDATE proxy_forwards SET config=? WHERE id=?',(json.dumps(existing),ident))
            else:
                with db() as c:c.execute('DELETE FROM proxy_forwards WHERE id=?',(ident,))
            try:apply_proxy_host(server_id,current)
            except Exception:pass
            raise
        return {'ok':True,'item':item,'service':service}

def delete_proxy_forward(ident,server_id):
    with PROXY_LOCK:
        current=proxy_forward_rows();existing=next((row for row in current if row['id']==ident and row.get('server_id','local')==server_id),None)
        if not existing:raise ValueError('فوروارد روی این سرور پیدا نشد')
        desired=[row for row in current if row['id']!=ident]
        with db() as c:c.execute('DELETE FROM proxy_forwards WHERE id=?',(ident,))
        try:service=apply_proxy_host(server_id,desired,retiring_forward=ident)
        except Exception:
            with db() as c:c.execute('INSERT INTO proxy_forwards(id,config) VALUES(?,?)',(ident,json.dumps(existing)))
            try:apply_proxy_host(server_id,current)
            except Exception:pass
            raise
        return {'ok':True,'service':service}

def _install_proxy_line(line,*,ai_owner=None,ai_ref=None):
    """Install a validated line while the caller owns PROXY_LOCK."""
    ident=line['id']
    with db() as c:
        if c.execute('SELECT 1 FROM proxy_lines WHERE id=?',(ident,)).fetchone():raise ValueError('proxy line ID already exists')
    line={**line,'socks_port':_proxy_socks_port(ident),'created_at':int(time.time())}
    metadata={key:line[key] for key in ('id','tag','protocol','address','port','label','socks_port','created_at')}
    if ai_owner is not None:metadata['ai_owner']=ai_owner
    if ai_ref is not None:metadata['ai_ref']=ai_ref
    # A failed earlier operation may have left an untracked secret. Do not replace it.
    if proxy_line_path(ident).exists():raise ValueError('proxy line file already exists')
    _write_proxy_line(line)
    try:
        with db() as c:c.execute('INSERT INTO proxy_lines(id,metadata) VALUES(?,?)',(ident,json.dumps(metadata,ensure_ascii=False)))
        result=apply_proxy_host('local',new_line=ident)
        if not result.get('ok'):raise RuntimeError(result.get('error','Xray did not accept the proxy line'))
    except Exception:
        with db() as c:c.execute('DELETE FROM proxy_lines WHERE id=?',(ident,))
        proxy_line_path(ident).unlink(missing_ok=True)
        try:apply_proxy_host('local')
        except Exception:pass
        raise
    return {'ok':True,'item':metadata,'service':result}

def create_proxy_line(ident,link):
    from xray_profiles import parse_link
    with PROXY_LOCK:
        return _install_proxy_line(parse_link(ident,link))

def create_ai_proxy_line(ident,source,owner):
    # Copy a previously approved profile internally; never accept connection
    # material from the AI. Generate an independent tag and local listener.
    with PROXY_LOCK:
        tag='line_'+ident
        return _install_proxy_line({**source,'id':ident,'tag':tag,'label':ident,
                                   'outbound':{**source['outbound'],'tag':tag}},ai_owner=owner,ai_ref=source['id'])

def import_ai_proxy_line(line,owner):
    with PROXY_LOCK:
        return _install_proxy_line(line,ai_owner=owner)

def delete_proxy_line(ident):
    with PROXY_LOCK:
        line=proxy_line(ident)
        users=[row['id'] for row in server_rows() if row.get('proxy_line_id')==ident]
        forwards=[row['id'] for row in proxy_forward_rows() if row.get('line_id')==ident]
        with db() as c:
            derived=[r['id'] for r in c.execute("SELECT id,metadata FROM proxy_lines ORDER BY id")
                     if json.loads(r['metadata']).get('ai_ref')==ident]
        if users or forwards or derived:
            detail=[]
            if derived:detail.append('خطوط ساخته‌شده از این منبع: '+', '.join(derived))
            if users:detail.append('SSH سرورها: '+', '.join(users))
            if forwards:detail.append('فورواردها: '+', '.join(forwards))
            raise ValueError('ابتدا مسیرهای استفاده‌کننده از خط را جدا کن؛ '+'؛ '.join(detail))
        with db() as c:
            old_metadata=c.execute('SELECT metadata FROM proxy_lines WHERE id=?',(ident,)).fetchone()['metadata']
            c.execute('DELETE FROM proxy_lines WHERE id=?',(ident,))
        try:
            proxy_line_path(ident).unlink(missing_ok=True)
            result=apply_proxy_host('local',retiring_line=ident)
        except Exception:
            _write_proxy_line(line)
            with db() as c:c.execute('INSERT INTO proxy_lines(id,metadata) VALUES(?,?)',(ident,old_metadata))
            raise
        return {'ok':True,'service':result}

def normalize_forward(data,server_id,allow_missing_backends=False):
    ident=data.get("id","")
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError("شناسهٔ پورت‌فوروارد نامعتبر است")
    if server_id!="local" and not any(s["id"]==server_id for s in server_rows()):raise ValueError("سرور شنود در فهرست مدیریت‌شده‌ها نیست")
    try:listen=str(ipaddress.ip_address(data.get("listen_ip","")))
    except ValueError as e:raise ValueError("آدرس شنود باید IP همین سرور باشد") from e
    listen_port=data.get("listen_port");backend_port=data.get("backend_port")
    if type(listen_port) is not int or not 1<=listen_port<=65535 or type(backend_port) is not int or not 1<=backend_port<=65535:raise ValueError("شمارهٔ پورت باید بین ۱ تا ۶۵۵۳۵ باشد")
    algorithm=data.get("algorithm","leastconn")
    if not is_balancing_algorithm(algorithm):raise ValueError("الگوریتم پورت‌فوروارد نامعتبر است")
    proxy_protocol=data.get("proxy_protocol","none")
    if proxy_protocol not in ("none","send-proxy-v2"):raise ValueError("پروتکل PROXY نامعتبر است")
    check_send_proxy=data.get("check_send_proxy",False)
    shutdown_sessions=data.get("shutdown_sessions",False)
    if type(check_send_proxy) is not bool or type(shutdown_sessions) is not bool:raise ValueError("تنظیمات بررسی سلامت نامعتبر است")
    selected=data.get("backends")
    if not isinstance(selected,list) or not 1<=len(selected)<=32:raise ValueError("یک تا ۳۲ مقصد تونلی یا Mesh انتخاب کن")
    if server_id=="local":available=rows()
    else:
        server=next(s for s in server_rows() if s["id"]==server_id)
        result=server_remote(server,{"op":"list"});available=result.get("items",[])
    tunnel_map={item["id"]:item for item in _merge_monitored_tunnel_health(server_id,available)}
    mesh_nodes=None
    backends=[]
    used=set()
    for entry in selected:
        if not isinstance(entry,dict):raise ValueError("مسیر تونلی نامعتبر است")
        target_type=entry.get('target_type','tunnel')
        if target_type=='mesh':
            if mesh_nodes is None:
                with SHARED_MESH_STATUS_LOCK:
                    cached_status=dict(SHARED_MESH_STATUS)
                mesh_nodes=mesh_address_nodes(cached_status)
            node_id=entry.get('node_id')
            if not isinstance(node_id,str) or not ID.fullmatch(node_id) or node_id==server_id:raise ValueError('گره مقصد Mesh نامعتبر است')
            node=mesh_nodes.get(node_id)
            if not node:raise ValueError(f'گره Mesh {node_id} در نقشهٔ فعلی پیدا نشد')
            try:address_ip=ipaddress.ip_address(entry.get('address',node['mesh_ip']))
            except ValueError as error:raise ValueError('IP مقصد Mesh نامعتبر است') from error
            if str(address_ip)!=node['mesh_ip']:raise ValueError('IP مقصد باید با آدرس Mesh همان سرور برابر باشد')
            key=('mesh',node_id)
            if key in used:raise ValueError('گره Mesh تکراری انتخاب شده است')
            used.add(key)
            weight=entry.get('weight',1)
            if type(weight) is not int or not 1<=weight<=256:raise ValueError('وزن مسیر باید بین ۱ تا ۲۵۶ باشد')
            role=entry.get('role','primary')
            if role not in ('primary','backup'):raise ValueError('نقش مسیر باید primary یا backup باشد')
            backends.append({'target_type':'mesh','node_id':node_id,'address':str(address_ip),'weight':weight,'role':role})
            continue
        if target_type!='tunnel':raise ValueError('نوع مقصد پورت‌فوروارد نامعتبر است')
        tunnel_id=entry.get("tunnel_id")
        if not isinstance(tunnel_id,str) or not ID.fullmatch(tunnel_id):raise ValueError("شناسهٔ تونل نامعتبر است")
        key=('tunnel',tunnel_id)
        if key in used:raise ValueError("مسیر تونلی تکراری انتخاب شده است")
        used.add(key)
        weight=entry.get("weight",1)
        if type(weight) is not int or not 1<=weight<=256:raise ValueError("وزن مسیر باید بین ۱ تا ۲۵۶ باشد")
        role=entry.get("role","primary")
        if role not in ("primary","backup"):raise ValueError("نقش مسیر باید primary یا backup باشد")
        item=tunnel_map.get(tunnel_id)
        if not item:
            if allow_missing_backends:continue
            raise ValueError(f"تونل {tunnel_id} روی سرور انتخاب‌شده پیدا نشد")
        meta=item.get("metadata",{});transport=meta.get("transport","")
        if transport=="erspan":raise ValueError("ERSPAN برای حمل ترافیک پورت‌فوروارد مناسب نیست")
        remote=meta.get("tun_remote")
        ipx=meta.get('carrier')=='tun' and meta.get('encapsulation')=='ipx'
        if not remote and not ipx:raise ValueError(f"تونل {tunnel_id} آدرس داخلی peer ندارد")
        requested=entry.get('address')
        if ipx:
            if not requested:raise ValueError(f"برای مسیر IPX تونل {tunnel_id}، IP مقصد قابل‌دسترسی از رابط TUN را وارد کن")
            try:address_ip=ipaddress.ip_address(requested)
            except ValueError as e:raise ValueError(f"IP مقصد برای تونل {tunnel_id} نامعتبر است") from e
            address=str(address_ip)
        else:
            try:peer_address=ipaddress.ip_interface(remote).ip
            except ValueError as e:raise ValueError(f"IP داخلی peer در تونل {tunnel_id} نامعتبر است") from e
            if requested:
                try:address_ip=ipaddress.ip_address(requested)
                except ValueError as e:raise ValueError(f"IP مقصد برای تونل {tunnel_id} نامعتبر است") from e
                if address_ip.version!=peer_address.version:
                    family="IPv4" if peer_address.version==4 else "IPv6"
                    raise ValueError(f"IP مقصد برای تونل {tunnel_id} باید از نوع {family} باشد")
                address=str(address_ip)
            else:address=str(peer_address)
        backend={"tunnel_id":tunnel_id,"address":address,"weight":weight,"role":role}
        if ipx:
            live_peer=_forward_peer_address(item)
            if live_peer:backend['track_peer_ip']=address==live_peer
        backends.append(backend)
    if not backends:raise ValueError("هیچ مسیر تونلی معتبری باقی نمانده؛ قانون HAProxy را حذف یا مسیر تازه اضافه کن")
    if allow_missing_backends and algorithm=="first" and not any(backend["role"]=="primary" for backend in backends):
        backends[0]={**backends[0],"role":"primary"}
    if algorithm=="first" and sum(1 for backend in backends if backend["role"]=="primary")!=1:
        raise ValueError("در حالت Failover دقیقاً یک مسیر را Primary انتخاب کن؛ بقیه مسیرها Backup هستند")
    enabled=data.get("enabled",True)
    if type(enabled) is not bool:raise ValueError("وضعیت فعال بودن قانون نامعتبر است")
    return {"enabled":enabled,"id":ident,"server_id":server_id,"listen_ip":listen,"listen_port":listen_port,"backend_port":backend_port,"algorithm":algorithm,"proxy_protocol":proxy_protocol,"check_send_proxy":check_send_proxy,"shutdown_sessions":shutdown_sessions,"backends":backends}

def apply_forward_set(server_id,rules,strict_rule_ids=None,*,expected_server=None):
    payload=[]
    for rule in rules:
        if not rule.get('enabled',True):continue
        item={k:v for k,v in rule.items() if k not in ('server_id','enabled')}
        item['backends']=[{key:value for key,value in backend.items() if key!='track_peer_ip'} for backend in rule.get('backends',[])]
        payload.append(item)
    if strict_rule_ids is not None:payload_policy=sorted(set(strict_rule_ids))
    else:payload_policy=None
    if server_id=="local":
        known=[rule['id'] for rule in forward_rows() if rule.get('server_id','local')=='local']
        request={"op":"haproxy","id":"forwards","action":"apply","rules":payload,"known_rule_ids":known}
        if payload_policy is not None:request['strict_rule_ids']=payload_policy
        result=privileged(request)
    else:
        server=next((s for s in server_rows() if s["id"]==server_id),None)
        if not server:raise ValueError("سرور شنود در فهرست مدیریت‌شده‌ها نیست")
        if expected_server is not None and server != expected_server:
            raise ValueError("Registered forward endpoint changed")
        request={"op":"forward-apply","rules":payload}
        if payload_policy is not None:request['strict_rule_ids']=payload_policy
        result=server_remote(server,request)
    if not result.get("ok"):raise RuntimeError(result.get("error",result.get("status","HAProxy apply failed")))
    return result

def rewrite_forward_host_backends(old_host,new_host,tunnel_ids=None,rule_ids=None,forward_targets=None):
    with FORWARD_LOCK:return _rewrite_forward_host_backends_locked(old_host,new_host,tunnel_ids,rule_ids,forward_targets)

def _rewrite_forward_host_backends_locked(old_host,new_host,tunnel_ids=None,rule_ids=None,forward_targets=None):
    """Rewrite only tunnel backends attached to the snapshotted pairs."""
    try:old_ip=ipaddress.ip_address(str(old_host).strip('[]'))
    except (TypeError,ValueError):return {'updated_rules':0,'updated_backends':0,'listeners':0}
    current=forward_rows();groups={};changed_rules={};updated_backends=0
    for rule in current:groups.setdefault(rule.get('server_id','local'),[]).append(rule)
    desired_by_listener={}
    for listener,rules in groups.items():
        desired=[];listener_changed=False
        for rule in rules:
            backends=[];changed=False
            for backend in rule.get('backends',[]):
                if (backend.get('target_type','tunnel')!='tunnel' or backend.get('node_id') or
                    backend.get('track_peer_ip') is False or
                    (rule_ids is not None and rule['id'] not in rule_ids) or
                    (tunnel_ids is not None and backend.get('tunnel_id') not in tunnel_ids) or
                    (forward_targets is not None and (rule['id'],listener,backend.get('tunnel_id'),backend.get('address')) not in forward_targets)):
                    backends.append(backend);continue
                try:matches=ipaddress.ip_address(str(backend.get('address','')).strip('[]'))==old_ip
                except (TypeError,ValueError):matches=False
                if matches:
                    try:new_ip=ipaddress.ip_address(str(new_host).strip('[]'))
                    except (TypeError,ValueError) as error:raise RuntimeError('IP جدید برای جایگزینی مقصد فوروارد، آدرس IP معتبر نیست') from error
                    if new_ip.version!=old_ip.version:raise RuntimeError('نسخهٔ IP جدید با مقصد فعلی فوروارد سازگار نیست')
                    backends.append({**backend,'address':str(new_ip)});changed=True;updated_backends+=1
                else:backends.append(backend)
            updated={**rule,'backends':backends} if changed else rule
            desired.append(updated)
            if changed:changed_rules[rule['id']]=updated;listener_changed=True
        if listener_changed:desired_by_listener[listener]=desired
    if not changed_rules:return {'updated_rules':0,'updated_backends':0,'listeners':0}
    previous_by_listener={listener:groups[listener] for listener in desired_by_listener}
    updated_listeners=[]
    for listener,desired in desired_by_listener.items():
        previous=previous_by_listener[listener]
        try:apply_forward_set(listener,desired,strict_rule_ids=[])
        except Exception as error:raise RuntimeError(f'اعمال مقصد IP جدید روی فورواردهای سرور {listener} ناموفق بود: {error}') from error
        try:
            with db() as c:
                for rule in desired:
                    if rule['id'] in changed_rules:
                        c.execute('UPDATE port_forwards SET config=? WHERE id=?',(json.dumps(rule),rule['id']))
        except Exception as error:
            try:apply_forward_set(listener,previous,strict_rule_ids=[])
            except Exception as rollback:raise RuntimeError(f'ذخیرهٔ مقصدهای فوروارد پس از اعمال ناموفق شد؛ بازگردانی runtime هم ناموفق بود: {error} · {rollback}') from error
            raise RuntimeError(f'ذخیرهٔ مقصدهای فوروارد پس از اعمال ناموفق شد؛ runtime به پیکربندی قبلی برگشت: {error}') from error
        updated_listeners.append(listener)
    return {'updated_rules':len(changed_rules),'updated_backends':updated_backends,'listeners':len(updated_listeners)}

def _remove_forward_backends_locked(server_id,tunnel_ids):
    current=forward_rows();updated={};removed=[];removed_backends=0
    for rule in current:
        if rule.get("server_id","local")!=server_id:continue
        backends=rule.get("backends",[])
        remaining=[backend for backend in backends if backend.get('target_type','tunnel')!='tunnel' or backend.get("tunnel_id") not in tunnel_ids]
        dropped=len(backends)-len(remaining)
        if not dropped:continue
        removed_backends+=dropped
        if remaining:
            if rule.get("algorithm")=="first" and not any(backend.get("role","primary")=="primary" for backend in remaining):
                remaining[0]={**remaining[0],"role":"primary"}
            updated[rule["id"]]={**rule,"backends":remaining}
        else:removed.append(rule["id"])
    if not removed_backends:return {"removed_backends":0,"removed_rules":0}
    previous=[rule for rule in current if rule.get("server_id","local")==server_id]
    desired=[updated.get(rule["id"],rule) for rule in previous if rule["id"] not in removed]
    apply_forward_set(server_id,desired,strict_rule_ids=[])
    try:
        with db() as connection:
            for ident,rule in updated.items():
                connection.execute("UPDATE port_forwards SET config=? WHERE id=?",(json.dumps(rule),ident))
            for ident in removed:
                connection.execute("DELETE FROM port_forwards WHERE id=?",(ident,))
    except Exception:
        try:apply_forward_set(server_id,previous,strict_rule_ids=[])
        except Exception:pass
        raise
    return {"removed_backends":removed_backends,"removed_rules":len(removed)}

def remove_tunnel_from_forward_backends(server_id,tunnel_id):
    with FORWARD_LOCK:return _remove_forward_backends_locked(server_id,{tunnel_id})

def prune_missing_forward_backends_locked(server_id,available_tunnel_ids):
    available_tunnel_ids=set(available_tunnel_ids)
    stale={backend.get("tunnel_id") for rule in forward_rows() if rule.get("server_id","local")==server_id for backend in rule.get("backends",[]) if backend.get('target_type','tunnel')=='tunnel' and backend.get("tunnel_id") not in available_tunnel_ids}
    return _remove_forward_backends_locked(server_id,stale)

def _forward_peer_address(tunnel):
    """Return a live peer address when inventory exposes one."""
    metadata=tunnel.get('metadata') or {}
    health=tunnel.get('health') or {}
    for value in (health.get('interface_peer_ip'),health.get('tun_peer_ip'),metadata.get('tun_remote')):
        if not value:continue
        try:return str(ipaddress.ip_interface(value).ip)
        except (TypeError,ValueError):
            try:return str(ipaddress.ip_address(value))
            except (TypeError,ValueError):continue
    return None

def _forward_route_device(server_id,address):
    """Return the route device as seen by the HAProxy host, or None if absent."""
    try:
        if server_id=='local':result=privileged({'op':'forward-route-get','address':address})
        else:
            server=next((item for item in server_rows() if item.get('id')==server_id),None)
            if not server:return None
            result=server_remote(server,{'op':'forward-route-get','address':address})
        if not isinstance(result,dict):return None
        return result.get('dev') if result.get('ok') and result.get('reachable') else None
    except (OSError,ValueError,RuntimeError,subprocess.SubprocessError):
        return None

def _merge_monitored_tunnel_health(server_id,items):
    with MONITOR_LOCK:
        if server_id=='local':health=dict(MONITOR_TUNNELS)
        else:
            status=next((item for item in MONITOR_SERVERS if item.get('id')==server_id),{})
            health={item.get('id'):item.get('health') or {} for item in status.get('tunnels',[]) if item.get('id')}
    return [dict(item,health=health.get(item.get('id'),item.get('health') or {})) for item in items]

def refresh_forward_backends_locked(server_id,available_tunnels,prune_missing=True,previous_peer_ips=None):
    """Refresh tunnel-bound IPX peer targets, pruning disappeared tunnel IDs.

    Follow tracked/known peers directly. For legacy untracked IPX targets,
    update only when their route no longer uses the tunnel interface and the
    live peer does. Valid custom targets on that interface remain unchanged.
    """
    tunnel_map={item.get('id'):item for item in available_tunnels if isinstance(item,dict) and isinstance(item.get('id'),str)}
    previous_peer_ips=previous_peer_ips or {}
    current=forward_rows();updated={};stale=set();refreshed=0
    for rule in current:
        if rule.get('server_id','local')!=server_id:continue
        backends=[];changed=False
        for backend in rule.get('backends',[]):
            if backend.get('target_type','tunnel')!='tunnel':
                backends.append(backend);continue
            tunnel_id=backend.get('tunnel_id');tunnel=tunnel_map.get(tunnel_id)
            if tunnel is None:
                if prune_missing:stale.add(tunnel_id)
                backends.append(backend);continue
            metadata=tunnel.get('metadata') or {}
            ipx=(metadata.get('carrier')=='tun' and metadata.get('encapsulation')=='ipx') or (metadata.get('manager')=='Pango' and metadata.get('pango_transport')=='ipx')
            peer=_forward_peer_address(tunnel) if ipx else None
            if peer:
                try:old=str(ipaddress.ip_address(backend.get('address','')))
                except (TypeError,ValueError):old=None
                follows_peer=backend.get('track_peer_ip') is True or (old is not None and old==previous_peer_ips.get(tunnel_id))
                interface=metadata.get('tun_name')
                if not interface and metadata.get('manager')=='Pango':interface=metadata.get('interface')
                if not follows_peer and old and interface and old!=peer:
                    # Preserve a custom destination only when the live route
                    # proves it still traverses this same managed TUN.
                    old_dev=_forward_route_device(server_id,old)
                    peer_dev=_forward_route_device(server_id,peer)
                    follows_peer=old_dev!=interface and peer_dev==interface
                if follows_peer and old!=peer:
                    backend={**backend,'address':peer,'track_peer_ip':True};changed=True;refreshed+=1
            backends.append(backend)
        if changed:updated[rule['id']]={**rule,'backends':backends}
    if not updated and not stale:return {'removed_backends':0,'removed_rules':0,'refreshed_backends':0}
    desired=[];removed=[];removed_count=0;persisted={}
    for rule in current:
        if rule.get('server_id','local')!=server_id:continue
        candidate=updated.get(rule['id'],rule)
        remaining=[backend for backend in candidate.get('backends',[]) if backend.get('target_type','tunnel')!='tunnel' or backend.get('tunnel_id') not in stale]
        dropped=len(candidate.get('backends',[]))-len(remaining);removed_count+=dropped
        if not remaining:removed.append(rule['id']);continue
        if dropped and candidate.get('algorithm')=='first' and not any(backend.get('role','primary')=='primary' for backend in remaining):remaining[0]={**remaining[0],'role':'primary'}
        if dropped or candidate is not rule or candidate.get('backends')!=remaining:
            candidate={**candidate,'backends':remaining};persisted[rule['id']]=candidate
        desired.append(candidate)
    previous=[rule for rule in current if rule.get('server_id','local')==server_id]
    apply_forward_set(server_id,desired,strict_rule_ids=[])
    try:
        with db() as connection:
            for ident,rule in persisted.items():connection.execute('UPDATE port_forwards SET config=? WHERE id=?',(json.dumps(rule),ident))
            for ident in removed:connection.execute('DELETE FROM port_forwards WHERE id=?',(ident,))
    except Exception:
        try:apply_forward_set(server_id,previous,strict_rule_ids=[])
        except Exception:pass
        raise
    return {'removed_backends':removed_count,'removed_rules':len(removed),'refreshed_backends':refreshed}

def refresh_forwards_from_inventory(local_items,remote_statuses,previous_local=None,previous_servers=None):
    """Apply live peer-IP changes from a successful monitor inventory pass."""
    results={};inventories={'local':local_items}
    inventories.update({row.get('id'):row.get('tunnels',[]) for row in remote_statuses if row.get('id')})
    previous={'local':[]};old_local=previous_local or {}
    for item in local_items:
        if item.get('id') in old_local:previous['local'].append(dict(item,health=old_local[item['id']]))
    previous.update({row.get('id'):row.get('tunnels',[]) for row in (previous_servers or []) if row.get('id')!='local'})
    for server_id,items in inventories.items():
        old_peers={item.get('id'):_forward_peer_address(item) for item in previous.get(server_id,[]) if isinstance(item,dict) and item.get('id')}
        with FORWARD_LOCK:results[server_id]=refresh_forward_backends_locked(server_id,items,prune_missing=False,previous_peer_ips=old_peers)
    return results

def refresh_forward_inventory_for_servers(server_ids,servers=None):
    """Refresh tunnel-bound forwards after tunnel recreation or endpoint edits."""
    servers=servers or {item['id']:item for item in server_rows()}
    with MONITOR_LOCK:
        previous_local=dict(MONITOR_TUNNELS)
        previous_servers=[dict(row,tunnels=list(row.get('tunnels',[]))) for row in MONITOR_SERVERS]
    local_items=rows();remote_statuses=[]
    for server_id,server in servers.items():
        result=server_remote(server,{'op':'list'})
        if not isinstance(result,dict):raise RuntimeError(f"پاسخ فهرست تونل‌های سرور {server_id} معتبر نیست")
        items=result.get('items')
        if not isinstance(items,list):raise RuntimeError(f"فهرست تونل‌های سرور {server_id} معتبر نیست")
        remote_statuses.append({'id':server_id,'tunnels':items})
    probe_tunnel_links(local_items,remote_statuses,servers)
    previous={'local':[]}
    for item in local_items:
        if item.get('id') in previous_local:previous['local'].append(dict(item,health=previous_local[item['id']]))
    previous.update({row.get('id'):row.get('tunnels',[]) for row in previous_servers if row.get('id')!='local'})
    refreshed={}
    for server_id in sorted(set(server_ids)):
        available=local_items if server_id=='local' else next((row['tunnels'] for row in remote_statuses if row['id']==server_id),None)
        if available is None:continue
        old_peers={item.get('id'):_forward_peer_address(item) for item in previous.get(server_id,[]) if isinstance(item,dict) and item.get('id')}
        with FORWARD_LOCK:refreshed[server_id]=refresh_forward_backends_locked(server_id,available,previous_peer_ips=old_peers)
    return refreshed

def refresh_forward_server_before_write_locked(server_id):
    """Refresh peer targets from a fresh inventory before editing its rules."""
    if server_id=='local':available=rows()
    else:
        server=next((item for item in server_rows() if item.get('id')==server_id),None)
        if not server:raise ValueError("سرور شنود در فهرست مدیریت‌شده‌ها نیست")
        result=server_remote(server,{'op':'list'})
        if result is None:
            # Inventory is an optimization for repairing old peer addresses.
            # Allow the requested edit/delete to proceed against saved rules;
            # HAProxy validation still protects the resulting configuration.
            return {'removed_backends':0,'removed_rules':0,'refreshed_backends':0,
                    'refresh_skipped':'inventory_unavailable'}
        if not isinstance(result,dict):raise ValueError("پاسخ فهرست تونل‌های سرور انتخاب‌شده معتبر نیست")
        available=result.get('items')
        if not isinstance(available,list):raise ValueError("فهرست تونل‌های سرور انتخاب‌شده معتبر نیست")
    return refresh_forward_backends_locked(server_id,_merge_monitored_tunnel_health(server_id,available),prune_missing=False)

def set_forward_enabled(ident, server_id, enabled):
    if type(enabled) is not bool:
        raise ValueError("enabled must be a boolean")
    current = forward_rows()
    existing = next((item for item in current if item["id"] == ident and item.get("server_id", "local") == server_id), None)
    if not existing:
        raise ValueError("قانون پورت‌فوروارد روی این سرور پیدا نشد")
    updated = {**existing, "enabled": enabled}
    previous = [item for item in current if item.get("server_id", "local") == server_id]
    desired = [updated if item["id"] == ident else item for item in previous]
    apply_forward_set(server_id, desired, strict_rule_ids=[ident] if enabled else [])
    try:
        with db() as connection:
            connection.execute("UPDATE port_forwards SET config=? WHERE id=?", (json.dumps(updated), ident))
    except Exception:
        apply_forward_set(server_id, previous, strict_rule_ids=[])
        raise
    return {"ok": True, "item": updated}


def forward_service_status(server_id,include_rules=False):
    if server_id=="local":
        try:
            request={"op":"haproxy","id":"forwards","action":"status"}
            if include_rules:request["include_rules"]=True
            result=privileged(request)
            if include_rules:result.setdefault('inventory_available',False)
            return result
        except (OSError,ValueError):return {"ok":False,"active":False,"status":"unavailable","paths":{},"inventory_available":False}
    server=next((s for s in server_rows() if s["id"]==server_id),None)
    if not server:return {"ok":False,"active":False,"status":"server not found","paths":{}}
    try:return server_remote(server,{"op":"forward-status"})
    except Exception as e:return {"ok":False,"active":False,"status":str(e),"paths":{}}
def forward_status_payload(server_id):
    """Read the selected node's rules; include installed-only rules on its own panel."""
    service=forward_service_status(server_id,include_rules=True)
    items=[rule for rule in forward_rows() if rule.get('server_id','local')==server_id]
    known={rule['id'] for rule in items}
    runtime=service.pop('runtime_rules',[])
    if server_id!='local':runtime=[]
    listeners=service.get('listeners',{})
    for rule in runtime:
        if rule['id'] in known:continue
        items.append({**rule,'server_id':'local','runtime_only':True})
    items=attach_forward_traffic([dict(rule,listener_status=listeners.get(rule['id'])) for rule in items])
    # First load can precede the monitor's initial persisted sample.
    for item in items:
        if item['traffic'] is None and item.get('runtime_only'):
            raw=service.get('forwards',{}).get(item['id'])
            if raw:
                rx,tx=raw['bytes_in'],raw['bytes_out']
                item['traffic']={'server_id':server_id,'received_bytes':rx,'sent_bytes':tx,'total_bytes':rx+tx}
    return {
        'server_id':server_id,
        'items':items,
        'service':service,
        'read_only':server_id=='local' and (service.get('inventory_available') is False or any(rule.get('runtime_only') for rule in items)),
    }

def run(args,capture=False):
    if any(x=="--root" or x.startswith("--root=") or x=="--test-core-command" for x in args):raise ValueError("simulation options blocked")
    return subprocess.run([MANAGER,*args],check=True,text=True,capture_output=capture,timeout=30)
def privileged(req,timeout=75):
    s=__import__("socket").socket(__import__("socket").AF_UNIX,__import__("socket").SOCK_STREAM)
    s.settimeout(timeout);s.connect("/run/tunnelmgr/privd.sock");s.sendall(json.dumps(req).encode()+b"\n");buf=b""
    full_inventory=(req.get('op')=='haproxy' and req.get('include_rules') is True) or (req.get('op')=='xray-config' and req.get('include_inventory') is True)
    limit=1_048_576 if full_inventory else 131072
    while b"\n" not in buf and len(buf)<limit:
        part=s.recv(4096)
        if not part:break
        buf+=part
    s.close()
    if len(buf)>=limit and b"\n" not in buf:raise ValueError("privileged response exceeds limit")
    return json.loads(buf.split(b"\n",1)[0])

def create_instance(data):
    if not isinstance(data,dict):raise ValueError("JSON object required")
    if data.get('transport')=='pango':return create_pango_endpoint(data)
    ident,mode=data.get("id"),data.get("mode")
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError("invalid instance id")
    if mode not in ("server","client"):raise ValueError("mode must be server or client")
    secret_managed=data.get("secret_managed") is True
    config={k:v for k,v in data.items() if k not in ("id","direction","server_id","transport","secret_managed")}
    carrier=config.get("carrier","tun")
    if carrier not in ("tcp","tcpmux","xtcpmux","ws","wss","wsmux","wssmux","xwsmux","anytls","tun"):raise ValueError("unsupported Backhaul carrier")
    if carrier=="tun" and config.get("encapsulation","tcp")=="tcp" and not all(config.get(field) for field in ("tun_local","tun_remote")):raise ValueError("Backhaul TUN over TCP requires local and peer tunnel addresses")
    if carrier=="tun" and all(config.get(field) for field in ("tun_local","tun_remote")):
        if config.get("encapsulation","tcp")=="tcp" and ("tun_local" not in config or "tun_remote" not in config):raise ValueError("Backhaul TUN over TCP requires local and peer tunnel addresses")
        import ipaddress
        pair={str(ipaddress.ip_interface(config["tun_local"]).ip),str(ipaddress.ip_interface(config["tun_remote"]).ip)}
        for item in rows():
            if item["id"]==ident:continue
            for field in ("tun_local","tun_remote"):
                old=item["metadata"].get(field)
                if old and str(ipaddress.ip_interface(old).ip) in pair:raise ValueError("tunnel IP already assigned to another managed instance")
    result=privileged({"op":"create","id":ident,"config":config})
    if not result.get("ok"):raise RuntimeError(result.get("error",result.get("output","create failed")))
    metadata={k:v for k,v in config.items() if k!='replace'}
    if secret_managed:metadata["secret_managed"]=True
    save(ident,mode,{"manager":"Backhaul",**metadata})
    return {"id":ident,"kind":"backhaul","mode":mode,"carrier":carrier,"tun_local":config.get("tun_local"),"tun_remote":config.get("tun_remote")}

def rollback_ike_creation(ident,owner):
    item=find(ident)
    if not item or (item.get('metadata') or {}).get('ike_creation_id')!=owner:
        return {'ok':True,'owned':False}
    return remove_tunnel_endpoint(ident)

def create_native(data):
    ident=data.get("id")
    if not isinstance(ident,str) or not ID.fullmatch(ident) or len(ident)>41:raise ValueError("invalid native tunnel ID")
    kind=data.get("transport")
    allowed={"gre","gretap","geneve","vxlan","ipip","sit-6to4","sit-isatap","gre-fou","ipip-fou","sit-fou","l2tpv3","ipsec-ikev2","ipsec-esp-udp","esp","wireguard","openvpn"}
    if kind not in allowed:raise ValueError("unsupported transport")
    fields={"interface","outer_local","outer_peer","inner_local","inner_peer","key","vni","port","erspan_index","erspan_key","mirror_interface","fou_port","tunnel_id","peer_tunnel_id","session_id","peer_session_id","encap","udp_sport","udp_dport","role","local_id","remote_id","psk","spi","peer_spi","enc_key","auth_key","peer_enc_key","peer_auth_key","private_key","peer_public_key","preshared_key","listen_port","endpoint_port","keepalive","common_name","peer_common_name","ca_cert","cert","private_key_pem","mtu"}
    config={"kind":kind,**{k:v for k,v in data.items() if k in fields}}
    if kind=="ipsec-ikev2" and "ike_udp_port" in data:config["ike_udp_port"]=data["ike_udp_port"]
    profile="native-"+ident
    result=privileged({"op":"profile","group":"network","id":profile,"action":"create","config":config})
    if not result.get("ok"):raise RuntimeError(result.get("error","native tunnel creation failed"))
    try:
        result=privileged({"op":"profile","group":"network","id":profile,"action":"start"},**({"timeout":115} if "ike_udp_port" in config else {}))
        if not result.get("ok"):raise RuntimeError(result.get("error","start failed"))
        local=config.get("inner_local");peer=config.get("inner_peer")
        if kind=="sit-6to4":
            def six(ip):
                v=int(ipaddress.IPv4Address(ip));return "2002:%x:%x::1/16"%((v>>16)&65535,v&65535)
            local=six(config["outer_local"]);peer=six(config["outer_peer"])
        mode=data.get("mode","server")
        save(ident,mode,{"transport":kind,"interface":config["interface"],"tun_name":config["interface"],"tun_local":local,"tun_remote":peer,"outer_local":config.get("outer_local"),"outer_peer":config.get("outer_peer"),"mtu":config["mtu"],"native_profile":profile,**({"ike_udp_port":config["ike_udp_port"],"ike_creation_id":data.get("ike_creation_id")} if "ike_udp_port" in config else {})})
        return {"id":ident,"kind":kind,"mode":mode,"tun_local":local,"tun_remote":peer}
    except Exception:
        cleaned=privileged({"op":"profile","group":"network","id":profile,"action":"delete"})
        if not cleaned.get("ok"):raise RuntimeError("Failed endpoint cleanup requires attention: "+profile)
        raise

def create_pango_endpoint(data,replace=False):
    if not isinstance(data,dict):raise ValueError('Pango endpoint config must be an object')
    ident=data.get('id')
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid Pango tunnel ID')
    cfg={key:value for key,value in data.items() if key not in ('transport','manager','secret_managed')}
    cfg['id']=ident
    result=privileged({'op':'pango','id':ident,'action':'create','config':cfg,'replace':bool(replace)})
    if not result.get('ok'):raise RuntimeError(result.get('error') or 'Pango tunnel creation failed')
    public={key:value for key,value in cfg.items() if key not in ('psk','license_key')}
    public.update({'manager':'Pango','transport':'pango','pango_type':cfg.get('pango_type'),
                   'pango_transport':cfg.get('pango_transport')})
    tun=cfg.get('pango_type')=='tun'
    if tun:
        public.update({'tun_name':cfg.get('tun_name'),'interface':cfg.get('tun_name'),
                       'tun_local':cfg.get('tun_local'),'tun_remote':cfg.get('tun_remote'),
                       'mtu':cfg.get('tun_mtu'),'health_port':cfg.get('health_port')})
    save(ident,cfg.get('mode','server'),public)
    return {'ok':True,'id':ident,'kind':'pango','transport':'pango','mode':cfg.get('mode'),
            'pango_type':cfg.get('pango_type'),'pango_transport':cfg.get('pango_transport'),
            'tun_local':cfg.get('tun_local'),'tun_remote':cfg.get('tun_remote')}

def allocation_snapshot(server_id,servers,include_l2tp=False,include_network_profiles=False):
    if server_id!='local':return server_remote(servers[server_id],{'op':'allocation-snapshot','include_l2tp':include_l2tp,'include_network_profiles':include_network_profiles})
    items=rows();snapshot={'items':items,'network':network_snapshot()}
    if include_network_profiles:
        snapshot['network_profiles']=[]
        listed=privileged({'op':'profile','group':'network','id':'inventory','action':'list'})
        if listed.get('error') or not isinstance(listed.get('items'),list):raise RuntimeError('Could not safely inspect saved network profiles on the local server.')
        for profile_id in listed.get('items',[]):
            result=privileged({'op':'profile','group':'network','id':profile_id,'action':'read'})
            if result.get('error'):raise RuntimeError('Could not safely inspect saved network profiles on the local server.')
            config=result.get('config')
            if not config:raise RuntimeError('A network profile changed during allocation; retry after it finishes.')
            snapshot['network_profiles'].append({'profile_id':profile_id,**{key:config[key] for key in ('kind','interface','vni','port','fou_port','inner_local','inner_peer','mesh_pool','ike_udp_port') if key in config}})
    if include_l2tp:
        snapshot['l2tp_profiles']=[]
        for item in items:
            metadata=item.get('metadata') or {};profile=metadata.get('native_profile')
            if metadata.get('transport')!='l2tpv3' or not profile:continue
            result=privileged({'op':'profile','group':'network','id':profile,'action':'read'})
            if not result.get('config'):raise RuntimeError(result.get('error','could not read managed L2TPv3 profile'))
            snapshot['l2tp_profiles'].append(result['config'])
    return snapshot

def available_udp_ports(server_id,ports,servers):
    """Ask the endpoint itself which candidate UDP ports can be bound now."""
    ports=sorted({int(port) for port in ports})
    if any(not 1024<=port<=65535 for port in ports):return set()
    if server_id!='local':
        code='import json,socket,sys; d=json.load(sys.stdin); ports=d["ports"]; available=[]\nfor p in ports:\n s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)\n try:\n  s.bind(("0.0.0.0",int(p))); available.append(int(p))\n except OSError:\n  pass\n finally:\n  s.close()\nprint(json.dumps({"available":available}))'
        command='runuser -u tunnelmgr -- /usr/bin/python3 -c '+shlex.quote(code)
        result=subprocess.run(ssh_argv(servers[server_id])+[command],input=json.dumps({'ports':ports}),capture_output=True,text=True,timeout=30)
        if result.returncode:
            raise RuntimeError('The central server could not verify UDP port availability on '+server_id+'. '+(result.stderr or result.stdout).strip()[-400:])
        try:available=json.loads(result.stdout).get('available')
        except (ValueError,AttributeError):available=None
        if not isinstance(available,list) or any(not isinstance(port,int) for port in available) or not set(available)<=set(ports):
            raise RuntimeError('The central server received an invalid UDP port check from '+server_id+'.')
        return set(available)
    available=set()
    for port in ports:
        probe=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)
        try:
            probe.bind(('0.0.0.0',port));available.add(port)
        except OSError:pass
        finally:probe.close()
    return available

def native_profile_config(server_id,ident,servers):
    if server_id=='local':
        item=find(ident)
        if not item:raise ValueError('native tunnel is missing on local server')
        profile=item.get('metadata',{}).get('native_profile')
        result=privileged({'op':'profile','group':'network','id':profile,'action':'read'}) if profile else {}
    else:
        result=server_remote(servers[server_id],{'op':'native-config','id':ident})
    config=result.get('config') if isinstance(result,dict) else None
    if not config:raise ValueError('could not read native tunnel config on '+server_id)
    return config

def allocate_pair_interface(snapshots,prefix='tn'):
    interfaces=set()
    for snapshot in snapshots:
        network=snapshot.get('network') or {}
        interfaces.update(str(name) for name in network.get('interfaces',[]))
        for item in snapshot.get('items',[]):
            metadata=item.get('metadata') or {}
            name=metadata.get('tun_name') or metadata.get('interface')
            if name:interfaces.add(str(name))
        for profile in snapshot.get('network_profiles',[]):
            name=profile.get('interface')
            if name:interfaces.add(str(name))
    for _ in range(128):
        candidate=prefix+secrets.token_hex(6)
        if len(candidate)<=15 and candidate not in interfaces:return candidate
    raise RuntimeError('Could not allocate a free tunnel interface name on both servers.')

def allocate_pair_resources(snapshots,prefix='tn'):
    networks=set()
    for snapshot in snapshots:
        network=snapshot.get('network') or {}
        for value in network.get('networks',[]):
            try:
                item=ipaddress.ip_network(value,strict=False)
                if item.version==4:networks.add(item)
            except ValueError:continue
        for item in snapshot.get('items',[]):
            metadata=item.get('metadata') or {}
            for field in ('tun_local','tun_remote'):
                value=metadata.get(field)
                if not value:continue
                try:
                    iface=ipaddress.ip_interface(value)
                    if iface.version==4:networks.add(iface.network)
                except ValueError:continue
        for profile in snapshot.get('network_profiles',[]):
            if profile.get('profile_id')=='rmesh-routes' and profile.get('mesh_pool'):
                try:networks.add(ipaddress.IPv4Network(profile['mesh_pool'],strict=True))
                except (ipaddress.AddressValueError,ipaddress.NetmaskValueError,TypeError):
                    raise RuntimeError('The active Mesh address pool is invalid; refusing to allocate a tunnel address.')
            for field in ('inner_local','inner_peer'):
                value=profile.get(field)
                if not value:continue
                try:
                    iface=ipaddress.ip_interface(value)
                    if iface.version==4:networks.add(iface.network)
                except ValueError:continue
    interface=allocate_pair_interface(snapshots,prefix)
    # Keep all tunnel transit subnets outside 10/8. Routed Mesh owns its own
    # dedicated 10.x pool, and sharing its parent private block makes the
    # allocation boundary easy to violate when a Mesh pool changes.
    pools=tuple(ipaddress.IPv4Network(value) for value in ('172.30.0.0/15','192.168.240.0/20'))
    subnet=None
    for _ in range(1024):
        pool=secrets.choice(pools);slots=int(pool.num_addresses)//4
        address=int(pool.network_address)+secrets.randbelow(slots)*4
        candidate=ipaddress.IPv4Network((address,30))
        if not any(candidate.overlaps(used) for used in networks):
            subnet=candidate;break
    if subnet is None:raise RuntimeError('No conflict-free private /30 subnet is available on the selected servers.')
    local=str(subnet.network_address+1)+'/'+str(subnet.prefixlen)
    peer=str(subnet.network_address+2)+'/'+str(subnet.prefixlen)
    return interface,local,peer

def allocate_isatap_values(snapshots):
    used=set()
    for snapshot in snapshots:
        for value in (snapshot.get('network') or {}).get('ipv6_networks',[]):
            try:used.add(ipaddress.IPv6Network(value,strict=False))
            except (ipaddress.AddressValueError,ipaddress.NetmaskValueError,TypeError):continue
        for item in snapshot.get('items',[]):
            metadata=item.get('metadata') or {}
            for field in ('tun_local','tun_remote'):
                value=metadata.get(field)
                if not value:continue
                try:
                    iface=ipaddress.ip_interface(value)
                    if iface.version==6:used.add(iface.network)
                except (ValueError,TypeError):continue
        for profile in snapshot.get('network_profiles',[]):
            for field in ('inner_local','inner_peer'):
                value=profile.get(field)
                if not value:continue
                try:
                    iface=ipaddress.ip_interface(value)
                    if iface.version==6:used.add(iface.network)
                except (ValueError,TypeError):continue
    for _ in range(256):
        candidate=ipaddress.IPv6Network(f"fd{secrets.token_hex(1)}:{secrets.token_hex(2)}:{secrets.token_hex(2)}::/64")
        if not any(candidate.overlaps(network) for network in used):
            return str(candidate.network_address+1)+'/64',str(candidate.network_address+2)+'/64'
    raise RuntimeError('Could not allocate a conflict-free private IPv6 /64 for the ISATAP pair.')

def allocate_fou_port(snapshots,kind,preferred):
    """Pick one UDP port free for the FoU protocol on both pair endpoints."""
    protocols={'gre-fou':47,'ipip-fou':4,'sit-fou':41}
    protocol=protocols[kind];preferred=int(preferred)
    for snapshot in snapshots:
        network=snapshot.get('network') or {}
        if network.get('udp_inventory_ok') is not True or network.get('fou_inventory_ok') is not True:
            raise RuntimeError('Could not safely inspect UDP/FoU ports on both servers; FoU port allocation was stopped.')
    def available(port):
        for snapshot in snapshots:
            network=snapshot.get('network') or {};listeners=network.get('fou_listeners') or []
            matching=[int(item['ipproto']) for item in listeners if int(item['port'])==port]
            if any(other!=protocol for other in matching):return False
            if port in set(map(int,network.get('udp_ports',[]))) and protocol not in matching:return False
            for profile in snapshot.get('network_profiles',[]):
                used_kind=profile.get('kind');used_port=profile.get('fou_port')
                if used_port in (None,''):continue
                try:used_port=int(used_port)
                except (TypeError,ValueError):continue
                if used_port==port and used_kind in protocols and protocols[used_kind]!=protocol:return False
        return True
    seen=set()
    for port in (preferred,*range(5555,65536)):
        if port in seen:continue
        seen.add(port)
        if available(port):return port
    raise RuntimeError('Could not allocate a free FoU UDP port on both tunnel servers.')

def validate_mesh_pool_exclusive(snapshots,network,label='Tunnel network'):
    """Reject tunnel address spaces inside an active routed Mesh pool."""
    network=ipaddress.ip_network(network,strict=False)
    if network.version!=4:return
    checked=set()
    for snapshot in snapshots:
        for profile in snapshot.get('network_profiles',[]):
            if profile.get('profile_id')!='rmesh-routes' or not profile.get('mesh_pool'):continue
            try:pool=ipaddress.IPv4Network(profile['mesh_pool'],strict=True)
            except (ipaddress.AddressValueError,ipaddress.NetmaskValueError,TypeError):
                raise RuntimeError('The active Mesh address pool is invalid; refusing to create or update a tunnel.')
            if str(pool) in checked:continue
            checked.add(str(pool))
            if network.overlaps(pool):
                raise ValueError(f'{label} {network} overlaps the reserved Mesh address pool {pool}; choose a different tunnel subnet.')

def allocate_backhaul_health_port(snapshot):
    network=snapshot.get('network') or {}
    if not network.get('tcp_inventory_ok'):raise RuntimeError('Could not inspect TCP listeners for a safe Backhaul health port.')
    used=set(int(port) for port in network.get('tcp_ports',[]))
    for item in snapshot.get('items',[]):
        meta=item.get('metadata') or {}
        if (meta.get('manager')=='Backhaul' and meta.get('carrier')=='tun') or (meta.get('manager')=='Pango' and meta.get('pango_type')=='tun'):used.add(int(meta.get('health_port') or 19080))
    for port in range(19080,20080):
        if port not in used:return port
    raise RuntimeError('No free Backhaul health port is available on the server.')

def allocate_vxlan_values(snapshots):
    """Pick one VNI and UDP destination port unused on both VXLAN/Geneve peers."""
    used_vni=set()
    used_ports=[]
    for snapshot in snapshots:
        network=snapshot.get('network') or {}
        if not network.get('udp_inventory_ok'):
            raise RuntimeError('Could not inspect UDP ports on both servers; automatic VXLAN/Geneve port allocation was stopped.')
        ports=set(int(port) for port in network.get('udp_ports',[]))
        for profile in snapshot.get('network_profiles',[]):
            if profile.get('kind') not in ('vxlan','geneve'):continue
            try:used_vni.add(int(profile.get('vni')))
            except (TypeError,ValueError):pass
            try:ports.add(int(profile.get('port') or (4789 if profile.get('kind')=='vxlan' else 6081)))
            except (TypeError,ValueError):pass
        used_ports.append(ports)
    vni=None
    # Randomize the starting point while checking every candidate once at most.
    start=secrets.randbelow(16777215)+1
    for offset in range(16777215):
        candidate=(start+offset-1)%16777215+1
        if candidate not in used_vni:
            vni=candidate;break
    if vni is None:raise RuntimeError('No unused VXLAN/Geneve VNI is available on the selected servers.')
    common=set.intersection(*(set(range(20000,65536))-ports for ports in used_ports))
    if 4789 not in used_ports[0] and 4789 not in used_ports[1]:
        port=4789
    elif common:
        # Prefer ports outside each host's ephemeral range when possible.
        safe=common
        for snapshot in snapshots:
            low,high=(snapshot.get('network') or {}).get('udp_ephemeral_range',[32768,60999])
            outside={value for value in safe if not int(low)<=value<=int(high)}
            if outside:safe=outside
        port=min(safe)
    else:raise RuntimeError('No UDP destination port is free on both selected servers.')
    return vni,port

def allocate_l2tp_values(snapshots,encap='udp',port_check=None):
    used_tunnel_ids=set();used_session_ids=set();used_ports=[]
    for snapshot in snapshots:
        network=snapshot.get('network') or {}
        if encap=='udp':
            if not network.get('udp_inventory_ok'):raise RuntimeError('Could not safely inspect UDP ports on both servers; L2TPv3 UDP allocation was stopped.')
            used_ports.append(set(int(port) for port in network.get('udp_ports',[])))
        for config in snapshot.get('l2tp_profiles',[]):
            for field in ('tunnel_id','peer_tunnel_id'):
                try:used_tunnel_ids.add(int(config[field]))
                except (KeyError,TypeError,ValueError):continue
            for field in ('session_id','peer_session_id'):
                try:used_session_ids.add(int(config[field]))
                except (KeyError,TypeError,ValueError):continue
            if encap=='udp':
                for field in ('udp_sport','udp_dport'):
                    try:used_ports[-1].add(int(config[field]))
                    except (KeyError,TypeError,ValueError):continue
    def unique_pair(used):
        pair=[]
        for _ in range(2):
            value=None
            for _ in range(256):
                candidate=secrets.randbelow(4294967295)+1
                if candidate not in used:
                    value=candidate;used.add(candidate);pair.append(candidate);break
            if value is None:raise RuntimeError('Could not allocate unused L2TPv3 identifiers.')
        return pair
    tunnel_a,tunnel_b=unique_pair(used_tunnel_ids);session_a,session_b=unique_pair(used_session_ids)
    if encap!='udp':return tunnel_a,tunnel_b,session_a,session_b,None,None
    def free_port(used,network,endpoint):
        low,high=network.get('udp_ephemeral_range',[32768,60999])
        preferred=[port for port in range(1024,65536) if port not in used and not int(low)<=port<=int(high)]
        fallback=[port for port in range(1024,65536) if port not in used]
        candidates=preferred or fallback
        # Randomly sample batches and ask the central allocator to bind-probe
        # them on the target endpoint, avoiding a new SSH connection per port.
        while candidates:
            batch=[candidates.pop(secrets.randbelow(len(candidates))) for _ in range(min(64,len(candidates)))]
            available=set(batch) if port_check is None else port_check(endpoint,batch)
            if available:
                value=secrets.choice(tuple(available));used.add(value);return value
        raise RuntimeError('The central server could not find and verify a free L2TPv3 UDP port on '+endpoint+'.')
    port_a=free_port(used_ports[0],snapshots[0].get('network') or {},0)
    port_b=free_port(used_ports[1],snapshots[1].get('network') or {},1)
    return tunnel_a,tunnel_b,session_a,session_b,port_a,port_b

def create_backhaul_pair(data, *, expected_servers=None, provision_token=False):
    ident=data.get('id');ids=data.get('servers');configs=data.get('configs')
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid tunnel ID')
    if not isinstance(ids,list) or len(ids)!=2 or len(set(ids))!=2 or not isinstance(configs,dict) or set(configs)!=set(ids):raise ValueError('two endpoint configurations required')
    servers={s['id']:s for s in server_rows()}
    if expected_servers is not None and (set(expected_servers)!=set(ids) or
            any(servers.get(sid)!=server for sid,server in expected_servers.items())):
        raise ValueError('Registered tunnel endpoints changed')
    if any(sid!='local' and sid not in servers for sid in ids):raise ValueError('unknown managed server')
    with NATIVE_PAIR_LOCK:
        snapshots=[allocation_snapshot(sid,servers,include_network_profiles=True) for sid in ids]
        if any(item.get('id')==ident for snap in snapshots for item in snap.get('items',[])):raise ValueError('tunnel ID already exists')
        cfgs={sid:dict(configs[sid],id=ident,transport='backhaul') for sid in ids}
        a,b=[cfgs[sid] for sid in ids]
        if any(cfg.get('carrier')!='tun' for cfg in (a,b)):raise ValueError('IP tunnel pair requires TUN')
        if a.get('encapsulation','tcp')!=b.get('encapsulation','tcp') or a.get('tun_carrier','tcp')!=b.get('tun_carrier','tcp'):raise ValueError('peer carriers must match')
        if {a.get('mode'),b.get('mode')}!={'server','client'}:raise ValueError('one server and one client required')
        interface,local,peer=allocate_pair_resources(snapshots,prefix='bh')
        a.update(tun_name=interface,tun_local=local,tun_remote=peer,health_port=allocate_backhaul_health_port(snapshots[0]))
        b.update(tun_name=interface,tun_local=peer,tun_remote=local,health_port=allocate_backhaul_health_port(snapshots[1]))
        def call(sid,op):
            if sid=='local':
                if op=='validate':return validate_tunnel_config(cfgs[sid])
                if op=='create':return create_instance(cfgs[sid])
                return remove_tunnel_endpoint(ident,delete_secret=True)
            payload={'op':op,'id':ident,'data':cfgs[sid]} if op!='delete' else {'op':'operate','id':ident,'action':'delete'}
            result=server_remote(servers[sid],payload)
            if result.get('ok') is False:raise RuntimeError(result.get('error') or result.get('output') or 'endpoint operation failed')
            return result
        attempted=[]
        created_secrets=[]
        def manage_secret(sid,action,secret=None):
            data={'op':'secret','id':ident,'action':action,'kind':'token'}
            if secret is not None:data['value']=secret
            answer=privileged(data) if sid=='local' else server_remote(servers[sid],data)
            if answer.get('ok') is not True:raise RuntimeError('Could not manage Backhaul token')
        try:
            if provision_token:
                if expected_servers is None or any(sid=='local' for sid in ids):
                    raise ValueError('Provisioning requires two bound endpoint registrations')
                listener=next(sid for sid in ids if cfgs[sid]['mode']=='server')
                client=next(sid for sid in ids if sid!=listener)
                address=str(ipaddress.IPv4Address(servers[listener]['host']))
                listener_snapshot=snapshots[ids.index(listener)]
                port=_allocate_pango_listen_port(listener,listener_snapshot,servers,udp=False,
                                                  exclude=(cfgs[listener]['health_port'],))
                cfgs[listener]['listen']=f'{address}:{port}'
                cfgs[client]['peer']=f'{address}:{port}'
                secret=secrets.token_urlsafe(32)
                for sid in ids:
                    cfgs[sid].update(secret_file=f'/etc/backhaul/secrets/{ident}.token',secret_managed=True)
                    manage_secret(sid,'create',secret)
                    created_secrets.append(sid)
            for sid in ids:call(sid,'validate')
            for sid in sorted(ids,key=lambda sid:cfgs[sid]['mode']=='client'):
                attempted.append(sid);call(sid,'create')
        except Exception as error:
            failures=[]
            for sid in reversed(attempted):
                try:
                    current=(find(ident) if sid=='local' else next((item for item in server_remote(servers[sid],{'op':'list'}).get('items',[]) if item.get('id')==ident),None))
                    if current:call(sid,'delete')
                except Exception as cleanup:failures.append(sid+': '+str(cleanup))
            if provision_token:
                for sid in reversed(created_secrets):
                    # An uncertain rollback must not remove a token an endpoint may be using.
                    if any(failure.startswith(sid+':') for failure in failures):continue
                    try:manage_secret(sid,'delete')
                    except Exception:failures.append(sid+': Backhaul secret cleanup uncertain')
            if failures:raise RuntimeError(str(error)+'; cleanup failed: '+'; '.join(failures)) from error
            raise
        return {'id':ident,'configs':cfgs}

def _pango_endpoint_call(server_id,servers,ident,action,config=None,replace=False):
    if server_id=='local':
        return privileged({'op':'pango','id':ident,'action':action,'config':config,'replace':bool(replace)})
    payload={'op':'pango','id':ident,'action':action,'replace':bool(replace)}
    if config is not None:payload['config']=config
    return server_remote(servers[server_id],payload)

def create_pango_pair(data, *, expected_servers=None):
    ident=data.get('id');a_id=data.get('server_a');b_id=data.get('server_b')
    action=data.get('action','create');kind=data.get('pango_type');transport=data.get('pango_transport')
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid Pango tunnel ID')
    if not isinstance(a_id,str) or not isinstance(b_id,str) or a_id==b_id:raise ValueError('choose two different Pango endpoints')
    if action not in ('create','update'):raise ValueError('unsupported Pango pair action')
    if kind not in ('tun','no-tun') or transport not in pango_engine.TRANSPORTS:raise ValueError('unsupported Pango tunnel type/transport')
    if (kind=='tun')!=(transport in pango_engine.TUN_TYPES):raise ValueError('Pango tunnel type and transport do not match')
    servers={row['id']:row for row in server_rows()}
    if expected_servers is not None and (set(expected_servers)!=set((a_id,b_id)) or
            any(servers.get(sid)!=server for sid,server in expected_servers.items())):
        raise ValueError('Registered tunnel endpoints changed')
    if any(sid!='local' and sid not in servers for sid in (a_id,b_id)):raise ValueError('both Pango endpoints must be managed')
    direction=data.get('direction','direct')
    if direction not in ('direct','reverse','dualway'):raise ValueError('invalid Pango tunnel direction')
    if direction=='dualway' and (kind!='tun' or transport not in ('tcp','udp')):raise ValueError('Pango dualway is available only for TUN/TCP or TUN/UDP')
    hosts={a_id:data.get('host_a'),b_id:data.get('host_b')}
    for sid,host in hosts.items():
        if transport=='ipx':
            hosts[sid]=str(ipaddress.IPv4Address(host or ''))
        elif not isinstance(host,str) or not host or len(host)>253:raise ValueError('Pango peer host is required for both endpoints')
    with NATIVE_PAIR_LOCK:
        snapshots={sid:allocation_snapshot(sid,servers,include_network_profiles=True) for sid in (a_id,b_id)}
        existing={sid:next((item for item in snapshots[sid].get('items',[]) if item.get('id')==ident),None) for sid in (a_id,b_id)}
        if action=='create' and any(existing.values()):raise ValueError('tunnel ID already exists on a Pango endpoint')
        if action=='update' and not all(existing.values()):raise ValueError('Pango tunnel must exist on both endpoints before it can be updated')
        cfgs={}
        interface=local_ip=peer_ip=None
        if kind=='tun' and action=='create':
            interface,local_ip,peer_ip=allocate_pair_resources([snapshots[a_id],snapshots[b_id]],prefix='pg')
        elif kind=='tun':
            meta_a=(existing[a_id].get('metadata') or {});meta_b=(existing[b_id].get('metadata') or {})
            interface=meta_a.get('tun_name') or meta_b.get('tun_name')
            local_ip=meta_a.get('tun_local');peer_ip=meta_a.get('tun_remote')
            if not interface or not local_ip or not peer_ip or meta_b.get('tun_local')!=peer_ip or meta_b.get('tun_remote')!=local_ip:
                raise ValueError('saved Pango TUN endpoints do not have a consistent address pair')
        psk=data.get('psk')
        if psk is not None and (not isinstance(psk,str) or len(psk)<16 or len(psk)>4096):raise ValueError('Pango PSK must contain 16..4096 characters')
        if not psk and action=='create':psk=secrets.token_urlsafe(32)
        base={key:value for key,value in data.items() if key in (
            'pango_type','pango_transport','pool','tun_mtu','tuning_profile','workers','stream_window','auto_tuning','algorithm',
            'ipx_profile','interface','icmp_type','icmp_code','ws_path','xhttp_path','sni',
            'tls_fingerprint','l4_header','l4_direction','forward_ports','license_key','reach_mode',
            'cdn_domain','edge_ip','xhttp_cdn','sni_spoof_names','sni_spoof_ttl','sni_spoof_strict',
            'ws_host','xhttp_host')}
        if action=='update':base.pop('license_key',None)
        if isinstance(base.get('forward_ports'),str):base['forward_ports']=[item.strip() for item in base['forward_ports'].split(',') if item.strip()]
        role_a,role_b=(('client','server') if direction=='direct' else ('server','client'))
        if direction=='dualway':role_a=role_b='dualway'
        endpoints=((a_id,b_id,role_a,hosts[a_id],hosts[b_id],local_ip,peer_ip),
                   (b_id,a_id,role_b,hosts[b_id],hosts[a_id],peer_ip,local_ip))
        if action=='create':
            health_ports={sid:_allocate_pango_health_port(sid,snapshots[sid],servers,tun=kind=='tun') for sid in (a_id,b_id)}
        else:
            health_ports={sid:(existing[sid].get('metadata') or {}).get('health_port') for sid in (a_id,b_id)}
        listen_ports={}
        peer_port=None
        if transport!='ipx':
            udp_listener=kind=='tun' and transport in ('udp','dns')
            if direction=='dualway':
                for sid,requested_key in ((a_id,'listen_port_a'),(b_id,'listen_port_b')):
                    requested=data.get(requested_key) or data.get('listen_port')
                    old_meta=(existing[sid].get('metadata') or {}) if action=='update' else {}
                    old_port=old_meta.get('listen_port')
                    listen_ports[sid]=_allocate_pango_listen_port(
                        sid,snapshots[sid],servers,udp=udp_listener,requested=requested,
                        current=old_port,exclude=(health_ports[sid],))
            else:
                listener_id=b_id if direction=='direct' else a_id
                old_meta=(existing[listener_id].get('metadata') or {}) if action=='update' else {}
                listener_port=_allocate_pango_listen_port(
                    listener_id,snapshots[listener_id],servers,udp=udp_listener,
                    requested=data.get('listen_port'),current=old_meta.get('listen_port'),
                    exclude=(health_ports[listener_id],))
                listen_ports[listener_id]=listener_port
                peer_port=_valid_port(data.get('peer_port') or listener_port,'Pango peer port')
        for sid,peer_sid,role,outer_local,outer_peer,own_ip,other_ip in endpoints:
            endpoint_options=dict(base)
            if role!='server':endpoint_options.pop('forward_ports',None)
            if kind=='no-tun':
                outer_peer=pango_engine.peer_target({**base,'pango_type':kind,'mode':role},outer_peer)
            cfg={**endpoint_options,'id':ident,'transport':'pango','mode':role,'pango_type':kind,'pango_transport':transport,
                 'health_port':health_ports[sid],'pool':int(data.get('pool',2)),'psk':psk}
            if data.get('license_key') and data.get('license_server',a_id)==sid:cfg['license_key']=data['license_key']
            if role=='server':cfg['listen_port']=listen_ports[sid]
            elif role=='client':cfg.update(peer=outer_peer,peer_port=peer_port)
            else:cfg.update(peer=outer_peer,listen_port=listen_ports[sid],
                            peer_port=listen_ports[peer_sid])
            if kind=='tun':
                cfg.update(tun_name=interface,tun_local=own_ip,tun_remote=other_ip,
                           tun_mtu=int(data.get('tun_mtu',1400)))
                if transport=='ipx':cfg.update(local_ip=outer_local,peer_ip=outer_peer,
                    ipx_profile=data.get('ipx_profile','icmp'),interface=data.get('outer_interface',''))
            if transport in ('tls','wss','xhttps') and not cfg.get('sni'):cfg['sni']='www.cloudflare.com'
            if kind=='no-tun' and role=='server' and not cfg.get('forward_ports'):
                raise ValueError('Pango no-TUN modes require at least one core forward port')
            cfgs[sid]=cfg
        if action=='update':
            for sid in (a_id,b_id):
                previous=(existing[sid].get('metadata') or {})
                old_type=previous.get('pango_type')
                if old_type!=kind:raise ValueError('changing Pango between TUN and no-TUN requires deleting and recreating the pair')
                if kind=='tun':
                    cfgs[sid]['tun_name']=previous.get('tun_name') or interface
                    cfgs[sid]['tun_local']=previous.get('tun_local') or cfgs[sid]['tun_local']
                    cfgs[sid]['tun_remote']=previous.get('tun_remote') or cfgs[sid]['tun_remote']
                if previous.get('health_port'):cfgs[sid]['health_port']=previous['health_port']
        for sid in (a_id,b_id):
            valid=_pango_endpoint_call(sid,servers,ident,'validate',cfgs[sid],replace=action=='update')
            if not valid.get('ok'):raise RuntimeError(valid.get('error') or f'Pango validation failed on {sid}')
        done=[]
        try:
            for sid in sorted((a_id,b_id),key=lambda endpoint:cfgs[endpoint]['mode']=='client'):
                result=_pango_endpoint_call(sid,servers,ident,'create',cfgs[sid],replace=action=='update')
                if not result.get('ok'):raise RuntimeError(result.get('error') or f'Pango create failed on {sid}')
                done.append(sid)
                safe_cfg={key:value for key,value in cfgs[sid].items() if key not in ('psk','license_key')}
                if sid=='local':save(ident,cfgs[sid]['mode'],{'manager':'Pango','transport':'pango',**safe_cfg})
        except Exception as error:
            rollback=[]
            if action=='create':
                for sid in reversed(done):
                    try:_pango_endpoint_call(sid,servers,ident,'delete')
                    except Exception as failure:rollback.append(f'{sid}: {failure}')
            else:
                for sid in reversed(done):
                    try:
                        previous=dict((existing[sid].get('metadata') or {}),id=ident,transport='pango')
                        _pango_endpoint_call(sid,servers,ident,'create',previous,replace=True)
                    except Exception as failure:rollback.append(f'{sid}: {failure}')
            if rollback:raise RuntimeError(str(error)+'; Pango rollback failed: '+'; '.join(rollback)) from error
            raise
        return {'ok':True,'id':ident,'transport':'pango','pango_type':kind,'pango_transport':transport,
                'servers':[a_id,b_id],'configs':{sid:{key:value for key,value in cfg.items() if key not in ('psk','license_key')} for sid,cfg in cfgs.items()},'updated':action=='update'}

def _valid_port(value,label):
    if type(value) is not int or not 1<=value<=65535:raise ValueError(label+' must be 1..65535')
    return value

def _allocate_pango_health_port(server_id,snapshot,servers,*,tun):
    network=snapshot.get('network') or {}
    if not network.get('tcp_inventory_ok'):raise RuntimeError('Could not inspect TCP listeners for a safe Pango health port.')
    used=set(int(value) for value in network.get('tcp_ports',[]))
    for item in snapshot.get('items',[]):
        meta=item.get('metadata') or {}
        if (meta.get('manager')=='Backhaul' and meta.get('carrier')=='tun') or meta.get('manager')=='Pango':
            try:used.add(int(meta.get('health_port') or 0))
            except (TypeError,ValueError):pass
    bounds=range(19080,20080) if tun else range(20080,21080)
    candidates=[port for port in bounds if port not in used]
    for offset in range(0,len(candidates),256):
        available=_available_pango_ports(server_id,candidates[offset:offset+256],servers,udp=False)
        if available:return min(available)
    raise RuntimeError('No free Pango health port is available on the server.')

def _available_pango_ports(server_id,ports,servers,udp):
    ports=sorted({int(port) for port in ports})
    if server_id!='local':
        code='import json,socket,sys;d=json.load(sys.stdin);kind=socket.SOCK_DGRAM if d["udp"] else socket.SOCK_STREAM;available=[]\nfor p in d["ports"]:\n s=socket.socket(socket.AF_INET,kind)\n try:s.bind(("0.0.0.0",int(p)));available.append(int(p))\n except OSError:pass\n finally:s.close()\nprint(json.dumps({"available":available}))'
        command='runuser -u tunnelmgr -- /usr/bin/python3 -c '+shlex.quote(code)
        result=subprocess.run(ssh_argv(servers[server_id])+[command],input=json.dumps({'ports':ports,'udp':bool(udp)}),capture_output=True,text=True,timeout=30)
        if result.returncode:raise RuntimeError('Could not verify Pango listen port availability on '+server_id+'. '+(result.stderr or result.stdout).strip()[-400:])
        try:available=json.loads(result.stdout).get('available')
        except (ValueError,AttributeError):available=None
        if not isinstance(available,list) or any(type(port) is not int for port in available) or not set(available)<=set(ports):
            raise RuntimeError('Received an invalid Pango port check from '+server_id+'.')
        return set(available)
    kind=socket.SOCK_DGRAM if udp else socket.SOCK_STREAM
    available=set()
    for port in ports:
        probe=socket.socket(socket.AF_INET,kind)
        try:probe.bind(('0.0.0.0',port));available.add(port)
        except OSError:pass
        finally:probe.close()
    return available

def _allocate_pango_listen_port(server_id,snapshot,servers,*,udp,requested=None,current=None,exclude=()):
    network=snapshot.get('network') or {}
    inventory_key='udp_inventory_ok' if udp else 'tcp_inventory_ok'
    ports_key='udp_ports' if udp else 'tcp_ports'
    if not network.get(inventory_key):raise RuntimeError('Could not inspect '+('UDP' if udp else 'TCP')+' ports for safe Pango listener allocation on '+server_id+'.')
    used=set(int(port) for port in network.get(ports_key,[]))
    used.update(int(port) for port in exclude if port)
    if current:
        current=_valid_port(current,'saved Pango listen port')
    if requested:
        requested=_valid_port(requested,'Pango listen port')
        if requested==current:return requested
        if requested in used:raise ValueError(f'Pango listen port {requested} is already in use on {server_id}.')
        if requested not in _available_pango_ports(server_id,[requested],servers,udp):
            raise ValueError(f'Pango listen port {requested} cannot be bound on {server_id}.')
        return requested
    if current:
        return current
    candidates=[port for port in range(22000,32768) if port not in used]
    if not candidates:raise RuntimeError('No free Pango listener port is available in the automatic allocation range on '+server_id+'.')
    for offset in range(0,len(candidates),256):
        available=_available_pango_ports(server_id,candidates[offset:offset+256],servers,udp)
        if available:return min(available)
    raise RuntimeError('No bindable Pango listener port was found on '+server_id+'.')

def create_native_pair(data, *, expected_servers=None, allocate_sit_fou=False):
    ident=data.get('id');kind=data.get('transport');a_id=data.get('server_a');b_id=data.get('server_b');action=data.get('action','create')
    if not isinstance(ident,str) or not ID.fullmatch(ident) or len(ident)>41:raise ValueError('invalid native tunnel ID')
    if not isinstance(a_id,str) or not isinstance(b_id,str) or a_id==b_id:raise ValueError('choose two different servers')
    allowed={'gre','gretap','geneve','vxlan','ipip','sit-6to4','sit-isatap','gre-fou','ipip-fou','sit-fou','l2tpv3','ipsec-ikev2','ipsec-esp-udp','esp'}
    if kind not in allowed:raise ValueError('unsupported native tunnel transport')
    if action not in ('create','update'):raise ValueError('unsupported native tunnel pair action')
    servers={item['id']:item for item in server_rows()}
    if expected_servers is not None and (set(expected_servers)!={a_id,b_id} or
            any(servers.get(sid)!=server for sid,server in expected_servers.items())):
        raise ValueError('Registered tunnel endpoints changed')
    if a_id!='local' and a_id not in servers:raise ValueError('server A is not managed')
    if b_id!='local' and b_id not in servers:raise ValueError('server B is not managed')
    config_a=data.get('config_a');config_b=data.get('config_b')
    if not isinstance(config_a,dict) or not isinstance(config_b,dict):raise ValueError('both native tunnel endpoint configs are required')
    if config_a.get('id')!=ident or config_b.get('id')!=ident or config_a.get('transport')!=kind or config_b.get('transport')!=kind:
        raise ValueError('native tunnel endpoint configs do not match the requested tunnel')
    with NATIVE_PAIR_LOCK:
        snapshots={sid:allocation_snapshot(sid,servers,include_l2tp=kind=='l2tpv3',include_network_profiles=True) for sid in (a_id,b_id)}
        existing={sid:next((item for item in snapshot.get('items',[]) if item.get('id')==ident),None) for sid,snapshot in snapshots.items()}
        if action=='create':
            for sid,item in existing.items():
                if item:raise ValueError('tunnel ID already exists on '+sid)
            if any(profile.get('profile_id')=='native-'+ident for snapshot in snapshots.values() for profile in snapshot.get('network_profiles',[])):
                raise ValueError('A saved network profile already uses this tunnel ID; remove or reconcile it before creating another.')
        else:
            if not all(existing.values()):raise ValueError('tunnel must exist on both selected servers before it can be updated')
            if any(not (item.get('metadata') or {}).get('native_profile') for item in existing.values()):
                raise ValueError('only native tunnel pairs can be updated through this action')
        previous={}
        if action=='update':
            previous={sid:{'id':ident,'transport':kind,'mode':existing[sid].get('mode','server'),**native_profile_config(sid,ident,servers)} for sid in (a_id,b_id)}
        config_a=dict(config_a);config_b=dict(config_b)
        for cfg in (config_a,config_b):
            cfg.pop('ike_udp_port',None);cfg.pop('ike_creation_id',None)
        if kind=='ipsec-ikev2' and action=='update':
            for sid,cfg in ((a_id,config_a),(b_id,config_b)):
                if 'ike_udp_port' in previous[sid]:cfg['ike_udp_port']=previous[sid]['ike_udp_port']
        address_kinds={'gre','gretap','ipip','gre-fou','ipip-fou','l2tpv3','ipsec-ikev2','ipsec-esp-udp','esp','geneve','vxlan'}
        if action=='create':
            interface,local,peer=allocate_pair_resources([snapshots[a_id],snapshots[b_id]])
            config_a['interface']=interface;config_b['interface']=interface
            if kind in address_kinds:
                config_a['inner_local']=local;config_a['inner_peer']=peer
                config_b['inner_local']=peer;config_b['inner_peer']=local
            if kind=='sit-isatap' or (kind=='sit-fou' and allocate_sit_fou):
                local,peer=allocate_isatap_values([snapshots[a_id],snapshots[b_id]])
                config_a['inner_local']=local;config_a['inner_peer']=peer
                config_b['inner_local']=peer;config_b['inner_peer']=local
            if kind in ('gre-fou','ipip-fou','sit-fou'):
                fou_port=allocate_fou_port([snapshots[a_id],snapshots[b_id]],kind,config_a.get('fou_port'))
                config_a['fou_port']=config_b['fou_port']=fou_port
            if kind in ('geneve','vxlan'):
                vni,port=allocate_vxlan_values([snapshots[a_id],snapshots[b_id]])
                config_a['vni']=config_b['vni']=vni
                config_a['port']=config_b['port']=port
        else:
            # Recreate the devices, keeping their saved identity/addresses unless
            # the edit explicitly changes them. Forwarding rules reference them.
            for sid,cfg in ((a_id,config_a),(b_id,config_b)):
                cfg['interface']=cfg.get('interface') or previous[sid]['interface']
                if kind in address_kinds:
                    for field in ('inner_local','inner_peer'):cfg[field]=cfg.get(field) or previous[sid].get(field)
                if kind=='sit-isatap':
                    for field in ('inner_local','inner_peer'):cfg[field]=cfg.get(field) or previous[sid].get(field)
                if kind in ('geneve','vxlan'):
                    for field in ('vni','port'):cfg[field]=cfg.get(field) or previous[sid].get(field)
            interface=config_a['interface']
        if kind in address_kinds:
            for sid,cfg in ((a_id,config_a),(b_id,config_b)):
                value=cfg.get('inner_local')
                if value:validate_mesh_pool_exclusive([snapshots[sid]],ipaddress.ip_interface(value).network,f'{kind} subnet')
        if kind in ('ipsec-ikev2','ipsec-esp-udp'):
            configured_psks={cfg.get('psk') for cfg in (config_a,config_b) if cfg.get('psk')}
            if len(configured_psks)>1:raise ValueError('Both IPsec peers must use the same shared PSK.')
            psk=next(iter(configured_psks),None)
            if not psk and action=='update':
                psk=next((previous[sid].get('psk') for sid in (a_id,b_id) if previous[sid].get('psk')),None)
            if not psk:psk=secrets.token_urlsafe(48)
            config_a['psk']=config_b['psk']=psk
            for cfg in (config_a,config_b):
                outer_local=str(cfg.get('outer_local',''));outer_peer=str(cfg.get('outer_peer',''))
                # Outer-IP identities are ambiguous when several IKE tunnels
                # connect the same pair of servers.  strongSwan may select a
                # different connection's CHILD_SA selectors and answer
                # TS_UNACCEPTABLE.  Scope default identities to this tunnel;
                # retain explicitly customized identities.
                if not cfg.get('local_id') or cfg.get('local_id')==outer_local:
                    cfg['local_id']=f'{ident}@{outer_local}'
                if not cfg.get('remote_id') or cfg.get('remote_id')==outer_peer:
                    cfg['remote_id']=f'{ident}@{outer_peer}'
            if config_a['local_id']!=config_b['remote_id'] or config_a['remote_id']!=config_b['local_id']:
                raise ValueError('IPsec peer IKE identities must be inverse on the two tunnel endpoints.')
        if kind=='l2tpv3':
            encap=config_a.get('encap') or config_b.get('encap') or 'udp'
            if encap not in ('udp','ip'):raise ValueError('L2TPv3 encapsulation must be udp or ip.')
            if config_b.get('encap') and config_b['encap']!=encap:raise ValueError('Both L2TPv3 peers must use the same encapsulation.')
            config_a['encap']=config_b['encap']=encap
            if action=='create':
                tunnel_a,tunnel_b,session_a,session_b,port_a,port_b=allocate_l2tp_values(
                    [snapshots[a_id],snapshots[b_id]],encap,
                    lambda endpoint,ports:available_udp_ports((a_id,b_id)[endpoint],ports,servers))
                config_a.update({'tunnel_id':tunnel_a,'peer_tunnel_id':tunnel_b,'session_id':session_a,'peer_session_id':session_b})
                config_b.update({'tunnel_id':tunnel_b,'peer_tunnel_id':tunnel_a,'session_id':session_b,'peer_session_id':session_a})
                if encap=='udp':
                    config_a.update({'udp_sport':port_a,'udp_dport':port_b})
                    config_b.update({'udp_sport':port_b,'udp_dport':port_a})
            else:
                for field in ('tunnel_id','peer_tunnel_id','session_id','peer_session_id','udp_sport','udp_dport'):
                    if config_a.get(field) in (None,'') and previous[a_id].get(field) is not None:config_a[field]=previous[a_id][field]
                    if config_b.get(field) in (None,'') and previous[b_id].get(field) is not None:config_b[field]=previous[b_id][field]
        endpoints=((a_id,config_a),(b_id,config_b))
        if kind in ('ipsec-ikev2','ipsec-esp-udp'):
            # Install the responder's swanctl connection before the initiator
            # sends its first IKE_SA_INIT.  Otherwise the responder can reject
            # that packet with NO_PROPOSAL_CHOSEN because no matching IKE
            # config has been loaded yet.
            roles={config_a.get('role'),config_b.get('role')}
            if roles!={'client','server'}:
                raise ValueError('IPsec peers must have one client and one server role.')
            endpoints=tuple(sorted(endpoints,key=lambda endpoint:endpoint[1].get('role')=='client'))
        if action=='update':
            result=rebuild_tunnel_pair(ident,[a_id,b_id],dict(endpoints),'update')
            result.update(transport=kind,action='update',interface=interface,
                          inner_local=config_a.get('inner_local'),inner_peer=config_a.get('inner_peer'),
                          vni=config_a.get('vni'),port=config_a.get('port'))
            if kind=='l2tpv3' and config_a.get('encap')=='udp':result['udp_ports']=[config_a['udp_sport'],config_a['udp_dport']]
            return result
        def ike_check(sid, op):
            if sid=='local':
                capability=op=='ike-capability'
                return privileged({'op':'profile','group':'network','id':'ike-capability' if capability else 'native-'+ident,'action':op})
            return server_remote(servers[sid],{'op':op,'id':ident})

        random_ike=kind=='ipsec-ikev2'
        excluded={p['ike_udp_port'] for snap in snapshots.values()
                  for p in snap.get('network_profiles',[]) if type(p.get('ike_udp_port')) is int}
        if random_ike:
            from ike_port_allocation import select_common_port
            for sid,_ in endpoints:
                reply=ike_check(sid,'ike-capability')
                if reply.get('isolated_ike_version')!=1:
                    raise RuntimeError(f"Isolated IKEv2 is not ready on {sid}: {reply.get('error') or 'update Tunnel Manager on that endpoint first'}")
        for _ in range(8 if random_ike else 1):
            if random_ike:
                port=select_common_port((a_id,b_id),excluded,lambda sid,ps:available_udp_ports(sid,ps,servers))
                owner=secrets.token_hex(16)
                for _,cfg in endpoints:cfg.update(ike_udp_port=port,ike_creation_id=owner)
            attempted=[]
            try:
                for sid,config in endpoints:
                    attempted.append(sid)
                    if sid=='local':create_native(config)
                    else:server_remote(servers[sid],{'op':'create','data':config})
                if random_ike:
                    for sid,_ in endpoints:
                        if not ike_check(sid,'ike-verify').get('ok'):
                            raise RuntimeError(f'AvaMesh IKEv2 data path did not pass verification on {sid}')
                break
            except Exception as error:
                cleanup_failed=[]
                for sid in reversed(attempted):
                    try:
                        if random_ike:
                            if sid=='local':rollback_ike_creation(ident,owner)
                            else:server_remote(servers[sid],{'op':'ike-rollback','id':ident,'owner':owner})
                        elif sid=='local':remove_tunnel_endpoint(ident)
                        else:server_remote(servers[sid],{'op':'operate','id':ident,'action':'delete'})
                    except Exception:cleanup_failed.append(sid)
                if cleanup_failed:
                    raise RuntimeError('Pair could not be rolled back on '+', '.join(cleanup_failed)) from error
                if not random_ike or 'AVAMESH_IKE_PORT_BUSY' not in str(error):raise
                excluded.add(port)
        else:
            raise RuntimeError('IKEv2 ports changed before the isolated listeners could claim them.')
    result={'ok':True,'id':ident,'transport':kind,'servers':[a_id,b_id],'action':action,
            'interface':interface,'inner_local':config_a.get('inner_local'),
            'inner_peer':config_a.get('inner_peer'),'vni':config_a.get('vni'),'port':config_a.get('port'),'fou_port':config_a.get('fou_port')}
    if kind=='ipsec-ikev2':result['ike_udp_port']=port
    if kind=='l2tpv3' and config_a.get('encap')=='udp':result['udp_ports']=[config_a['udp_sport'],config_a['udp_dport']]
    return result

def create_wireguard_pair(data, *, expected_servers=None):
    """Create both WireGuard peers; private keys stay inside the server-to-server workflow."""
    ident=data.get("id")
    if not isinstance(ident,str) or not ID.fullmatch(ident) or len(ident)>41:raise ValueError("invalid tunnel id")
    a_id=data.get("server_a");b_id=data.get("server_b")
    if not isinstance(a_id,str) or not isinstance(b_id,str) or a_id==b_id:raise ValueError("choose two different servers")
    servers={s["id"]:s for s in server_rows()}
    if expected_servers is not None and (set(expected_servers)!=set((a_id,b_id)) or
            any(servers.get(sid)!=server for sid,server in expected_servers.items())):
        raise ValueError('Registered tunnel endpoints changed')
    if a_id!="local" and a_id not in servers:raise ValueError("server A is not managed")
    if b_id!="local" and b_id not in servers:raise ValueError("server B is not managed")
    hosts={"local":data.get("host_a") if a_id=="local" else data.get("host_b"),a_id:data.get("host_a"),b_id:data.get("host_b")}
    try:
        ipaddress.ip_address(hosts[a_id]);ipaddress.ip_address(hosts[b_id])
        local=ipaddress.ip_interface(data.get("inner_local",""));peer=ipaddress.ip_interface(data.get("inner_peer",""))
    except ValueError as exc:raise ValueError("WireGuard needs valid public endpoint and inner IP addresses") from exc
    if local.version!=peer.version or local.ip==peer.ip or local.network!=peer.network:raise ValueError("peer IPs must be distinct addresses in the same subnet")
    existing={};snapshots={};allocated_interface=None
    for sid in (a_id,b_id):
        snapshots[sid]=allocation_snapshot(sid,servers,include_network_profiles=True)
        items=snapshots[sid].get("items",[])
        existing[sid]=items
        for item in items:
            if data.get("action")=="update" and item.get("id")==ident:continue
            meta=item.get("metadata",{})
            for field in ("tun_local","tun_remote"):
                old=meta.get(field)
                if old and ipaddress.ip_interface(old).ip in (local.ip,peer.ip):raise ValueError(f"WireGuard address already belongs to tunnel {item['id']} on {sid}")
    validate_mesh_pool_exclusive(list(snapshots.values()),local.network,"WireGuard subnet")
    port=data.get("port",51820)
    if type(port) is not int or not 1<=port<=65535:raise ValueError("WireGuard UDP port must be 1..65535")
    mtu=data.get("mtu",1400)
    if type(mtu) is not int or not 576<=mtu<=9000:raise ValueError("MTU must be 576..9000")
    exists_a=any(x.get("id")==ident for x in existing[a_id]);exists_b=any(x.get("id")==ident for x in existing[b_id])
    if data.get("action")=="update":
        if not exists_a or not exists_b:raise ValueError("both WireGuard peers must exist before editing")
        old={a_id:(tunnel_config(ident) if a_id=="local" else server_remote(servers[a_id],{"op":"config","id":ident})),
             b_id:(tunnel_config(ident) if b_id=="local" else server_remote(servers[b_id],{"op":"config","id":ident}))}
        interface_a=old[a_id].get("interface")
        interface_b=old[b_id].get("interface")
        if not interface_a or not interface_b:raise ValueError("WireGuard peers have no saved tunnel interface")
        base={k:v for k,v in data.items() if k in ("mtu","keepalive")}
        config_a={**old[a_id],"id":ident,"transport":"wireguard","mode":"peer","interface":interface_a,"outer_peer":hosts[b_id],"inner_local":str(local),"inner_peer":str(peer),"listen_port":port,"endpoint_port":port,**base}
        config_b={**old[b_id],"id":ident,"transport":"wireguard","mode":"peer","interface":interface_b,"outer_peer":hosts[a_id],"inner_local":str(peer),"inner_peer":str(local),"listen_port":port,"endpoint_port":port,**base}
        result=rebuild_tunnel_pair(ident,[a_id,b_id],{a_id:config_a,b_id:config_b},'update')
        return {**result,'transport':'wireguard','updated':True,'udp_port':port}
    if exists_a or exists_b:raise ValueError("tunnel id already exists on one of the selected servers")
    allocated_interface=allocate_pair_interface([snapshots[a_id],snapshots[b_id]],prefix="wg")
    wg=shutil.which("wg")
    if not wg:raise RuntimeError("wireguard-tools must be installed on the panel server")
    def output(*args):
        result=subprocess.run([wg,*args],capture_output=True,text=True,check=True,timeout=5)
        return result.stdout.strip()
    priv_a,priv_b=output("genkey"),output("genkey")
    pub_a=subprocess.run([wg,"pubkey"],input=priv_a+"\n",capture_output=True,text=True,check=True,timeout=5).stdout.strip()
    pub_b=subprocess.run([wg,"pubkey"],input=priv_b+"\n",capture_output=True,text=True,check=True,timeout=5).stdout.strip()
    psk=output("genpsk")
    base={k:v for k,v in data.items() if k in ("mtu","keepalive")}
    config_a={"id":ident,"transport":"wireguard","mode":"peer","interface":allocated_interface,"outer_peer":hosts[b_id],"inner_local":str(local),"inner_peer":str(peer),"private_key":priv_a,"peer_public_key":pub_b,"preshared_key":psk,"listen_port":port,"endpoint_port":port,**base}
    config_b={"id":ident,"transport":"wireguard","mode":"peer","interface":allocated_interface,"outer_peer":hosts[a_id],"inner_local":str(peer),"inner_peer":str(local),"private_key":priv_b,"peer_public_key":pub_a,"preshared_key":psk,"listen_port":port,"endpoint_port":port,**base}
    endpoints=[(a_id,config_a),(b_id,config_b)]
    created=[]
    try:
        for sid,cfg in endpoints:
            if sid=="local":create_native(cfg)
            else:server_remote(servers[sid],{"op":"create","data":cfg})
            created.append(sid)
    except Exception:
        for sid in reversed(created):
            try:
                if sid=="local":
                    privileged({"op":"profile","group":"network","id":"native-"+ident,"action":"delete"})
                    with db() as c:c.execute("DELETE FROM tunnels WHERE id=?",(ident,))
                else:server_remote(servers[sid],{"op":"operate","id":ident,"action":"delete"})
            except Exception:pass
        raise
    return {"ok":True,"id":ident,"transport":"wireguard","servers":[a_id,b_id],"inner_local":str(local),"inner_peer":str(peer),"udp_port":port,"note":"Allow the selected UDP port in both host and provider firewalls."}

def create_openvpn_pair(data, *, expected_servers=None):
    """Create a TLS-authenticated OpenVPN P2P pair with controller-generated CA material."""
    ident=data.get("id");a_id=data.get("server_a");b_id=data.get("server_b")
    if not isinstance(ident,str) or not ID.fullmatch(ident) or len(ident)>41:raise ValueError("invalid tunnel id")
    if not isinstance(a_id,str) or not isinstance(b_id,str) or a_id==b_id:raise ValueError("choose two different servers")
    servers={s["id"]:s for s in server_rows()}
    if expected_servers is not None and (set(expected_servers)!=set((a_id,b_id)) or
            any(servers.get(sid)!=server for sid,server in expected_servers.items())):
        raise ValueError('Registered tunnel endpoints changed')
    if a_id!="local" and a_id not in servers:raise ValueError("server A is not managed")
    if b_id!="local" and b_id not in servers:raise ValueError("server B is not managed")
    host_a=data.get("host_a","").strip("[]");host_b=data.get("host_b","").strip("[]")
    try:
        ipaddress.IPv4Address(host_a);ipaddress.IPv4Address(host_b)
        local=ipaddress.IPv4Interface(data.get("inner_local",""));peer=ipaddress.IPv4Interface(data.get("inner_peer",""))
    except ValueError as exc:raise ValueError("OpenVPN requires IPv4 public endpoints and inner addresses") from exc
    if host_a==host_b:raise ValueError("OpenVPN endpoints must use two different public addresses")
    if local.network!=peer.network or local.ip==peer.ip or not local.network.is_private:raise ValueError("OpenVPN peer addresses must be distinct hosts in one private subnet")
    port=data.get("port",1194);mtu=data.get("mtu",1400)
    if type(port) is not int or not 1<=port<=65535:raise ValueError("OpenVPN UDP port must be 1..65535")
    if type(mtu) is not int or not 576<=mtu<=9000:raise ValueError("MTU must be 576..9000")
    existing={};snapshots={}
    for sid in (a_id,b_id):
        snapshots[sid]=allocation_snapshot(sid,servers,include_network_profiles=True)
        existing[sid]=snapshots[sid].get("items",[])
    exists_a=any(x.get("id")==ident for x in existing[a_id]);exists_b=any(x.get("id")==ident for x in existing[b_id])
    updating=data.get("action")=="update"
    if updating and not (exists_a and exists_b):raise ValueError("both OpenVPN peers must exist before editing")
    if not updating and (exists_a or exists_b):raise ValueError("tunnel id already exists on one selected server")
    validate_mesh_pool_exclusive(list(snapshots.values()),local.network,"OpenVPN subnet")
    for sid in (a_id,b_id):
        for item in existing[sid]:
            if item.get("id")==ident:continue
            meta=item.get("metadata",{})
            for field in ("tun_local","tun_remote"):
                value=meta.get(field)
                if value:
                    try:used=ipaddress.ip_interface(value).ip
                    except ValueError:continue
                    if used in (local.ip,peer.ip):raise ValueError(f"OpenVPN address already belongs to tunnel {item['id']} on {sid}")
    direction=data.get("direction","direct")
    role_a="client" if direction=="direct" else "server";role_b="server" if role_a=="client" else "client"
    if updating:
        old={a_id:(tunnel_config(ident) if a_id=="local" else server_remote(servers[a_id],{"op":"config","id":ident})),
             b_id:(tunnel_config(ident) if b_id=="local" else server_remote(servers[b_id],{"op":"config","id":ident}))}
        role_material={role:{"cert":cfg.get("cert"),"private_key_pem":cfg.get("private_key_pem"),"common_name":cfg.get("common_name",f"tm-{ident}-{role}")} for role in ("server","client") for cfg in old.values() if cfg.get("role")==role}
        if set(role_material)!={"server","client"}:raise ValueError("both OpenVPN roles must be present to edit the pair")
        common={"ca_cert":next(iter(old.values())).get("ca_cert"),"mtu":mtu,"port":port}
    else:
        openssl=shutil.which("openssl")
        if not openssl:raise RuntimeError("openssl is required to create OpenVPN certificates")
        with tempfile.TemporaryDirectory(prefix="tunnelmgr-openvpn-") as tmp:
            directory=pathlib.Path(tmp);ca_key=directory/"ca.key";ca_cert=directory/"ca.crt"
            def run(*args):subprocess.run([openssl,*map(str,args)],capture_output=True,text=True,check=True,timeout=45)
            run("req","-x509","-newkey","rsa:2048","-nodes","-keyout",ca_key,"-out",ca_cert,"-days","3650","-subj",f"/CN=TunnelMgr-{ident}-CA")
            materials={"ca_cert":ca_cert.read_text()}
            for role,host,usage in (("server",host_a if role_a=="server" else host_b,"serverAuth"),("client",host_a if role_a=="client" else host_b,"clientAuth")):
                cn=f"tm-{ident}-{role}";keyfile=directory/(role+".key");reqfile=directory/(role+".csr");certfile=directory/(role+".crt");ext=directory/(role+".ext")
                ext.write_text(f"basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage={usage}\nsubjectAltName=IP:{host}\n")
                run("req","-new","-newkey","rsa:2048","-nodes","-keyout",keyfile,"-out",reqfile,"-subj",f"/CN={cn}")
                run("x509","-req","-in",reqfile,"-CA",ca_cert,"-CAkey",ca_key,"-CAcreateserial","-out",certfile,"-days","1825","-sha256","-extfile",ext)
                materials[role+"_cert"]=certfile.read_text();materials[role+"_key"]=keyfile.read_text();materials[role+"_cn"]=cn
        role_material={"server":{"cert":materials["server_cert"],"private_key_pem":materials["server_key"],"common_name":materials["server_cn"]},
                       "client":{"cert":materials["client_cert"],"private_key_pem":materials["client_key"],"common_name":materials["client_cn"]}}
        common={"ca_cert":materials["ca_cert"],"mtu":mtu,"port":port}
    def endpoint(sid,role,local_ip,peer_ip,outer_local,outer_peer,interface,peer_role):
        own=role_material[role];remote=role_material[peer_role]
        return {"id":ident,"transport":"openvpn","mode":role,"kind":"openvpn","interface":interface,"role":role,"common_name":own["common_name"],
                "outer_local":outer_local,"outer_peer":outer_peer,"inner_local":str(local_ip),"inner_peer":str(peer_ip),
                "peer_common_name":remote["common_name"],
                "port":port,"mtu":mtu,"ca_cert":common["ca_cert"],"cert":own["cert"],"private_key_pem":own["private_key_pem"]}
    cfg_a=endpoint(a_id,role_a,local,peer,host_a,host_b,data.get("interface","tun0"),role_b)
    cfg_b=endpoint(b_id,role_b,peer,local,host_b,host_a,data.get("peer_interface","tun1"),role_a)
    if updating:
        result=rebuild_tunnel_pair(ident,[a_id,b_id],{a_id:cfg_a,b_id:cfg_b},'update')
        return {**result,'transport':'openvpn','udp_port':port,'updated':True}
    actions=[(a_id,cfg_a),(b_id,cfg_b)];done=[]
    for sid,cfg in actions:
        if sid=="local":validate_tunnel_config(cfg)
        else:server_remote(servers[sid],{"op":"validate","data":cfg})
    try:
        for sid,cfg in actions:
            if updating:
                if sid=="local":update_tunnel(cfg)
                else:server_remote(servers[sid],{"op":"update","data":cfg})
            else:
                if sid=="local":create_native(cfg)
                else:server_remote(servers[sid],{"op":"create","data":cfg})
            done.append(sid)
    except Exception as create_error:
        cleanup_errors=[]
        for sid in reversed(done):
            try:
                if updating:
                    if sid=="local":update_tunnel(old[sid])
                    else:server_remote(servers[sid],{"op":"update","data":old[sid]})
                elif sid=="local":
                    privileged({"op":"profile","group":"network","id":"native-"+ident,"action":"delete"})
                    with db() as c:c.execute("DELETE FROM tunnels WHERE id=?",(ident,))
                else:server_remote(servers[sid],{"op":"operate","id":ident,"action":"delete"})
            except Exception as cleanup_error:
                cleanup_errors.append(f"{sid}: {cleanup_error}")
        if cleanup_errors:
            raise RuntimeError(f"{create_error}; OpenVPN rollback incomplete: {'; '.join(cleanup_errors)}") from create_error
        raise
    return {"ok":True,"id":ident,"transport":"openvpn","servers":[a_id,b_id],"udp_port":port,"updated":updating}

def create_openconnect_pair(data):
    """Create an ocserv/OpenConnect site link with a deterministic /31 lease."""
    ident=data.get("id");a_id=data.get("server_a");b_id=data.get("server_b")
    if not isinstance(ident,str) or not ID.fullmatch(ident) or len(ident)>41:raise ValueError("invalid tunnel id")
    if not isinstance(a_id,str) or not isinstance(b_id,str) or a_id==b_id:raise ValueError("choose two different servers")
    servers={s["id"]:s for s in server_rows()}
    if a_id!="local" and a_id not in servers:raise ValueError("server A is not managed")
    if b_id!="local" and b_id not in servers:raise ValueError("server B is not managed")
    host_a=data.get("host_a","").strip("[]");host_b=data.get("host_b","").strip("[]")
    try:
        ipaddress.IPv4Address(host_a);ipaddress.IPv4Address(host_b)
        local=ipaddress.IPv4Interface(data.get("inner_local",""));peer=ipaddress.IPv4Interface(data.get("inner_peer",""))
    except ValueError as exc:raise ValueError("OpenConnect requires IPv4 public endpoints and inner addresses") from exc
    if host_a==host_b:raise ValueError("OpenConnect endpoints must use two different public addresses")
    if local.network!=peer.network or local.ip==peer.ip:
        raise ValueError("OpenConnect requires two distinct addresses in one private subnet")
    if local.network.prefixlen==31:allowed={local.network.network_address,local.network.broadcast_address}
    elif local.network.prefixlen==30:allowed={local.network.network_address+1,local.network.network_address+2}
    else:raise ValueError("OpenConnect supports a single-client /30 pool (or /31 on newer ocserv versions)")
    if {local.ip,peer.ip}!=allowed:raise ValueError("OpenConnect addresses must be the two point-to-point hosts of the pool")
    if not local.network.network_address.is_private:raise ValueError("OpenConnect pool must be private")
    port=data.get("port",443);mtu=data.get("mtu",1350)
    if type(port) is not int or not 1<=port<=65535:raise ValueError("OpenConnect TCP/UDP port must be 1..65535")
    if type(mtu) is not int or not 576<=mtu<=9000:raise ValueError("MTU must be 576..9000")
    existing={};snapshots={}
    for sid in (a_id,b_id):
        snapshots[sid]=allocation_snapshot(sid,servers,include_network_profiles=True)
        existing[sid]=snapshots[sid].get("items",[])
    exists_a=any(x.get("id")==ident for x in existing[a_id]);exists_b=any(x.get("id")==ident for x in existing[b_id])
    updating=data.get("action")=="update"
    if updating and not (exists_a and exists_b):raise ValueError("both OpenConnect peers must exist before editing")
    if not updating and (exists_a or exists_b):raise ValueError("tunnel id already exists on one selected server")
    validate_mesh_pool_exclusive(list(snapshots.values()),local.network,"OpenConnect pool")
    for sid in (a_id,b_id):
        for item in existing[sid]:
            if item.get("id")==ident:continue
            for field in ("tun_local","tun_remote"):
                value=item.get("metadata",{}).get(field)
                if value:
                    try:used=ipaddress.ip_interface(value).ip
                    except ValueError:continue
                    if used in (local.ip,peer.ip):raise ValueError(f"OpenConnect address already belongs to tunnel {item['id']} on {sid}")
    direction=data.get("direction","direct")
    if direction not in ("direct","reverse"):raise ValueError("direction must be direct or reverse")
    role_a="client" if direction=="direct" else "server";role_b="server" if role_a=="client" else "client"
    if updating:
        old={a_id:(tunnel_config(ident) if a_id=="local" else server_remote(servers[a_id],{"op":"config","id":ident})),
             b_id:(tunnel_config(ident) if b_id=="local" else server_remote(servers[b_id],{"op":"config","id":ident}))}
        roles={cfg.get("role"):cfg for cfg in old.values()}
        if set(roles)!={"server","client"}:raise ValueError("both OpenConnect roles must be present to edit the pair")
        ca_cert=roles["server"].get("ca_cert")
        if not ca_cert:raise ValueError("OpenConnect CA certificate is missing")
        materials={r:{"cert":cfg.get("cert"),"private_key_pem":cfg.get("private_key_pem"),"common_name":cfg.get("common_name")} for r,cfg in roles.items()}
    else:
        openssl=shutil.which("openssl")
        if not openssl:raise RuntimeError("openssl is required to create OpenConnect certificates")
        with tempfile.TemporaryDirectory(prefix="tunnelmgr-openconnect-") as tmp:
            directory=pathlib.Path(tmp);ca_key=directory/"ca.key";ca_cert_path=directory/"ca.crt"
            def run(*args):subprocess.run([openssl,*map(str,args)],capture_output=True,text=True,check=True,timeout=45)
            run("req","-x509","-newkey","rsa:2048","-nodes","-keyout",ca_key,"-out",ca_cert_path,"-days","3650","-subj",f"/CN=TunnelMgr-{ident}-CA")
            ca_cert=ca_cert_path.read_text();materials={}
            for role,host,usage in (("server",host_a if role_a=="server" else host_b,"serverAuth"),("client",host_a if role_a=="client" else host_b,"clientAuth")):
                cn=f"tm-{ident}-{role}";keyfile=directory/(role+".key");reqfile=directory/(role+".csr");certfile=directory/(role+".crt");ext=directory/(role+".ext")
                ext.write_text(f"basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage={usage}\nsubjectAltName=IP:{host}\n")
                run("req","-new","-newkey","rsa:2048","-nodes","-keyout",keyfile,"-out",reqfile,"-subj",f"/CN={cn}")
                run("x509","-req","-in",reqfile,"-CA",ca_cert_path,"-CAkey",ca_key,"-CAcreateserial","-out",certfile,"-days","1825","-sha256","-extfile",ext)
                materials[role]={"cert":certfile.read_text(),"private_key_pem":keyfile.read_text(),"common_name":cn}
    network=local.network
    if network.prefixlen==31:server_ip=str(network.network_address);client_ip=str(network.broadcast_address)
    else:server_ip=str(network.network_address+1);client_ip=str(network.network_address+2)
    def endpoint(role,outer_local,outer_peer,interface):
        own=materials[role];other=materials["client" if role=="server" else "server"]
        ilocal,ipeer=(server_ip,client_ip) if role=="server" else (client_ip,server_ip)
        return {"id":ident,"transport":"openconnect","mode":role,"interface":interface,"role":role,"outer_local":outer_local,"outer_peer":outer_peer,
                "inner_local":ilocal+f"/{network.prefixlen}","inner_peer":ipeer+f"/{network.prefixlen}","port":port,"mtu":mtu,"ca_cert":ca_cert,
                "cert":own["cert"],"private_key_pem":own["private_key_pem"],"common_name":own["common_name"],"peer_common_name":other["common_name"]}
    cfg_a=endpoint(role_a,host_a,host_b,data.get("interface","oc0"));cfg_b=endpoint(role_b,host_b,host_a,data.get("peer_interface","oc1"))
    actions=[(a_id,cfg_a),(b_id,cfg_b)];done=[]
    try:
        for sid,cfg in actions:
            if updating:
                if sid=="local":update_tunnel(cfg)
                else:server_remote(servers[sid],{"op":"update","data":cfg})
            elif sid=="local":create_native(cfg)
            else:server_remote(servers[sid],{"op":"create","data":cfg})
            done.append(sid)
    except Exception:
        for sid in reversed(done):
            try:
                if updating:
                    if sid=="local":update_tunnel(old[sid])
                    else:server_remote(servers[sid],{"op":"update","data":old[sid]})
                elif sid=="local":
                    privileged({"op":"profile","group":"network","id":"native-"+ident,"action":"delete"})
                    with db() as c:c.execute("DELETE FROM tunnels WHERE id=?",(ident,))
                else:server_remote(servers[sid],{"op":"operate","id":ident,"action":"delete"})
            except Exception:pass
        raise
    return {"ok":True,"id":ident,"transport":"openconnect","servers":[a_id,b_id],"pool":str(network),"tcp_udp_port":port,"updated":updating}

def tunnel_config(ident):
    item=find(ident)
    if not item:raise ValueError("unknown tunnel")
    meta=item["metadata"]
    if meta.get('manager')=='Pango':
        result=privileged({'op':'pango','id':ident,'action':'config'})
        if not result.get('ok') or not isinstance(result.get('config'),dict):raise RuntimeError(result.get('error','could not read Pango config'))
        return {'id':ident,'transport':'pango','mode':item['mode'],'manager':'Pango',**result['config']}
    profile=meta.get("native_profile")
    if profile:
        result=privileged({"op":"profile","group":"network","id":profile,"action":"read"})
        if not result.get("config"):raise RuntimeError(result.get("error","could not read tunnel profile"))
        return {"id":ident,"transport":result["config"].get("kind"),"mode":item["mode"],**result["config"]}
    secret_kind="psk" if meta.get("encapsulation")=="ipx" else "token"
    secret_file=meta.get('secret_file')
    if not secret_file:
        saved=privileged({'op':'backhaul-secret-path','id':ident})
        if not saved.get('ok'):raise RuntimeError(saved.get('error','Could not preserve the owned Backhaul secret'))
        secret_file=saved['secret_file']
    return {"id":ident,"transport":"backhaul","mode":item["mode"],**meta,"secret_file":secret_file,"secret_managed":meta.get("secret_managed",False)}

def normalize_rebuild_config(ident,data,previous):
    if not isinstance(data,dict) or data.get('id',ident)!=ident:raise ValueError('Tunnel configuration ID does not match')
    transport=data.get('transport') or data.get('kind') or previous.get('transport')
    if (transport=='backhaul')!=(previous.get('transport')=='backhaul'):
        raise ValueError('Changing between Backhaul and native tunnel types is not supported')
    if (transport=='pango')!=(previous.get('transport')=='pango'):
        raise ValueError('Changing between Pango and another tunnel engine is not supported')
    if transport=='pango':
        config={key:value for key,value in data.items() if key not in ('id','manager','secret_managed')}
        config.setdefault('mode',previous.get('mode','server'))
        for key in ('pango_type','pango_transport','tun_name','tun_local','tun_remote','health_port','listen_port','peer_port','peer','psk','license_key'):
            if not config.get(key) and previous.get(key):config[key]=previous[key]
        return {'id':ident,'transport':'pango',**config}
    if transport=='backhaul':
        allowed={'mode','listen','peer','tun_name','tun_local','tun_remote','tun_mtu','health_port','secret_file','carrier','tun_carrier','ports','pool','accept_udp','proxy_protocol','edge','source_bind','cert','key','ca','sni','encapsulation','ipx_profile','local_ip','peer_ip','interface','spoof_source','expected_peer_source'}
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

def remove_tunnel_endpoint(ident,delete_secret=False,*,for_rebuild=False):
    item=find(ident)
    if not item:return {'ok':True,'already_removed':True}
    metadata=item.get('metadata',{});profile=metadata.get('native_profile');request={'op':'pango','id':ident,'action':'delete'} if metadata.get('manager')=='Pango' else {'op':'profile','group':'network','id':profile,'action':'delete'} if profile else {'op':'delete','id':ident}
    if for_rebuild and metadata.get('manager')=='Backhaul':
        checked=privileged({'op':'reconcile-backhaul','id':ident})
        if not checked.get('ok'):raise RuntimeError(checked.get('error','Could not verify owned Backhaul config before removal'))
    if delete_secret and metadata.get('manager')=='Backhaul':
        secret_file=metadata.get('secret_file','');secret_kind='psk' if metadata.get('encapsulation')=='ipx' else 'token'
        if metadata.get('secret_managed') is True or secret_file==f'/etc/backhaul/secrets/{ident}.{secret_kind}':request['delete_secret_kind']=secret_kind
    result=privileged(request,timeout=150)
    if not result.get('ok'):raise RuntimeError(result.get('error') or result.get('output') or 'Tunnel cleanup failed')
    with db() as connection:connection.execute('DELETE FROM tunnels WHERE id=?',(ident,))
    return {'ok':True,'id':ident}

def rebuild_tunnel_pair(ident,server_ids=None,configs=None,operation='restart',*,previous_configs=None):
    import tunnel_lifecycle
    if server_ids is None:
        with MONITOR_LOCK:statuses=list(MONITOR_SERVERS)
        server_ids=(['local'] if find(ident) else [])+[s['id'] for s in statuses if s.get('id')!='local' and any(t.get('id')==ident for t in s.get('tunnels',[]))]
    return tunnel_lifecycle.rebuild(sys.modules[__name__],ident,server_ids,configs,operation,previous_configs=previous_configs)

def restart_ipsec_pair(ident):
    return rebuild_tunnel_pair(ident)

def update_tunnel(data):
    from tunnel_lifecycle import native_stop_unconfirmed
    ident=data.get('id') if isinstance(data,dict) else None
    if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid tunnel id')
    previous=tunnel_config(ident)
    config=normalize_rebuild_config(ident,data,previous)
    validate_tunnel_config(config)
    removed=False
    try:
        remove_tunnel_endpoint(ident,for_rebuild=True)
        removed=True
        return create_instance(config) if config['transport']=='backhaul' else create_native(config)
    except Exception as error:
        if not removed and native_stop_unconfirmed(error):raise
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

def pending_server_host_rewrites(server_id=None):
    with db() as c:
        if server_id:
            rows=c.execute("SELECT server_id,old_host,new_host,status,phase,error,attempts,updated_at FROM server_host_rewrites WHERE server_id=?",(server_id,)).fetchall()
        else:
            rows=c.execute("SELECT server_id,old_host,new_host,status,phase,error,attempts,updated_at FROM server_host_rewrites ORDER BY updated_at").fetchall()
    return [dict(row) for row in rows]

def _host_change_tunnel_jobs(old_host,new_host,servers,capture_previous=False,server_id=None):
    """Collect complete tunnel pairs whose outer endpoint uses the old host."""
    import tunnel_lifecycle
    pending_jobs={}
    pending_directory=BASE/'pending-tunnel-updates'
    if pending_directory.is_dir():
        for path in sorted(pending_directory.glob('*.json')):
            ident=path.stem
            if not ID.fullmatch(ident):continue
            state=tunnel_lifecycle.pending_update(sys.modules[__name__],ident)
            if not state:continue
            previous=state.get('previous',{});desired=state.get('desired',{});server_ids=state.get('servers',[])
            if (len(server_ids)!=2 or set(previous)!=set(server_ids) or set(desired)!=set(server_ids) or
                (server_id is not None and server_id not in server_ids)):continue
            matches=False;desired_after={}
            for sid in server_ids:
                before=previous.get(sid);after=desired.get(sid)
                if not isinstance(before,dict) or not isinstance(after,dict):continue
                _,changed=_rewrite_tunnel_host(before,old_host,new_host)
                desired_after[sid],_=_rewrite_tunnel_host(after,old_host,new_host)
                matches=matches or changed
            if matches:pending_jobs[ident]=(ident,sorted(server_ids),desired_after,previous)
    endpoints={}
    local_items=rows()
    for item in local_items:
        ident=item.get('id')
        if not ident or ident in pending_jobs:continue
        config=tunnel_config(ident)
        endpoints.setdefault(ident,{})['local']=config
    for sid,srv in servers.items():
        try:listing=server_remote(srv,{'op':'list'})
        except Exception:
            if any(sid in job[1] for job in pending_jobs.values()):continue
            raise
        if not isinstance(listing,dict) or not isinstance(listing.get('items'),list):
            if any(sid in job[1] for job in pending_jobs.values()):continue
            raise RuntimeError(f'فهرست تونل‌های سرور {sid} معتبر نیست')
        for item in listing['items']:
            ident=item.get('id') if isinstance(item,dict) else None
            if not ident or ident in pending_jobs:continue
            endpoints.setdefault(ident,{})[sid]=server_remote(srv,{'op':'config','id':ident})
    jobs=list(pending_jobs.values())
    for ident,configs in endpoints.items():
        if ident in pending_jobs or (server_id is not None and server_id not in configs):continue
        desired={};changed=False
        for sid,config in configs.items():
            patched,did=_rewrite_tunnel_host(config,old_host,new_host)
            desired[sid]=patched
            changed=changed or did
        if not changed:continue
        if len(configs)!=2:
            raise RuntimeError(f'دو سمت تونل {ident} برای بازسازی تغییر IP پیدا نشد')
        jobs.append((ident,sorted(configs),desired,configs if capture_previous else None))
    return jobs

def _verify_host_rewrite_pairs(jobs,servers):
    """Keep the host rewrite pending until changed fields exist on both endpoints."""
    for ident,server_ids,desired,previous in jobs:
        if not previous:continue  # Compatibility with pre-snapshot pending pair records.
        for sid in server_ids:
            inventory=rows() if sid=='local' else server_remote(servers[sid],{'op':'list'}).get('items')
            if not isinstance(inventory,list) or not any(item.get('id')==ident for item in inventory if isinstance(item,dict)):
                raise RuntimeError(f'Rebuilt tunnel {ident} is absent from fresh inventory on {sid}')
            actual=tunnel_config(ident) if sid=='local' else server_remote(servers[sid],{'op':'config','id':ident})
            if not isinstance(actual,dict):raise RuntimeError(f'Could not verify rebuilt tunnel {ident} on {sid}')
            for key,expected in desired[sid].items():
                if previous[sid].get(key)!=expected and actual.get(key)!=expected:
                    raise RuntimeError(f'Rebuilt tunnel {ident} has an unexpected {key} value on {sid}')

def _refresh_host_forward_peer_addresses(jobs,servers,rule_ids=None,forward_targets=None):
    """Follow changed internal peer IPs only for snapshotted tunnel backends."""
    rules=forward_rows()
    candidates={}
    for ident,server_ids,_desired,configs in jobs:
        for sid in server_ids:
            config=(configs or {}).get(sid) or {}
            value=config.get('tun_remote') or config.get('inner_peer')
            if not value:continue
            try:old=str(ipaddress.ip_interface(value).ip)
            except ValueError:raise RuntimeError('Invalid saved tunnel peer address for '+ident)
            if any(rule.get('server_id','local')==sid and (rule_ids is None or rule['id'] in rule_ids)
                   and any(backend.get('target_type','tunnel')=='tunnel' and backend.get('tunnel_id')==ident
                           and backend.get('track_peer_ip') is not False and backend.get('address')==old
                           and (forward_targets is None or (rule['id'],sid,ident,old) in forward_targets)
                           for backend in rule.get('backends',[])) for rule in rules):
                candidates[(sid,ident)]=old
    if not candidates:return {'updated_rules':0,'updated_backends':0,'listeners':0}
    current={}
    for sid,ident in candidates:
        inventory=rows() if sid=='local' else server_remote(servers[sid],{'op':'list'}).get('items')
        if not isinstance(inventory,list) or not any(item.get('id')==ident for item in inventory if isinstance(item,dict)):
            raise RuntimeError(f'Rebuilt tunnel {ident} is absent from fresh inventory on {sid}')
        config=tunnel_config(ident) if sid=='local' else server_remote(servers[sid],{'op':'config','id':ident})
        value=config.get('tun_remote') or config.get('inner_peer') if isinstance(config,dict) else None
        if not value:raise RuntimeError(f'Could not inspect fresh tunnel peer address on {sid}/{ident}')
        try:current[(sid,ident)]=str(ipaddress.ip_interface(value).ip)
        except ValueError:raise RuntimeError(f'Invalid fresh tunnel peer address on {sid}/{ident}')
    mapping={key:(old,current[key]) for key,old in candidates.items() if old!=current[key]}
    if not mapping:return {'updated_rules':0,'updated_backends':0,'listeners':0}
    with FORWARD_LOCK:
        grouped={}
        for rule in forward_rows():grouped.setdefault(rule.get('server_id','local'),[]).append(rule)
        changed_rules=0;changed_backends=0;changed_listeners=0
        for sid,rules in grouped.items():
            desired=[];updates=[]
            for rule in rules:
                backends=[];changed=False
                for backend in rule.get('backends',[]):
                    key=(sid,backend.get('tunnel_id'))
                    old_new=mapping.get(key)
                    if (backend.get('target_type','tunnel')=='tunnel' and old_new and
                        (rule_ids is None or rule['id'] in rule_ids) and
                        backend.get('track_peer_ip') is not False and backend.get('address')==old_new[0] and
                        (forward_targets is None or (rule['id'],sid,backend.get('tunnel_id'),old_new[0]) in forward_targets)):
                        backend={**backend,'address':old_new[1],'track_peer_ip':True}
                        changed=True;changed_backends+=1
                    backends.append(backend)
                updated={**rule,'backends':backends} if changed else rule
                desired.append(updated)
                if changed:updates.append(updated)
            if not updates:continue
            apply_forward_set(sid,desired,strict_rule_ids=[])
            try:
                with db() as c:
                    for rule in updates:c.execute('UPDATE port_forwards SET config=? WHERE id=?',(json.dumps(rule),rule['id']))
            except Exception as error:
                try:apply_forward_set(sid,rules,strict_rule_ids=[])
                except Exception as rollback:raise RuntimeError(f'HAProxy persistence and rollback failed on {sid}: {error}; {rollback}') from error
                raise
            changed_rules+=len(updates);changed_listeners+=1
        return {'updated_rules':changed_rules,'updated_backends':changed_backends,'listeners':changed_listeners}

def _host_rewrite_journal_path(server_id):
    if not isinstance(server_id,str) or not ID.fullmatch(server_id):raise ValueError('invalid server ID')
    return BASE/'server-host-rewrites'/(server_id+'.json')

def _write_host_rewrite_journal(server_id,state):
    directory=BASE/'server-host-rewrites'
    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    os.chmod(directory,0o700)
    with tempfile.NamedTemporaryFile('w',dir=directory,delete=False) as file:
        temporary=file.name
        try:
            os.fchmod(file.fileno(),0o600)
            json.dump(state,file,ensure_ascii=False,separators=(',',':'))
            file.flush();os.fsync(file.fileno())
            os.replace(temporary,_host_rewrite_journal_path(server_id))
            directory_fd=os.open(directory,os.O_RDONLY)
            try:os.fsync(directory_fd)
            finally:os.close(directory_fd)
        finally:
            if os.path.exists(temporary):os.unlink(temporary)

def _read_host_rewrite_journal(server_id,old_host,new_host):
    try:state=json.loads(_host_rewrite_journal_path(server_id).read_text())
    except (OSError,ValueError) as error:raise RuntimeError('Host rewrite snapshot is missing or invalid; inspect recovery data before retrying') from error
    if (not isinstance(state,dict) or state.get('server_id')!=server_id or
        state.get('old_host')!=old_host or state.get('new_host')!=new_host or
        not isinstance(state.get('jobs'),list) or not isinstance(state.get('forward_targets'),list)):
        raise RuntimeError('Host rewrite snapshot does not match the pending server change')
    pairs={}
    for item in state['jobs']:
        if (not isinstance(item,list) or len(item)!=4 or not isinstance(item[0],str) or
            not ID.fullmatch(item[0]) or not isinstance(item[1],list) or len(item[1])!=2 or
            len(set(item[1]))!=2 or server_id not in item[1] or
            not isinstance(item[2],dict) or set(item[2])!=set(item[1])):
            raise RuntimeError('Host rewrite snapshot contains an unrelated or invalid tunnel pair')
        pairs[item[0]]=set(item[1])
    for target in state['forward_targets']:
        if (not isinstance(target,list) or len(target)!=4 or
            not isinstance(target[0],str) or not isinstance(target[1],str) or
            target[1] not in pairs.get(target[2],set())):
            raise RuntimeError('Host rewrite snapshot contains an unrelated forward target')
    return state

def retry_server_host_rewrite(server_id):
    # The HTTP server handles requests on separate threads. Serialize retries for
    # one server so two clicks cannot rebuild the same tunnel pair concurrently.
    with SERVER_HOST_REWRITE_LOCKS_GUARD:
        lock=SERVER_HOST_REWRITE_LOCKS.setdefault(server_id,threading.RLock())
    with lock:
        return _retry_server_host_rewrite_locked(server_id)

def _retry_server_host_rewrite_locked(server_id):
    with db() as c:
        job=c.execute("SELECT server_id,old_host,new_host,attempts FROM server_host_rewrites WHERE server_id=?",(server_id,)).fetchone()
    # A previous request may have completed after its HTTP response was lost.
    # No pending row means its durable work finished; treating retry as complete
    # makes replay safe and gives the caller a useful reconciliation result.
    if not job:return {'ok':True,'server':server_id,'rewrite_state':'complete','phase':'complete','updated_pairs':0,'updated_endpoints':0,'updated_forwards':{'updated_rules':0,'updated_backends':0,'listeners':0},'recovered':True,'already_complete':True}
    old_host,new_host=job['old_host'],job['new_host']
    applied=0;jobs=[];forward_result={'updated_rules':0,'updated_backends':0,'listeners':0};phase='discovering';servers={s['id']:s for s in server_rows()}
    try:
        snapshot=_read_host_rewrite_journal(server_id,old_host,new_host)
        jobs=snapshot['jobs']
        phase='rewriting'
        for ident,server_ids,desired,previous in jobs:
            try:rebuild_tunnel_pair(ident,server_ids,desired,operation='update',previous_configs=previous)
            except Exception as error:raise RuntimeError(f'بازسازی جفت تونل {ident} ناموفق بود: {error}') from error
            applied+=1
        phase='rewriting_forwards'
        forward_targets={tuple(target) for target in snapshot.get('forward_targets',[])}
        rule_ids={target[0] for target in forward_targets}
        internal_result=_refresh_host_forward_peer_addresses(jobs,servers,rule_ids,forward_targets)
        external_result=rewrite_forward_host_backends(old_host,new_host,{job[0] for job in jobs},rule_ids,forward_targets)
        forward_result={key:internal_result[key]+external_result[key] for key in ('updated_rules','updated_backends','listeners')}
        phase='verifying'
        _verify_host_rewrite_pairs(jobs,servers)
        phase='mesh_reconcile'
        queue_mesh_reconcile('server-host-changed:'+server_id,urgent=True)
    except Exception as error:
        message=str(error)[:1200]
        with db() as c:c.execute("UPDATE server_host_rewrites SET status='pending',phase=?,error=?,attempts=attempts+1,updated_at=CURRENT_TIMESTAMP WHERE server_id=?",(phase,message,server_id))
        return {'ok':True,'server':server_id,'host':new_host,'rewrite_state':'pending','phase':phase,'updated_pairs':applied,'updated_endpoints':2*applied,'pending_pairs':max(0,len(jobs)-applied),'pending_endpoints':2*max(0,len(jobs)-applied),'updated_forwards':forward_result,'error':message,'attempts':job['attempts']+1}
    with db() as c:c.execute('DELETE FROM server_host_rewrites WHERE server_id=?',(server_id,))
    _host_rewrite_journal_path(server_id).unlink(missing_ok=True)
    return {'ok':True,'server':server_id,'host':new_host,'rewrite_state':'complete','phase':'complete','updated_pairs':applied,'updated_endpoints':2*applied,'updated_forwards':forward_result,'recovered':True}

def update_server_host(server_id,new_host,new_user=None,new_proxy_id=None,password="",new_location=None,auto_geoip=True,new_proxy_line_id=None):
    with SERVER_HOST_REWRITE_LOCKS_GUARD:
        lock=SERVER_HOST_REWRITE_LOCKS.setdefault(server_id,threading.RLock())
    with lock:
        return _update_server_host_locked(server_id,new_host,new_user,new_proxy_id,password,new_location,auto_geoip,new_proxy_line_id)

def _update_server_host_locked(server_id,new_host,new_user=None,new_proxy_id=None,password="",new_location=None,auto_geoip=True,new_proxy_line_id=None):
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
    if new_host!=old_host and pending_server_host_rewrites(server_id):
        raise RuntimeError('بازنویسی IP قبلی هنوز معوق است؛ ابتدا آن را از ردیف سرور دوباره اجرا کن')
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
    if new_host!=old_host:
        for dependent in dependents:
            result=subprocess.run(ssh_argv(dependent)+["true"],capture_output=True,text=True,timeout=25)
            if result.returncode:raise RuntimeError(f"تغییر اتصال {server_id} دسترسی سرور عبوری {dependent['id']} را قطع می‌کند؛ اطلاعات ذخیره نشدند: "+(result.stderr or result.stdout)[-600:])
    if new_host!=old_host:
        # Freeze the exact dependent pairs while both connection details are available.
        # A retry must never discover a different, newly created tunnel by old IP.
        snapshot_servers={**servers,server_id:candidate}
        snapshot_jobs=_host_change_tunnel_jobs(old_host,new_host,snapshot_servers,capture_previous=True,server_id=server_id)
        peer_targets={}
        allowed_pairs={ident:set(server_ids) for ident,server_ids,_desired,_previous in snapshot_jobs}
        for ident,server_ids,_desired,previous in snapshot_jobs:
            for sid in server_ids:
                config=(previous or {}).get(sid) or {}
                value=config.get('tun_remote') or config.get('inner_peer')
                if value:
                    try:peer_targets[(sid,ident)]=str(ipaddress.ip_interface(value).ip)
                    except ValueError:raise RuntimeError('Invalid saved peer address for '+ident)
        forward_targets=[(rule['id'],rule.get('server_id','local'),backend.get('tunnel_id'),backend.get('address'))
            for rule in forward_rows() for backend in rule.get('backends',[])
            if backend.get('target_type','tunnel')=='tunnel' and backend.get('track_peer_ip') is not False
            and rule.get('server_id','local') in allowed_pairs.get(backend.get('tunnel_id'),set())
            and (backend.get('address')==old_host or
                 backend.get('address')==peer_targets.get((rule.get('server_id','local'),backend.get('tunnel_id'))))]
        _write_host_rewrite_journal(server_id,{'server_id':server_id,'old_host':old_host,
            'new_host':new_host,'jobs':snapshot_jobs,
            'forward_targets':forward_targets,
            'forward_rule_ids':sorted({target[0] for target in forward_targets}),
            'created_at':int(time.time())})
    previous_connection={k:current.get(k,"") for k in ("host","user","proxy_server_id","proxy_line_id","location","auto_geoip","geoip_host","geo_country_code","geo_country_name","geo_city","geo_latitude","geo_longitude")}
    with db() as c:
        c.execute("UPDATE servers SET host=?,user=?,proxy_server_id=?,proxy_line_id=?,location=?,auto_geoip=?,geoip_host=?,geo_country_code=?,geo_country_name=?,geo_city=?,geo_latitude=?,geo_longitude=? WHERE id=?",(new_host,new_user,new_proxy_id,new_proxy_line_id,new_location,int(auto_geoip),geoip_host,*geo_values,server_id))
        if new_host!=old_host:
            c.execute("INSERT INTO server_host_rewrites(server_id,old_host,new_host,status,phase,error,attempts) VALUES(?,?,?,'pending','discovering','',0) ON CONFLICT(server_id) DO UPDATE SET old_host=excluded.old_host,new_host=excluded.new_host,status='pending',phase='discovering',error='',attempts=0,updated_at=CURRENT_TIMESTAMP",(server_id,old_host,new_host))
    if new_host!=old_host:
        result=retry_server_host_rewrite(server_id)
        return {**result,'old_host':old_host,'user':new_user,'proxy_server_id':new_proxy_id,'proxy_line_id':new_proxy_line_id,'location':new_location,'geoip':geoip_result,'geoip_error':geoip_error,'updated_tunnels':result.get('updated_pairs',0),'restarted_endpoints':result.get('updated_endpoints',0),'unavailable_servers':[]}
    try:
        servers={s["id"]:s for s in server_rows()}
        for dependent in dependents:
            result=subprocess.run(ssh_argv(servers[dependent["id"]])+["true"],capture_output=True,text=True,timeout=25)
            if result.returncode:raise RuntimeError(f"تغییر اتصال {server_id} دسترسی سرور عبوری {dependent['id']} را قطع می‌کند: "+(result.stderr or result.stdout)[-600:])
    except Exception as error:
        with db() as c:c.execute("UPDATE servers SET host=?,user=?,proxy_server_id=?,proxy_line_id=?,location=?,auto_geoip=?,geoip_host=?,geo_country_code=?,geo_country_name=?,geo_city=?,geo_latitude=?,geo_longitude=? WHERE id=?",(previous_connection["host"],previous_connection["user"],previous_connection["proxy_server_id"],previous_connection["proxy_line_id"],previous_connection["location"],previous_connection["auto_geoip"],previous_connection["geoip_host"],previous_connection["geo_country_code"],previous_connection["geo_country_name"],previous_connection["geo_city"],previous_connection["geo_latitude"],previous_connection["geo_longitude"],server_id))
        raise RuntimeError("به‌روزرسانی اطلاعات اتصال سرور ناموفق شد؛ اتصال قبلی حفظ شد: "+str(error))
    return {"ok":True,"server":server_id,"old_host":old_host,"host":new_host,"user":new_user,"proxy_server_id":new_proxy_id,'proxy_line_id':new_proxy_line_id,"location":new_location,"geoip":geoip_result,"geoip_error":geoip_error,"updated_tunnels":0,"updated_endpoints":0,"restarted_endpoints":0,"unavailable_servers":[]}

def _accepts_static_gzip(value):
    """Honor an explicit gzip preference over wildcard encoding."""
    quality={}
    for entry in value.lower().split(','):
        coding, *parameters=entry.split(';')
        coding=coding.strip()
        if coding not in ('gzip','*'):continue
        weight=1.0
        for parameter in parameters:
            name, sep, raw=parameter.strip().partition('=')
            if name.strip()!='q':continue
            try:weight=float(raw.strip()) if sep else 0
            except ValueError:weight=0
        quality[coding]=max(quality.get(coding,0),weight if 0<=weight<=1 else 0)
    return quality.get('gzip',quality.get('*',0))>0

@lru_cache(maxsize=24)
def _static_variants(body):
    etag='W/"'+hashlib.sha256(body).hexdigest()+'"'
    packed=gzip.compress(body,compresslevel=5,mtime=0)
    return etag,packed if len(packed)<len(body) else None

def server(host,port):
    global MESH_EVENT_COORDINATOR
    require_https=os.environ.get('TUNNELMGR_REQUIRE_HTTPS','1')!='0'
    require_admin_totp=os.environ.get('TUNNELMGR_REQUIRE_ADMIN_TOTP','0')=='1'
    def needs_totp_setup(name,role):
        return require_admin_totp and role=='admin' and name!='avatun-telegram'
    try:ipaddress.ip_address(host)
    except ValueError as e:raise ValueError("bind host must be an IP address") from e
    from ava_service import CredentialStorageError, PasarGuardCredential
    from ava_mmd import MmdError, MmdInventory, ROUTE as MMD_ROUTE
    from ava_mmd_provider import MmdProvider, PUBLIC as MMD_PUBLIC, ROUTE as MMD_PROVIDER
    from ava_mmd_representative import COOKIE as MMD_REP_COOKIE, LIFETIME as MMD_REP_LIFETIME, ROOT as MMD_REP, RepresentativeAuth
    from ava_mmd_billing import ADMIN as MMD_BILLING_ADMIN, CUSTOMER as MMD_BILLING_CUSTOMER, MmdBilling
    from ava_mmd_renewal_apply import apply as mmd_apply_renewal
    from ava_subscriptions import ADMIN as AVA_ADMIN, CUSTOMER as AVA_CUSTOMER, DIRECTORY as AVA_DIRECTORY, PUBLIC as AVA_PUBLIC, AvaSubscriptions, Failure as AvaFailure
    from ava_subscriptions import MANAGER_LOGIN, MANAGER_PORTAL, MANAGER_ROLE, MANAGER_USERS, MANAGER_WALLETS
    from ava_billing import ACTIONS as BILLING_ACTIONS, MAX_BODY as BILLING_MAX_BODY
    from ava_topups import ADMIN_ACTIONS as TOPUP_ACTIONS, SUBMIT as TOPUP_SUBMIT
    import ai_access
    import panel_assistant
    import telegram_miniapp as tg_mini
    from ava_wallet import WalletError
    manager_attempts={}
    manager_attempts_lock=threading.Lock()

    def allow_manager_attempt(ip):
        stamp=time.monotonic()
        with manager_attempts_lock:
            for address,(start,_) in list(manager_attempts.items()):
                if stamp-start>=60:
                    manager_attempts.pop(address,None)
            if ip not in manager_attempts and len(manager_attempts)>=1024:
                return False
            start,count=manager_attempts.get(ip,(stamp,0))
            if count>=10:
                return False
            manager_attempts[ip]=(start,count+1)
            return True
    pasarguard_credential=PasarGuardCredential(BASE)
    ava_subscriptions=AvaSubscriptions(db,pasarguard_credential,BASE)
    ava_mmd=MmdInventory(BASE)
    mmd_provider=MmdProvider(db,BASE)
    mmd_representatives=RepresentativeAuth(mmd_provider)
    mmd_billing=MmdBilling(mmd_provider,BASE,applier=mmd_apply_renewal)
    def run_mmd_billing_cleanup():
        while True:
            try:mmd_billing.cleanup()
            except sqlite3.Error:pass
            time.sleep(3600)
    threading.Thread(target=run_mmd_billing_cleanup,daemon=True,name='mmd-billing-cleanup').start()
    resource_event=LatestEventFrame('resources')
    tunnel_event=LatestEventFrame('tunnels')
    class H(BaseHTTPRequestHandler):
        def setup(self):
            conn=self.request
            try:
                conn.settimeout(10);prefix=conn.recv(3,socket.MSG_PEEK|socket.MSG_WAITALL)
                if prefix.startswith(b'\x16\x03'):
                    cert=(PANEL_TLS_DIR/'fullchain.pem');key=(PANEL_TLS_DIR/'privkey.pem')
                    if not cert.is_file() or not key.is_file():raise OSError('TLS is not configured')
                    context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.minimum_version=ssl.TLSVersion.TLSv1_2
                    context.load_cert_chain(str(cert),str(key));self.request=context.wrap_socket(conn,server_side=True,do_handshake_on_connect=True)
                self.request.settimeout(30)
            except Exception:
                conn.close();raise
            super().setup()
        def handle(self):
            try:super().handle()
            except (BrokenPipeError,ConnectionResetError):self.close_connection=True
        def send(self,status,obj,ctype="application/json; charset=utf-8"):
            b=obj if isinstance(obj,bytes) else json.dumps(obj,ensure_ascii=False).encode();self.send_response(status);self.send_header("Content-Type",ctype);self.send_header("Cache-Control","no-store");self.send_header("Content-Length",str(len(b)));self.send_header("X-Content-Type-Options","nosniff")
            self.send_hsts()
            self.end_headers();self.wfile.write(b)
        def send_static(self,body,ctype,revalidate=True):
            # Only call for allowlisted, public files. HTML stays no-store and
            # authentication/API data use send(), which never compresses or caches.
            if revalidate or len(body)>=512:
                etag,packed=_static_variants(body)
            else:
                etag,packed=None,None
            not_modified=revalidate and etag and any(
                tag.strip() in ('*',etag,etag[2:])
                for tag in self.headers.get('If-None-Match','').split(','))
            compressed=packed is not None and _accepts_static_gzip(self.headers.get('Accept-Encoding',''))
            payload=packed if compressed else body
            self.send_response(304 if not_modified else 200)
            self.send_header('Cache-Control','no-cache' if revalidate else 'no-store')
            self.send_header('Vary','Accept-Encoding')
            if revalidate and etag:self.send_header('ETag',etag)
            if not not_modified:
                self.send_header('Content-Type',ctype)
                self.send_header('Content-Length',str(len(payload)))
                self.send_header('X-Content-Type-Options','nosniff')
                if compressed:self.send_header('Content-Encoding','gzip')
            self.send_hsts()
            self.end_headers()
            if not not_modified:self.wfile.write(payload)
        def is_secure(self):
            if isinstance(self.connection,ssl.SSLSocket):return True
            try:return ipaddress.ip_address(self.client_address[0]).is_loopback and self.headers.get('X-Forwarded-Proto','').lower()=='https'
            except ValueError:return False
        def ava_service_admin(self,role):
            session=self.session() or {}
            return (role=='admin' and self.is_secure() and not session.get('telegram_id')
                and not session.get('device_hash') and session.get('name')!='avatun-telegram')
        def send_hsts(self):
            if self.is_secure():
                self.send_header('Strict-Transport-Security','max-age=15552000' if require_https else 'max-age=0')
        def parse_request(self):
            if not super().parse_request():return False
            if self.path.startswith((AVA_PUBLIC,MMD_PUBLIC)) and not self.is_secure():
                self.close_connection=True
                self.send(403,{'error':'HTTPS required'})
                return False
            if not require_https or self.is_secure():return True
            try:
                # Local services and SSH port forwards terminate on loopback.
                if ipaddress.ip_address(self.client_address[0]).is_loopback:return True
            except ValueError:pass
            authority=None
            try:
                tls=json.loads((BASE/'panel-tls-status.json').read_text())
                domain=tls.get('domain','');port=int(tls.get('port',0))
                cert=(PANEL_TLS_DIR/'fullchain.pem');key=(PANEL_TLS_DIR/'privkey.pem')
                if tls.get('state')=='ready' and cert.is_file() and key.is_file() and re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}',domain) and 1024<=port<=65535:
                    authority=f'{domain}:{port}'
            except (OSError,ValueError,TypeError,AttributeError):pass
            if not authority:
                host=self.headers.get('Host','').strip()
                if not re.fullmatch(r'(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::\d{1,5})?',host):
                    self.close_connection=True
                    self.send_error(400,'A valid Host header is required for HTTPS')
                    return False
                authority=host
            target=self.path if self.path.startswith('/') and not self.path.startswith('//') and not any(ord(c)<32 for c in self.path) else '/'
            self.send_response(308,'Permanent Redirect');self.send_header('Location',f'https://{authority}{target}');self.send_header('Cache-Control','no-store');self.send_header('Content-Length','0');self.end_headers();self.close_connection=True
            return False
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
            if entry.get('ava_manager') is not None:
                scope=entry['ava_manager']
                if not self.is_secure() or pasarguard_credential.current_connection()[0]!=scope.provider:
                    return None
                return MANAGER_ROLE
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
            with db() as c:
                device_hash=entry.get('device_hash')
                account_row=(_device_account(c,device_hash,entry['name']) if device_hash else
                    c.execute("SELECT role,totp_enabled FROM accounts WHERE name=?",(entry['name'],)).fetchone())
            if not account_row:SESSIONS.pop(value,None);return None
            if not account_row['totp_enabled'] and needs_totp_setup(entry['name'],account_row['role']):return 'mfa_setup'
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
            age='' if entry.get('device_hash') else f'; Max-Age={max_age}'
            self.send_header('Set-Cookie',f'tunnelmgr_session={token}; Path=/; HttpOnly; SameSite=Strict{age}{secure}')
        def mobile_device(self, name, role, stamp, requested, session):
            if requested is not True or role!='admin' or not self.is_secure():return {}
            token=_issue_mobile_admin_device(name,stamp)
            if not token:return {}
            SESSIONS[session]['device_hash']=_device_hash(token)
            return {'device_key':token}
        def same_origin_ava(self):
            host=self.headers.get('Host','')
            origin=self.headers.get('Origin')
            return self.is_secure() and bool(host) and origin in ('https://'+host,'https://'+host.removesuffix(':443'))
        def manager_json(self, operation, *, already_limited=False):
            if not already_limited and not ava_subscriptions.slots.acquire(blocking=False):
                return self.send(503,{'error':'سرویس مشغول است؛ دوباره امتحان کن.'})
            try:
                return self.send(200,operation())
            except AvaFailure as error:
                return self.ava_error(error)
            except WalletError as error:
                translations={'Invalid amount':'مبلغ یا تعداد نامعتبر است.',
                  'Choose days or data':'روز یا حجم را مشخص کن.',
                  'Choose direction and days or data':'افزایش یا کاهش و تعداد روز یا گیگ را مشخص کن.',
                  'User cannot be changed':'وضعیت کاربر اجازهٔ تغییر حجم یا زمان را نمی‌دهد.',
                  'Exhausted quota or time cannot be reduced':'حجم یا زمان کاربر تمام شده و قابل کاهش نیست.',
                  'Unlimited or unknown unit cannot be changed':'مقدار نامحدود یا نامشخص قابل تغییر نیست.',
                  'Cannot reduce beyond the remaining amount':'بیش از مقدار باقی‌مانده نمی‌شود کم کرد.',
                  'No matching refundable purchase':'برای این مقدار، خرید استفاده‌نشدهٔ قابل برگشت از آوامش ثبت نشده.',
                  'Used data cannot be refunded':'مصرف‌نشده بودن این حجم قابل تأیید نیست.',
                  'Operation already finalized':'این تغییر قبلاً تعیین تکلیف شده.',
                  'Refund unavailable':'برگشت وجه خودکار ممکن نیست؛ مدیر کل باید بررسی کند.',
                  'Invalid sales category':'نوع قیمت فروش نامعتبر است.',
                  'Base rates not configured':'مدیر کل هنوز تعرفهٔ خرید این ادمین را تعیین نکرده.',
                  'Sale rate below purchase rate':'قیمت فروش هر گیگ یا روز نمی‌تواند از تعرفهٔ خرید همان مورد کمتر باشد. قیمت فروش را اصلاح کن.',
                  'Base rate changed; request a fresh quote':'نرخ پایه تغییر کرد؛ دوباره مبلغ را بگیر.',
                  'Insufficient wallet balance':'موجودی کیف پول کافی نیست.',
                  'Credit reference already used':'شناسهٔ شارژ قبلاً استفاده شده.',
                  'Wallet edit reference already used':'این شناسهٔ تغییر قبلاً استفاده شده.',
                  'Wallet configuration changed; refresh':'موجودی یا تعرفه تغییر کرده. فهرست را تازه‌سازی و دوباره بررسی کن.',
                  'Renewal has no open wallet hold':'وجه مسدودی برای این تمدید وجود ندارد.'}
                return self.send(409,{'error':translations.get(str(error),'عملیات کیف پول نامعتبر است.')})
            except sqlite3.Error:
                return self.send(503,{'error':'سرویس موقتاً در دسترس نیست.'})
            finally:
                if not already_limited:
                    ava_subscriptions.slots.release()
        def ava_error(self,error):
            return self.send(error.status,{'error':str(error)})
        def ava_body(self,limit=4096):
            try:
                size=int(self.headers.get('Content-Length','0'))
                if self.headers.get('Transfer-Encoding') or not 1<=size<=limit:raise ValueError()
                raw=self.rfile.read(size)
                if len(raw)!=size or self.headers.get_content_type()!='application/json':raise ValueError()
                data=json.loads(raw)
                if not isinstance(data,dict):raise ValueError()
                return data
            except (ValueError,OSError):raise AvaFailure(400,'Invalid request') from None
        def ava_customer_request(self,action,before=None):
            if not self.is_secure():return self.send(403,{'error':'HTTPS required'})
            credential=self.headers.get('Authorization','')
            token=credential[7:] if credential.startswith('Bearer ') else ''
            if not ava_subscriptions.slots.acquire(blocking=False):return self.send(503,{'error':'Service busy'})
            try:return self.send(200,ava_subscriptions.customer(token,action,before))
            except AvaFailure as error:return self.ava_error(error)
            except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
            finally:ava_subscriptions.slots.release()
        def reject_ava_customer_post(self,status,error):
            # Drain only a small already-sent request, so closing the TLS socket
            # does not reset a valid short error response. Never drain an upload.
            self.close_connection=True
            size=self.headers.get('Content-Length','')
            if not self.headers.get('Transfer-Encoding') and re.fullmatch(r'[0-9]{1,4}',size):
                length=int(size)
                if 0<length<=4096:
                    timeout=self.connection.gettimeout()
                    try:
                        self.connection.settimeout(0.5)
                        self.rfile.read1(length)
                    except OSError:
                        pass
                    finally:
                        self.connection.settimeout(timeout)
            return self.send(status,{'error':error})
        def ava_customer_post(self):
            if not self.is_secure():
                return self.reject_ava_customer_post(403,'HTTPS required')
            credential=self.headers.get('Authorization','')
            token=credential[7:] if credential.startswith('Bearer ') else ''
            if not ava_subscriptions.slots.acquire(blocking=False):
                return self.reject_ava_customer_post(503,'Service busy')
            try:
                # Reject unauthenticated callers before reading an image upload.
                try:
                    ava_subscriptions._lookup(token)
                except AvaFailure as error:
                    return self.reject_ava_customer_post(error.status,str(error))
                data=self.ava_body(BILLING_MAX_BODY)
                if data=={'action':'request'}:
                    return self.send(200,ava_subscriptions.customer(token,'request'))
                return self.send(200,ava_subscriptions.billing.order(token,data))
            except AvaFailure as error:
                self.close_connection=True
                return self.ava_error(error)
            except WalletError as error:
                return self.send(400 if str(error)=='Invalid amount' else 409,{'error':str(error)})
            except sqlite3.Error:
                self.close_connection=True
                return self.send(503,{'error':'Service temporarily unavailable'})
            finally:
                ava_subscriptions.slots.release()
        def ava_representative_post(self):
            # Reject non-browser/non-representative callers before accepting a proof body.
            if not self.same_origin_ava():
                return self.reject_ava_customer_post(403,'درخواست HTTPS از همین پنل لازم است.')
            if not server_rows():
                return self.reject_ava_customer_post(404,'فقط پنل مرکزی')
            scope=(self.session() or {}).get('ava_manager')
            role=self.role()
            if scope is None or role!=MANAGER_ROLE:
                return self.reject_ava_customer_post(403 if role else 401,'ورود ادمین پاسارگارد لازم است.')
            if not ava_subscriptions.slots.acquire(blocking=False):
                return self.reject_ava_customer_post(503,'سرویس مشغول است؛ دوباره امتحان کن.')
            try:
                def process():
                    size=self.headers.get('Content-Length','')
                    large=bool(re.fullmatch(r'[0-9]{1,7}',size) and int(size)>4096)
                    verified=False
                    if large:
                        try:
                            ava_subscriptions.verify_manager(scope)
                        except AvaFailure as error:
                            self.close_connection=True
                            raise error
                        verified=True
                    data=self.ava_body(BILLING_MAX_BODY if large else 4096)
                    if data.get('action')==TOPUP_SUBMIT:
                        return ava_subscriptions.topups.submit(scope,data,verified=verified)
                    if large:
                        raise AvaFailure(400,'بدنهٔ درخواست بیش از حد بزرگ است.')
                    return ava_subscriptions.manager_action(scope,data)
                try:
                    return self.manager_json(process,already_limited=True)
                finally:
                    self.close_connection=True
            finally:
                ava_subscriptions.slots.release()
        def mmd_rep_token(self):
            from http.cookies import CookieError, SimpleCookie
            try:
                cookie=SimpleCookie(self.headers.get('Cookie',''))
            except CookieError:
                return None
            value=cookie.get(MMD_REP_COOKIE)
            return value.value if value else None
        def mmd_rep_reply(self,token='',username=None):
            data={'ok':True}
            if username is not None:data.update(role='mmd_representative',username=username)
            body=json.dumps(data,ensure_ascii=False).encode()
            self.send_response(200)
            self.send_header('Content-Type','application/json; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            age=MMD_REP_LIFETIME if token else 0
            self.send_header('Set-Cookie',f'{MMD_REP_COOKIE}={token}; Path={MMD_REP}; Max-Age={age}; Secure; HttpOnly; SameSite=Strict')
            self.send_hsts()
            self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
        def mmd_rep_auth_post(self):
            if not self.same_origin_ava():
                return self.reject_ava_customer_post(403,'Same-origin HTTPS required')
            if not server_rows():
                return self.reject_ava_customer_post(404,'Central panel required')
            try:
                data=self.ava_body()
                if self.path==MMD_REP+'/logout':
                    if data:raise MmdError(400,'درخواست خروج نامعتبر است.')
                    mmd_representatives.logout(self.mmd_rep_token())
                    return self.mmd_rep_reply()
                if set(data) not in ({'username','password'},{'username','password','code'}):
                    raise MmdError(400,'اطلاعات ورود نامعتبر است.')
                if not allow_manager_attempt(self.client_address[0]):
                    raise MmdError(429,'تعداد تلاش‌ها زیاد شد؛ کمی بعد دوباره امتحان کن.')
                if not mmd_provider.downloads.acquire(blocking=False):
                    raise MmdError(503,'سرویس مشغول است.')
                try:
                    token,person=mmd_representatives.login(data['username'],data['password'],data.get('code',''))
                finally:
                    mmd_provider.downloads.release()
                mmd_representatives.logout(self.mmd_rep_token())
                return self.mmd_rep_reply(token,person.username)
            except AvaFailure as error:return self.ava_error(error)
            except MmdError as error:return self.send(error.status,{'error':str(error)})
            except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
        def mmd_billing_request(self,route,*,post=False,query=''):
            if not self.is_secure() or (post and not self.same_origin_ava() and route!=MMD_BILLING_CUSTOMER):
                if post:return self.reject_ava_customer_post(403,'HTTPS required')
                return self.send(403,{'error':'HTTPS required'})
            if not server_rows():
                if post:return self.reject_ava_customer_post(404,'Central panel required')
                return self.send(404,{'error':'Central panel required'})
            if not mmd_provider.downloads.acquire(blocking=False):
                if post:return self.reject_ava_customer_post(503,'Service busy')
                return self.send(503,{'error':'Service busy'})
            try:
                if route==MMD_BILLING_CUSTOMER:
                    header=self.headers.get('Authorization','')
                    token=header[7:] if header.startswith('Bearer ') else ''
                    if post:
                        try:mmd_provider.customer_status(token)
                        except MmdError as error:
                            return self.reject_ava_customer_post(error.status,str(error))
                        self.close_connection=True
                        return self.send(200,mmd_billing.order(token,self.ava_body(BILLING_MAX_BODY)))
                    before=None
                    if query:
                        match=re.fullmatch(r'history_before=([1-9][0-9]{0,18})',query)
                        if not match:raise MmdError(404,'Subscription not found')
                        before=match[1]
                    return self.send(200,mmd_billing.status(token,before))
                if query:raise MmdError(400,'درخواست نامعتبر است.')
                if route==MMD_BILLING_ADMIN:
                    if not self.ava_service_admin(self.role()):
                        if post:return self.reject_ava_customer_post(403,'Web admin required')
                        return self.send(403,{'error':'Web admin required'})
                    person=None
                else:
                    try:person=mmd_representatives.verify(self.mmd_rep_token())
                    except MmdError as error:
                        if post:return self.reject_ava_customer_post(error.status,str(error))
                        raise
                if post:return self.send(200,mmd_billing.manage(person,self.ava_body()))
                return self.send(200,mmd_billing.portal(person))
            except (MmdError,AvaFailure) as error:return self.send(error.status,{'error':str(error)})
            except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
            finally:mmd_provider.downloads.release()
        def telegram_service(self, suffix, *, post=False, query=''):
            def reject(status, message):
                if post:return self.reject_ava_customer_post(status,message)
                return self.send(status,{'error':message})
            if not self.is_secure() or (post and not self.same_origin_ava()) or (self.headers.get('Origin') and not self.same_origin_ava()):
                return reject(403,'درخواست HTTPS از همین پنل لازم است.')
            entry=self.session() or {}
            if not entry.get('telegram_id'):
                return reject(401,'ورود از مینی‌اپ تلگرام لازم است.')
            role=self.role()
            if role not in ('admin','viewer'):
                return reject(401,'نشست مینی‌اپ تلگرام معتبر نیست.')
            if not server_rows():
                return reject(404,'این سرویس فقط روی پنل مرکزی در دسترس است.')
            try:
                config=load_telegram_miniapp_config()
                grants=tg_mini.load_service_grants()
                caps=tg_mini.service_entitlements(config,grants,entry,role)
            except (OSError,ValueError,TypeError,KeyError):
                return reject(403,'دسترسی سرویس مینی‌اپ قابل تأیید نیست.')
            if suffix=='/capabilities' and not post and not query:
                return self.send(200,{'ok':True,**caps})
            directory=tg_mini.DIRECTORIES.get(suffix)
            provider=tg_mini.BILLING_ROUTES.get(suffix)
            if directory is not None and not post:
                if not caps['directory']:return reject(403,'دسترسی فهرست کاربران فعال نیست.')
                try:
                    return self.send(200,tg_mini.service_directory(*directory,query,ava_subscriptions,mmd_provider))
                except (AvaFailure,MmdError,tg_mini.ServiceError) as error:
                    return reject(error.status,str(error))
                except (sqlite3.Error,OSError,CredentialStorageError):
                    return reject(503,'سرویس موقتاً در دسترس نیست.')
            if provider is None:
                return reject(404,'عملیات سرویس پیدا نشد.')
            if not caps['billing']:return reject(403,'دسترسی بررسی تمدید فعال نیست یا نشست نیاز به تازه‌سازی دارد.')
            if query:return reject(400,'درخواست تمدید نامعتبر است.')
            slots=mmd_provider.downloads if provider=='mmd' else ava_subscriptions.slots
            if not slots.acquire(blocking=False):
                return reject(503,'سرویس مشغول است.')
            try:
                if not post:return self.send(200,tg_mini.service_billing_portal(provider,ava_subscriptions,mmd_billing))
                payload=self.ava_body()
                result=tg_mini.service_billing_action(provider,payload,entry['telegram_id'],ava_subscriptions,mmd_billing)
                self.log_message("Telegram service billing action actor=%d provider=%s action=%s",
                                 entry['telegram_id'],provider,payload['action'])
                return self.send(200,result)
            except (AvaFailure,MmdError,tg_mini.ServiceError) as error:
                # The request body has already been consumed at this point.
                return self.send(error.status,{'error':str(error)})
            except (sqlite3.Error,OSError,CredentialStorageError,WalletError):
                return self.send(503,{'error':'سرویس موقتاً در دسترس نیست.'})
            finally:slots.release()
        def telegram_service_settings(self, *, post=False, query=''):
            if not self.ava_service_admin(self.role()) or (post and not self.same_origin_ava()):
                if post:return self.reject_ava_customer_post(403,'مدیر کل وب با درخواست HTTPS از همین پنل لازم است.')
                return self.send(403,{'error':'مدیر کل وب با HTTPS لازم است.'})
            if not server_rows() or query:
                if post:return self.reject_ava_customer_post(404,'فقط پنل مرکزی')
                return self.send(404,{'error':'فقط پنل مرکزی'})
            request={'op':'telegram-config','id':'telegram-config',
                     'action':'ava-service-save' if post else 'ava-service-status'}
            try:
                if post:request['grants']=tg_mini.service_grants(self.ava_body())
                result=privileged(request)
                if not result.get('ok'):return self.send(400,{'error':result.get('error','دسترسی‌ها ذخیره نشدند.')})
                return self.send(200,result)
            except (ValueError,AvaFailure):
                return self.send(400,{'error':'فهرست شناسه‌های دسترسی معتبر نیست.'})
            except (OSError,TypeError):
                return self.send(503,{'error':'سرویس موقتاً در دسترس نیست.'})
        def do_GET(self):
            from urllib.parse import urlsplit, parse_qs
            request=urlsplit(self.path)
            route=request.path
            if route.startswith(panel_assistant.PREFIX+'/'):
                return panel_assistant.handle(self,sys.modules[__name__],route,False)
            if route.startswith(('/api/v1/ai/','/api/v1/admin/ai/')) or route=='/ai-integrations':
                return ai_access.handle(self,sys.modules[__name__],route,False)
            if route.startswith(tg_mini.SERVICE_ROOT+'/'):
                return self.telegram_service(route[len(tg_mini.SERVICE_ROOT):],query=request.query)
            if route==tg_mini.SERVICE_SETTINGS:
                return self.telegram_service_settings(query=request.query)
            if route==MMD_REP+'/session':
                if not self.is_secure() or request.query or not server_rows():
                    return self.send(404,{'error':'Not found'})
                if not mmd_provider.downloads.acquire(blocking=False):
                    return self.send(503,{'error':'Service busy'})
                try:
                    person=mmd_representatives.verify(self.mmd_rep_token())
                    return self.send(200,{'role':'mmd_representative','username':person.username})
                except MmdError as error:return self.send(error.status,{'error':str(error)})
                except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
                finally:mmd_provider.downloads.release()
            if route in (MMD_BILLING_CUSTOMER,MMD_BILLING_ADMIN,MMD_REP+'/billing'):
                return self.mmd_billing_request(route,query=request.query)
            if route.startswith(MMD_PUBLIC):
                host=self.headers.get('Host','')
                if (not self.is_secure() or not server_rows()
                     or request.query not in ('','html=1','view=html')
                     or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.\-]{0,252}(?::[0-9]{1,5})?',host)):
                    return self.send(404,{'error':'Subscription not found'})
                if not mmd_provider.downloads.acquire(blocking=False):
                    return self.send(503,{'error':'Subscription temporarily busy'})
                try:
                    accept='text/html' if request.query else self.headers.get('Accept','')
                    data,mime=mmd_provider.public(route[len(MMD_PUBLIC):],accept,authority=host)
                    return self.send(200,data,mime)
                except MmdError as error:
                    label='Subscription not found' if error.status==404 else 'Subscription temporarily unavailable'
                    return self.send(error.status,{'error':label})
                except sqlite3.Error:
                    return self.send(503,{'error':'Subscription temporarily unavailable'})
                finally:
                    mmd_provider.downloads.release()
            if route.startswith(AVA_PUBLIC):
                if request.query or not self.is_secure():return self.send(404,{'error':'Subscription not found'})
                if not ava_subscriptions.slots.acquire(blocking=False):return self.send(503,{'error':'Service busy'})
                try:
                    body,_=ava_subscriptions.download(route[len(AVA_PUBLIC):])
                    return self.send(200,body,'text/plain; charset=utf-8')
                except AvaFailure as error:return self.ava_error(error)
                except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
                finally:ava_subscriptions.slots.release()
            if route==AVA_CUSTOMER:
                if not request.query:return self.ava_customer_request('status')
                try:
                    query=parse_qs(request.query,keep_blank_values=True,max_num_fields=1)
                    if set(query)!={'history_before'} or len(query['history_before'])!=1 or not query['history_before'][0]:
                        raise ValueError()
                except ValueError:
                    return self.send(400,{'error':'نشانهٔ صفحهٔ تاریخچه نامعتبر است.'})
                return self.ava_customer_request('status',query['history_before'][0])
            if route==MANAGER_PORTAL:
                scope=(self.session() or {}).get('ava_manager')
                role=self.role()
                if scope is None or role!=MANAGER_ROLE:
                    return self.send(403 if role else 401,{'error':'ورود ادمین پاسارگارد لازم است.'})
                if request.query=='external=1':
                    if not server_rows():return self.send(404,{'error':'فقط پنل مرکزی'})
                    return self.manager_json(lambda:ava_subscriptions.external.portal(scope))
                if request.query=='topups=1':
                    if not server_rows():return self.send(404,{'error':'فقط پنل مرکزی'})
                    return self.manager_json(lambda:ava_subscriptions.topups.portal(scope))
                query=parse_qs(request.query,keep_blank_values=True)
                val=query.get('before',[])
                if set(query)-{'before'} or ('before' in query and (len(val)!=1 or not re.fullmatch(r'[1-9][0-9]{0,15}',val[0]))):
                    return self.send(400,{'error':'صفحه نامعتبر است.'})
                if not server_rows():return self.send(404,{'error':'فقط پنل مرکزی'})
                return self.manager_json(lambda:ava_subscriptions.manager_portal(scope,int(val[0]) if val else None))
            if route==MANAGER_USERS:
                scope=(self.session() or {}).get('ava_manager')
                role=self.role()
                if scope is None or role!=MANAGER_ROLE:
                    return self.send(403 if role else 401,{'error':'ورود ادمین پاسارگارد لازم است.'})
                query=parse_qs(request.query,keep_blank_values=True)
                values=query.get('offset',['0'])
                if set(query)-{'offset'} or len(values)!=1 or not re.fullmatch(r'[0-9]{1,6}',values[0]):
                    return self.send(400,{'error':'صفحه نامعتبر است.'})
                if not server_rows():return self.send(404,{'error':'فقط پنل مرکزی'})
                return self.manager_json(lambda:ava_subscriptions.manager_users(scope,int(values[0])))
            if route==MANAGER_WALLETS:
                if not self.ava_service_admin(self.role()):return self.send(403,{'error':'مدیر کل با HTTPS لازم است.'})
                if not server_rows():return self.send(404,{'error':'فقط پنل مرکزی'})
                if request.query=='external=1':
                    return self.manager_json(ava_subscriptions.external.portal)
                if request.query=='topups=1':
                    return self.manager_json(ava_subscriptions.topups.portal)
                if request.query:return self.send(404,{'error':'فقط پنل مرکزی'})
                return self.manager_json(ava_subscriptions.wallet_admin)
            if route in (AVA_DIRECTORY+'/users',AVA_DIRECTORY+'/admins'):
                if not self.ava_service_admin(self.role()):return self.send(403,{'error':'Web admin over HTTPS required'})
                if not server_rows():return self.send(404,{'error':'Central panel required'})
                query=parse_qs(request.query,keep_blank_values=True)
                kind=route.rsplit('/',1)[1]
                allowed={'offset','sort','direction'} if kind=='users' else {'offset'}
                if set(query)-allowed or any(len(values)!=1 for values in query.values()):
                    return self.send(400,{'error':'Invalid directory query'})
                offset=query.get('offset',['0'])[0]
                if not re.fullmatch(r'[0-9]{1,6}',offset):
                    return self.send(400,{'error':'Invalid page'})
                try:return self.send(200,ava_subscriptions.directory(kind,int(offset),
                                     query.get('sort',['username'])[0],query.get('direction',['asc'])[0]))
                except AvaFailure as exc:return self.send(exc.status,{'error':str(exc)})
                except sqlite3.Error:return self.send(503,{'error':'کیف پول موقتاً در دسترس نیست.'})
            if route==AVA_ADMIN:
                if not self.ava_service_admin(self.role()):return self.send(403,{'error':'Web admin over HTTPS required'})
                if not server_rows():return self.send(404,{'error':'Central panel required'})
                if request.query=='direct-pricing=1':
                    return self.manager_json(ava_subscriptions.direct_pricing)
                if request.query=='billing=1':
                    return self.manager_json(lambda: {'billing':ava_subscriptions.billing.portal(None)})
                offset=parse_qs(request.query).get('offset',['0'])[0]
                if not re.fullmatch(r'[0-9]{1,6}',offset):return self.send(400,{'error':'Invalid page'})
                return self.manager_json(lambda:ava_subscriptions.admin_list(int(offset)))
            if route=="/telegram-miniapp":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/telegram-miniapp.html"
                if not f.is_file():return self.send(404,{"error":"Telegram Mini App is not installed"})
                return self.send_static(f.read_bytes(),"text/html; charset=utf-8",revalidate=False)
            if route=="/":
                # Older bookmarks may still append credentials to the panel URL.
                # Never keep those credentials in the address bar or access logs.
                query=parse_qs(request.query,keep_blank_values=True)
                if "password" in query or "username" in query:
                    self.send_response(302);self.send_header("Location","/#settings");self.send_header("Cache-Control","no-store");self.send_header("Content-Length","0");self.end_headers();return
                f=pathlib.Path(__file__).resolve().parents[1]/"web/index.html";return self.send_static(f.read_bytes(),"text/html; charset=utf-8",revalidate=False)
            if route=="/assets/Yekan.woff2":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/Yekan.woff2";return self.send(200,f.read_bytes(),"font/woff2")
            if route=="/assets/ui-language.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/ui-language.js"
                if not f.is_file():return self.send(404,{"error":"Language asset is not installed"})
                return self.send_static(f.read_bytes(),"text/javascript; charset=utf-8")
            if route=="/assets/panel-theme.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/panel-theme.js"
                if not f.is_file():return self.send(404,{"error":"Panel asset is not installed"})
                return self.send_static(f.read_bytes(),"text/javascript; charset=utf-8")
            if route=="/assets/ui-locale.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/ui-locale.js"
                if not f.is_file():return self.send(404,{"error":"Panel asset is not installed"})
                return self.send_static(f.read_bytes(),"text/javascript; charset=utf-8")
            if route=="/assets/panel-app.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/panel-app.js"
                if not f.is_file():return self.send(404,{"error":"Panel asset is not installed"})
                return self.send_static(f.read_bytes(),"text/javascript; charset=utf-8")
            if route=="/assets/visual-theme.css":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/visual-theme.css"
                if not f.is_file():return self.send(404,{"error":"Panel theme asset is not installed"})
                return self.send_static(f.read_bytes(),"text/css; charset=utf-8")
            if route=="/assets/telegram-miniapp.js":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/telegram-miniapp.js"
                if not f.is_file():return self.send(404,{"error":"Telegram Mini App asset is not installed"})
                return self.send_static(f.read_bytes(),"text/javascript; charset=utf-8")
            if route in ("/assets/avatun-logo.png",):
                f=pathlib.Path(__file__).resolve().parents[1]/"web"/route.lstrip("/");return self.send(200,f.read_bytes(),"image/png")
            if route=="/assets/world_neon_4096x2048.svg":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/world_neon_4096x2048.svg";return self.send_static(f.read_bytes(),"image/svg+xml")
            if route=="/assets/world_equirectangular_4096x2048.svg":
                f=pathlib.Path(__file__).resolve().parents[1]/"web/assets/world_equirectangular_4096x2048.svg";return self.send_static(f.read_bytes(),"image/svg+xml")
            if route in ("/assets/mesh-central.svg", "/assets/mesh-iran.svg", "/assets/mesh-abroad.svg", "/assets/mesh-proxy.svg"):
                f=pathlib.Path(__file__).resolve().parents[1]/"web"/route.lstrip("/");return self.send_static(f.read_bytes(),"image/svg+xml")
            if route=="/admin":
                self.send_response(302);self.send_header("Location","/#accounts");self.send_header("Content-Length","0");self.end_headers();return
            if route=="/health":return self.send(200,{"ok":True})
            if route=="/api/v1/version":return self.send(200,{"version":APP_VERSION})
            if route=="/api/v1/auth/session":
                active=self.session()
                role=self.role() if active else None
                return self.send(200,{"ok":bool(role),"username":active['name'] if role else None,"role":role})
            role=self.role()
            if not role:return self.send(401,{"error":"sign in required"})
            if role==MANAGER_ROLE:return self.send(403,{'error':'فقط بخش تمدید کاربران خودت در دسترس است.'})
            if role in ('mfa_setup','mfa_verify') and route not in ('/api/v1/auth/mfa','/api/v1/settings/panel-tls'):
                return self.send(403,{"error":"Complete multi-factor authentication before using the panel"})
            if route=='/api/v1/mobile/outages':
                if role!='admin' or not self.is_secure():return self.send(403,{'error':'admin over HTTPS required'})
                filters=parse_qs(request.query)
                after=filters.get('after',['0'])[0]
                latest=filters.get('latest',['0'])[0]=='1'
                if not re.fullmatch(r'[0-9]{1,18}',after):return self.send(400,{'error':'invalid event cursor'})
                try:return self.send(200,_mobile_outage_events(int(after),latest=latest))
                except sqlite3.Error:return self.send(503,{'error':'outage feed temporarily unavailable'})
            pending_match=re.fullmatch(r"/api/v1/tunnels/([a-z0-9][a-z0-9_-]{0,47})/pending-update",route)
            if pending_match:
                if role!='admin':return self.send(403,{'error':'admin role required'})
                try:
                    import tunnel_lifecycle
                    return self.send(200,tunnel_lifecycle.pending_summary(sys.modules[__name__],pending_match[1]))
                except (OSError,ValueError,RuntimeError,TypeError) as error:return self.send(400,{'error':str(error)[:500]})
            if route=="/api/v1/servers/host-rewrites":
                if role!='admin':return self.send(403,{'error':'admin role required'})
                return self.send(200,{'items':pending_server_host_rewrites()})
            if route=="/api/v1/servers/resources/events":
                self.send_response(200);self.send_header('Content-Type','text/event-stream; charset=utf-8');self.send_header('Cache-Control','no-cache, no-store');self.send_header('Connection','keep-alive');self.send_header('X-Accel-Buffering','no')
                self.send_hsts()
                self.end_headers();last_revision=-1
                resource_stream_change(1)
                try:
                    while True:
                        if self.role() in (None,'mfa_setup','mfa_verify'):
                            self.wfile.write(b'event: auth-expired\ndata: {}\n\n');self.wfile.flush();return
                        with MONITOR_RESOURCES_CONDITION:
                            if MONITOR_RESOURCES_REVISION==last_revision:
                                MONITOR_RESOURCES_CONDITION.wait_for(lambda:MONITOR_RESOURCES_REVISION!=last_revision,timeout=15)
                            revision=MONITOR_RESOURCES_REVISION
                            resources=list(MONITOR_RESOURCES) if revision!=last_revision else []
                        if revision==last_revision:self.wfile.write(b': keepalive\n\n')
                        else:
                            self.wfile.write(resource_event.encode(revision,lambda:{'revision':revision,'items':resources}))
                            last_revision=revision
                        self.wfile.flush()
                except OSError:return
                finally:resource_stream_change(-1)
            if route=="/api/v1/tunnels/events":
                self.send_response(200);self.send_header('Content-Type','text/event-stream; charset=utf-8');self.send_header('Cache-Control','no-cache, no-store');self.send_header('Connection','keep-alive');self.send_header('X-Accel-Buffering','no')
                self.send_hsts()
                self.end_headers();last_revision=-1
                try:
                    while True:
                        if self.role() in (None,'mfa_setup','mfa_verify'):
                            self.wfile.write(b'event: auth-expired\ndata: {}\n\n');self.wfile.flush();return
                        with MONITOR_TUNNELS_CONDITION:
                            if MONITOR_TUNNELS_REVISION==last_revision:
                                MONITOR_TUNNELS_CONDITION.wait_for(lambda:MONITOR_TUNNELS_REVISION!=last_revision,timeout=15)
                            revision=MONITOR_TUNNELS_REVISION
                            if revision!=last_revision:
                                health=dict(MONITOR_TUNNELS)
                                statuses=list(MONITOR_SERVERS)
                        if revision==last_revision:self.wfile.write(b': keepalive\n\n')
                        else:
                            def payload():
                                with SHARED_MESH_STATUS_LOCK:
                                    cached_mesh=dict(SHARED_MESH_STATUS)
                                    mesh_updated_at=SHARED_MESH_STATUS_UPDATED_AT
                                    mesh_error=SHARED_MESH_STATUS_LAST_ERROR
                                tunnels=[{'id':ident,'server_id':'local','health':value} for ident,value in health.items()]
                                for status in statuses:
                                    if status.get('id')=='local':continue
                                    tunnels.extend({'id':item.get('id'),'server_id':status['id'],'health':item.get('health'),'live':item.get('live')} for item in status.get('tunnels',[]) if item.get('id'))
                                mesh={key:cached_mesh[key] for key in ('installed','applied','ready','nodes','links','node_count','link_count','active_link_count','route_count','stale','stale_reason','state','publication','wireguard_removed','forwarding_verified','verified_route_count','stale_profiles','retryable_links','excluded_nodes') if key in cached_mesh}
                                age=max(0,int(time.time())-mesh_updated_at)
                                mesh.update(updated_at=mesh_updated_at or None,age_seconds=age if mesh_updated_at else None,
                                            stale=bool(cached_mesh.get('stale')) or age>SHARED_MESH_STATUS_MAX_AGE_SECONDS,
                                            last_error=mesh_error)
                                return {'revision':revision,'monitor_epoch':MONITOR_EPOCH,'checked_at':int(time.time()),'tunnels':tunnels,'servers':[{'id':item.get('id'),'reachable':item.get('reachable')} for item in statuses],'mesh':mesh if mesh.get('nodes') is not None and mesh.get('links') is not None else None}
                            self.wfile.write(tunnel_event.encode(revision,payload))
                            last_revision=revision
                        self.wfile.flush()
                except (BrokenPipeError,ConnectionResetError,OSError):return
            if route=="/api/v1/auth/mfa":
                session=self.session()
                with db() as c:row=c.execute("SELECT role,totp_enabled,totp_pending,totp_pending_at FROM accounts WHERE name=?",(session['name'],)).fetchone()
                return self.send(200,{'username':session['name'],'enabled':bool(row['totp_enabled']),'required':needs_totp_setup(session['name'],row['role']),'setup_pending':bool(row['totp_pending'] and row['totp_pending_at']>=int(time.time())-600),'https_required':not isinstance(self.connection,ssl.SSLSocket)})
            if route=="/api/v1/github/overview":
                try:return self.send(200,github_dashboard_status())
                except Exception as e:return self.send(502,{'error':str(e)[:200]})
            if route==MMD_PROVIDER:
                if not self.ava_service_admin(role):return self.send(403,{'error':'Web admin over HTTPS required'})
                if not server_rows():return self.send(404,{'error':'Ava Service is available on the central panel only'})
                query=request.query
                if query and not re.fullmatch(r'offset=[0-9]{1,5}',query):
                    return self.send(400,{'error':'Invalid page'})
                try:return self.send(200,mmd_provider.status(int(query[7:]) if query else 0))
                except MmdError as error:return self.send(error.status,{'error':str(error)})
                except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
            if route==MMD_ROUTE:
                if not self.ava_service_admin(role):return self.send(403,{'error':'Web admin over HTTPS required'})
                if request.query or not server_rows():return self.send(404,{'error':'Ava Service is available on the central panel only'})
                try:return self.send(200,ava_mmd.status())
                except MmdError as error:return self.send(error.status,{'error':str(error)})
            if route=="/api/v1/settings/ava-service/pasarguard":
                if not self.ava_service_admin(role):return self.send(403,{'error':'Web admin over HTTPS required'})
                if not server_rows():return self.send(404,{'error':'Ava Service is available on the central panel only'})
                return self.send(200,pasarguard_credential.status())
            if route=="/api/v1/settings/github":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                return self.send(200,{'configured':(BASE/'github-dashboard-token.enc').is_file(),'repository':f'{GITHUB_DASHBOARD_OWNER}/{GITHUB_DASHBOARD_REPOSITORY}'})
            if route=="/api/v1/settings/panel-tls":
                if role not in ("admin","mfa_setup"):return self.send(403,{"error":"admin role required"})
                try:return self.send(200,{**privileged({'op':'panel-tls','id':'panel-tls','action':'status'}),'require_https':require_https})
                except Exception as e:return self.send(502,{'error':str(e)})
            if route=="/api/v1/settings/telegram":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:return self.send(200,privileged({'op':'telegram-config','id':'telegram-config','action':'status'}))
                except Exception as e:return self.send(502,{'error':str(e)})
            if route=="/api/v1/settings/theme":
                session=self.session();return self.send(200,{'palette':account_theme(session['name']),'layout_theme':account_layout_theme(session['name'])})
            if route=="/api/v1/updates":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:return self.send(200,github_update_status())
                except Exception as e:return self.send(502,{'error':str(e)})
            if route=="/api/v1/telegram/snapshot":
                with MONITOR_LOCK:
                    health=dict(MONITOR_TUNNELS)
                    statuses=[dict(item) for item in MONITOR_SERVERS]
                    resources=[dict(item) for item in MONITOR_RESOURCES]
                traffic=tunnel_traffic_index()
                local=[dict(item,server_id="local",health=health.get(item["id"],{"state":"unknown"}),traffic=traffic.get(item['id'])) for item in rows()]
                remote=[dict(tunnel,server_id=status["id"],traffic=traffic.get(tunnel['id'])) for status in statuses if status["id"]!="local" for tunnel in status.get("tunnels",[])]
                servers=[{k:v for k,v in server.items() if k!="identity"}|{"has_identity":bool(server.get("identity"))} for server in server_rows()]
                mesh=shared_mesh_view_snapshot()
                # Share exactly the central panel’s rendered inventory and saved positions, not configuration.
                topology={key:mesh[key] for key in ('nodes','links','positions')}
                return self.send(200,{"servers":servers,"statuses":statuses,"tunnels":[*local,*remote],"resources":resources,"topology":topology})
            if route=="/api/v1/forwards":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                from urllib.parse import parse_qs
                params=parse_qs(request.query)
                server_id=params.get("server_id",["local"])[0]
                if server_id!="local" and not ID.fullmatch(server_id):return self.send(400,{"error":"invalid server id"})
                if params.get("view")==["host-status"]:return self.send(200,forward_status_payload(server_id))
                return self.send(200,{"items":attach_forward_traffic(forward_rows()),"service":forward_service_status(server_id)})
            if route=="/api/v1/proxy-lines":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                if request.query=='view=map':return self.send(200,{'items':proxy_line_summaries()})
                if request.query=='view=host-status':return self.send(200,proxy_local_status())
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
                    revision=MONITOR_TUNNELS_REVISION
                    health=dict(MONITOR_TUNNELS)
                    statuses=list(MONITOR_SERVERS)
                traffic=tunnel_traffic_index()
                local=[dict(item,server_id="local",health=health.get(item["id"],{"state":"unknown"}),traffic=traffic.get(item['id'])) for item in rows()]
                remote=[dict(item,server_id=status["id"],traffic=traffic.get(item['id'])) for status in statuses if status["id"]!="local" for item in status.get("tunnels",[])]
                import tunnel_lifecycle
                return self.send(200,{"revision":revision,"monitor_epoch":MONITOR_EPOCH,
                    "items":tunnel_lifecycle.annotate_inventory(sys.modules[__name__],attach_speedtests([*local,*remote]))})
            if route=="/api/v1/tunnels/pango-capabilities":return self.send(200,pango_engine.CAPABILITIES)
            if route=="/api/v1/tunnels":
                import tunnel_lifecycle
                traffic=tunnel_traffic_index()
                items=attach_speedtests([dict(item,server_id='local',traffic=traffic.get(item['id'])) for item in rows()])
                return self.send(200,{"items":tunnel_lifecycle.annotate_inventory(sys.modules[__name__],items)})
            if route=="/api/v1/servers":
                settings,metrics=resource_report_config()
                rewrites={item['server_id']:item for item in pending_server_host_rewrites()}
                return self.send(200,{"items":[{k:v for k,v in s.items() if k!="identity"}|{"has_identity":bool(s.get("identity")),"telegram_resources_enabled":settings.get(s['id'],True),"telegram_resource_metrics":metrics.get(s['id'],list(RESOURCE_REPORT_METRICS)),"host_rewrite":({"state":rewrites[s['id']]['status'],"phase":rewrites[s['id']]['phase'],"old_host":rewrites[s['id']]['old_host'],"new_host":rewrites[s['id']]['new_host'],"error":rewrites[s['id']]['error'],"attempts":rewrites[s['id']]['attempts']} if s['id'] in rewrites else None)} for s in server_rows()]})
            if route=="/api/v1/geoip/local":
                try:
                    result=geoip_location()
                    return self.send(200,{k:v for k,v in result.items() if k!="ip"})
                except Exception as e:return self.send(200,{"error":str(e)})
            if route=="/api/v1/servers/self-route":
                if role!="admin":return self.send(403,{'error':'admin role required'})
                if server_rows():return self.send(200,{'managed':False,'available':False})
                status=mesh_self_route.status(BASE)
                return self.send(200,{'managed':(BASE/'shared-mesh-view.json').is_file(),**status})
            if route=="/api/v1/servers/status":
                import tunnel_lifecycle
                with MONITOR_LOCK:
                    revision=MONITOR_TUNNELS_REVISION
                    statuses=list(MONITOR_SERVERS)
                settings,metrics=resource_report_config()
                tunnels=attach_speedtests([dict(tunnel,server_id=status['id'])
                    for status in statuses for tunnel in status.get('tunnels',[])])
                by_server={}
                for tunnel in tunnel_lifecycle.annotate_inventory(sys.modules[__name__],tunnels):
                    by_server.setdefault(tunnel['server_id'],[]).append(tunnel)
                return self.send(200,{"revision":revision,"monitor_epoch":MONITOR_EPOCH,
                    "items":[dict(status,tunnels=by_server.get(status['id'],[]),
                    telegram_resources_enabled=settings.get(status['id'],True),
                    telegram_resource_metrics=metrics.get(status['id'],list(RESOURCE_REPORT_METRICS))) for status in statuses]})
            if route=="/api/v1/mesh/routed-apply-status":
                if not self.ava_service_admin(role):return self.send(403,{"error":"HTTPS web administrator required"})
                return self.send(200,ROUTED_MESH_APPLY_OPERATION.status())
            if route=="/api/v1/mesh/routed-status":
                if server_rows():return self.send(200,routed_mesh_status_snapshot())
                return self.send(200,{'status':None,'updated_at':None,'age_seconds':None,
                    'stale':False,'refreshing':False,'last_error':None,'refresh':{'state':'idle'}})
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
                note_resource_demand()
                settings,metrics=resource_report_config()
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
                    import tunnel_lifecycle
                    item['server_id']='local'
                    item=tunnel_lifecycle.annotate_inventory(sys.modules[__name__],[item])[0]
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
            ai_route=self.path.partition('?')[0]
            if ai_route.startswith(panel_assistant.PREFIX+'/'):
                return panel_assistant.handle(self,sys.modules[__name__],ai_route,True)
            if ai_route.startswith(('/api/v1/ai/','/api/v1/admin/ai/')):
                return ai_access.handle(self,sys.modules[__name__],ai_route,True)
            if self.path.startswith((tg_mini.SERVICE_ROOT+'/',tg_mini.SERVICE_SETTINGS)):
                from urllib.parse import urlsplit
                route=urlsplit(self.path)
                if route.path==tg_mini.SERVICE_SETTINGS:
                    return self.telegram_service_settings(post=True,query=route.query)
                if route.path.startswith(tg_mini.SERVICE_ROOT+'/'):
                    return self.telegram_service(route.path[len(tg_mini.SERVICE_ROOT):],post=True,query=route.query)
            if self.path in (MMD_BILLING_CUSTOMER,MMD_BILLING_ADMIN,MMD_REP+'/billing'):
                return self.mmd_billing_request(self.path,post=True)
            if self.path in (MMD_REP+'/login',MMD_REP+'/logout'):
                return self.mmd_rep_auth_post()
            if self.path==MANAGER_PORTAL:
                return self.ava_representative_post()
            if self.path in (MANAGER_LOGIN,MANAGER_WALLETS):
                try:
                    data=self.ava_body()
                    if not self.same_origin_ava():
                        raise AvaFailure(403,'درخواست HTTPS از همین پنل لازم است.')
                    if not server_rows():
                        raise AvaFailure(404,'فقط پنل مرکزی')
                    if self.path==MANAGER_LOGIN:
                        if set(data)!={'key'}:raise AvaFailure(400,'درخواست ورود نامعتبر است.')
                        if not allow_manager_attempt(self.client_address[0]):
                            raise AvaFailure(429,'تعداد تلاش‌ها زیاد شد؛ یک دقیقه صبر کن.')
                        if not ava_subscriptions.slots.acquire(blocking=False):
                            raise AvaFailure(503,'سرویس مشغول است.')
                        try:scope=ava_subscriptions.manager_login(data['key'])
                        finally:ava_subscriptions.slots.release()
                        session=_new_session(scope.username,MANAGER_ROLE)
                        SESSIONS[session].update({'ava_manager':scope,'expires':time.time()+7200})
                        body=json.dumps({'ok':True,'role':MANAGER_ROLE,'username':scope.username},ensure_ascii=False).encode()
                        self.send_response(200);self.send_header('Content-Type','application/json; charset=utf-8')
                        self.send_header('Cache-Control','no-store');self.session_cookie(session);self.send_hsts()
                        self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body);return
                    if not self.ava_service_admin(self.role()):raise AvaFailure(403,'مدیر کل با HTTPS لازم است.')
                    if data.get('action') in TOPUP_ACTIONS:
                        return self.manager_json(lambda:ava_subscriptions.topups.manage(self.session()['name'],data))
                    return self.manager_json(lambda:ava_subscriptions.wallet_admin(data,self.session()['name']))
                except AvaFailure as error:
                    return self.ava_error(error)
            if self.path==AVA_DIRECTORY+'/users/search':
                if not self.ava_service_admin(self.role()) or not self.same_origin_ava():
                    return self.reject_ava_customer_post(403,'Same-origin HTTPS web administrator required')
                if not server_rows():
                    return self.reject_ava_customer_post(404,'Central panel required')
                if len(self.headers.get_all('Content-Length',[]))!=1:
                    return self.reject_ava_customer_post(400,'Invalid request')
                try:
                    self.close_connection=True
                    self.connection.settimeout(4)
                    query=self.ava_body(3072)
                    if set(query)!={'offset','sort','direction','search','status'}:
                        raise AvaFailure(400,'Invalid directory query')
                    return self.manager_json(lambda:ava_subscriptions.directory('users',query['offset'],
                        query['sort'],query['direction'],search=query['search'],status=query['status']))
                except AvaFailure as error:
                    return self.ava_error(error)
            if self.path==AVA_CUSTOMER:
                return self.ava_customer_post()
            if self.path==AVA_ADMIN:
                try:
                    payload=self.ava_body()
                    if not self.ava_service_admin(self.role()):raise AvaFailure(403,'Web admin over HTTPS required')
                    if not server_rows():raise AvaFailure(404,'Central panel required')
                    host=self.headers.get('Host','')
                    if not host or self.headers.get('Origin') not in ('https://'+host,'https://'+host.removesuffix(':443')):
                        raise AvaFailure(403,'Same-origin request required')
                    action=payload.get('action')
                    if action=='issue':return self.send(200,ava_subscriptions.issue_batch(payload.get('offset',0),payload.get('username')))
                    if action in BILLING_ACTIONS:
                        return self.manager_json(lambda:ava_subscriptions.billing.manage(None,self.session()['name'],payload))
                    if action=='direct_rates' and set(payload)=={'action','gb','day'}:
                        return self.manager_json(lambda:ava_subscriptions.direct_pricing(payload))
                    ident=payload.get('id')
                    if type(ident) is not int or not 1<=ident<=9223372036854775807:
                        raise AvaFailure(400,'Invalid identifier')
                    if action=='reveal' and set(payload)=={'action','id'}:
                        if not ava_subscriptions.slots.acquire(blocking=False):raise AvaFailure(503,'Service busy')
                        try:return self.send(200,ava_subscriptions.reveal(ident))
                        finally:ava_subscriptions.slots.release()
                    if action=='revoke':return self.send(200,ava_subscriptions.revoke(ident))
                    if action=='rotate':return self.send(200,ava_subscriptions.rotate(ident))
                    if action in ('direct_quote','direct_approve'):
                        keys={'action','id','gb','days'}|({'expected'} if action=='direct_approve' else set())
                        if set(payload)!=keys:raise AvaFailure(400,'درخواست قیمت نامعتبر است.')
                        return self.manager_json(lambda:ava_subscriptions.decide(
                            ident,self.session()['name'],payload['days'],gb=payload['gb'],direct=True,
                            quote_only=action=='direct_quote',expected=payload.get('expected')))
                    if action in ('approve','reject'):
                        days=payload.get('days') if action=='approve' else None
                        if action=='approve' and type(days) is not int:raise AvaFailure(400,'Specify renewal days')
                        return self.send(200,ava_subscriptions.decide(ident,self.session()['name'],days))
                    raise AvaFailure(400,'Invalid manager action')
                except AvaFailure as error:return self.ava_error(error)
                except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
            if self.path in ('/api/v1/auth/device/resume','/api/v1/auth/device/revoke'):
                if not self.is_secure():return self.send(403,{'error':'HTTPS required'})
                try:
                    value=self.body()
                    token_hash=_device_hash(value.get('device_key')) if isinstance(value,dict) else None
                    if not token_hash:return self.send(400,{'error':'invalid device key'})
                    if self.path.endswith('/revoke'):
                        with db() as c:c.execute('DELETE FROM mobile_admin_devices WHERE token_hash=?',(token_hash,))
                        return self.send(200,{'ok':True})
                    with db() as c:account=_device_account(c,token_hash)
                    if not account or (not account['totp_enabled'] and needs_totp_setup(account['name'],account['role'])):
                        return self.send(401,{'error':'device session revoked'})
                    session=_new_session(account['name'],account['role'])
                    SESSIONS[session]['device_hash']=token_hash
                    body=json.dumps({'ok':True,'username':account['name'],'role':'admin'}).encode()
                    self.send_response(200);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store')
                    self.session_cookie(session);self.send_hsts()
                    self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body);return
                except (ValueError,TypeError):
                    return self.send(400,{'error':'invalid device request'})
                except sqlite3.Error:
                    return self.send(503,{'error':'device session temporarily unavailable'})
            if self.path=="/api/v1/telegram/miniapp/auth":
                try:
                    data=self.body();init_data=data.get('init_data')
                    config=load_telegram_miniapp_config()
                    verified=verify_init_data(init_data,config['bot_token'])
                    user_id=verified['user_id'];mini_role=telegram_miniapp_role(config,user_id)
                    if mini_role is None:return self.send(403,{'error':'این حساب تلگرام برای Mini App مجاز نیست.'})
                    token=_new_session('avatun-telegram',mini_role,True)
                    SESSIONS[token].update({'telegram_id':user_id,'telegram_role':mini_role,
                                            'telegram_auth_date':verified['auth_date'],
                                            'telegram_service_binding':tg_mini.service_token_binding(config)})
                    self.send_response(200);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.session_cookie(token)
                    payload=json.dumps({'ok':True,'role':mini_role,'telegram_id':user_id,'display_name':str((verified.get('user') or {}).get('first_name') or '')[:80]},ensure_ascii=False).encode();self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload);return
                except (OSError,ValueError,KeyError,TypeError,json.JSONDecodeError) as e:
                    return self.send(401,{'error':str(e)[:180]})
            if self.path=="/api/v1/auth/login":
                try:
                    data=self.body();name=data.get("username","");password=data.get("password","")
                    with db() as c:row=c.execute("SELECT role,digest,totp_enabled,totp_secret FROM accounts WHERE name=?",(name,)).fetchone()
                    if not row or not verify_password(password,row["digest"]):return self.send(401,{"error":"نام کاربری یا گذرواژه نادرست است"})
                    if row['totp_enabled']:
                        if not isinstance(self.connection,ssl.SSLSocket):return self.send(400,{'error':'برای ورود دومرحله‌ای باید پنل را با HTTPS باز کنی.'})
                        prune_expired_auth()
                        challenge=secrets.token_urlsafe(32);PENDING_LOGINS[challenge]={'name':name,'role':row['role'],'expires':time.time()+300,'attempts':0,'auth_stamp':_device_stamp(row),'remember_device':data.get('remember_device') is True}
                        return self.send(200,{'ok':True,'mfa_required':True,'challenge':challenge,'username':name})
                    setup_required=needs_totp_setup(name,row['role'])
                    session=_new_session(name,row["role"],not setup_required)
                    role='mfa_setup' if setup_required else row['role']
                    device=self.mobile_device(name,role,_device_stamp(row),data.get('remember_device'),session)
                    self.send_response(200);self.send_header("Content-Type","application/json; charset=utf-8");self.send_header("Cache-Control","no-store")
                    self.session_cookie(session)
                    payload=json.dumps({"ok":True,"username":name,"role":role,'mfa_setup_required':role=='mfa_setup',**device},ensure_ascii=False).encode();self.send_header("Content-Length",str(len(payload)));self.end_headers();self.wfile.write(payload);return
                except Exception as e:return self.send(400,{"error":str(e)})
            if self.path=="/api/v1/auth/mfa/verify":
                try:
                    if not isinstance(self.connection,ssl.SSLSocket):return self.send(400,{'error':'برای ورود دومرحله‌ای باید پنل را با HTTPS باز کنی.'})
                    data=self.body();challenge=data.get('challenge','');pending=PENDING_LOGINS.get(challenge)
                    if not pending or pending['expires']<time.time():PENDING_LOGINS.pop(challenge,None);return self.send(401,{'error':'درخواست ورود منقضی شده؛ دوباره وارد شو.','restart_login':True})
                    pending['attempts']+=1
                    if pending['attempts']>5:PENDING_LOGINS.pop(challenge,None);return self.send(429,{'error':'تعداد تلاش‌ها زیاد شد؛ دوباره وارد شو.'})
                    with db() as c:
                        c.execute('BEGIN IMMEDIATE');row=c.execute('SELECT role,digest,totp_secret,totp_enabled,totp_last_step,recovery_codes FROM accounts WHERE name=?',(pending['name'],)).fetchone()
                        if not row or not row['totp_enabled']:PENDING_LOGINS.pop(challenge,None);return self.send(401,{'error':'احراز هویت دومرحله‌ای در این حساب فعال نیست.','restart_login':True})
                        if not hmac.compare_digest(pending.get('auth_stamp',''),_device_stamp(row)):
                            PENDING_LOGINS.pop(challenge,None)
                            return self.send(401,{'error':'درخواست ورود منقضی شده؛ دوباره وارد شو.','restart_login':True})
                        last_step=row['totp_last_step'];secret=_mfa_open(row['totp_secret']);matched=_totp_match(secret,data.get('code',''),last_step)
                        if matched=='replay':return self.send(401,{'error':'این کد قبلاً استفاده شده؛ صبر کن کد برنامه عوض شود و کد تازه را وارد کن.'})
                        if matched is not None:c.execute('UPDATE accounts SET totp_last_step=? WHERE name=?',(matched,pending['name']))
                        else:
                            codes=json.loads(row['recovery_codes'] or '[]');remaining=_recovery_consume(codes,data.get('code',''))
                            if remaining is None:return self.send(401,{'error':'کد برنامه نادرست است؛ کد تازه را وارد کن یا از کد بازیابی استفاده کن.'})
                            c.execute('UPDATE accounts SET recovery_codes=? WHERE name=?',(json.dumps(remaining),pending['name']))
                    PENDING_LOGINS.pop(challenge,None);session=_new_session(pending['name'],row['role'],True)
                    device=self.mobile_device(pending['name'],row['role'],pending.get('auth_stamp',''),pending.get('remember_device'),session)
                    self.send_response(200);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.session_cookie(session)
                    payload=json.dumps({'ok':True,'username':pending['name'],'role':row['role'],**device}).encode();self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload);return
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/auth/logout":
                # Some clients POST {}. Closing TLS with unread request bytes
                # can reset the socket before the logout response is delivered.
                try:
                    length=int(self.headers.get('Content-Length','0'))
                    if not 0<=length<=65536 or (length and len(self.rfile.read(length))!=length):
                        return self.send(400,{'error':'invalid logout body'})
                except (ValueError,OSError):
                    return self.send(400,{'error':'invalid logout body'})
                from http.cookies import SimpleCookie
                cookie=SimpleCookie(self.headers.get("Cookie",""));m=cookie.get("tunnelmgr_session")
                if m:
                    old=SESSIONS.pop(m.value,None)
                    if old and old.get('device_hash'):
                        with db() as c:c.execute('DELETE FROM mobile_admin_devices WHERE token_hash=?',(old['device_hash'],))
                self.send_response(200);self.send_header("Content-Type","application/json");self.send_header("Set-Cookie","tunnelmgr_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"+('; Secure' if isinstance(self.connection,ssl.SSLSocket) else ''));self.send_header("Cache-Control","no-store");self.send_header("Content-Length","11");self.end_headers();self.wfile.write(b'{"ok":true}');return
            if self.path==MMD_PROVIDER+'/users/search':
                if not self.ava_service_admin(self.role()) or not self.same_origin_ava():
                    return self.reject_ava_customer_post(403,'Web admin over same-origin HTTPS required')
                if not server_rows():
                    return self.reject_ava_customer_post(404,'Ava Service is available on the central panel only')
                if len(self.headers.get_all('Content-Length',[]))!=1:
                    return self.reject_ava_customer_post(400,'Invalid request')
                if not mmd_provider.search_slots.acquire(blocking=False):
                    return self.reject_ava_customer_post(503,'Service busy')
                try:
                    self.close_connection=True
                    self.connection.settimeout(4)
                    return self.send(200,mmd_provider.search(self.ava_body(3072)))
                except AvaFailure as error:return self.ava_error(error)
                except MmdError as error:return self.send(error.status,{'error':str(error)})
                except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
                finally:mmd_provider.search_slots.release()
            if self.path==MMD_PROVIDER:
                role=self.role()
                if not self.ava_service_admin(role) or not self.same_origin_ava():
                    return self.reject_ava_customer_post(403,'Web admin over same-origin HTTPS required')
                if not server_rows():
                    return self.reject_ava_customer_post(404,'Ava Service is available on the central panel only')
                try:return self.send(200,mmd_provider.update(self.ava_body()))
                except AvaFailure as error:return self.ava_error(error)
                except MmdError as error:return self.send(error.status,{'error':str(error)})
                except sqlite3.Error:return self.send(503,{'error':'Service temporarily unavailable'})
            if self.path==MMD_ROUTE:
                role=self.role()
                if not self.ava_service_admin(role) or not self.same_origin_ava():
                    return self.reject_ava_customer_post(403,'Web admin over same-origin HTTPS required')
                if not server_rows():
                    return self.reject_ava_customer_post(404,'Ava Service is available on the central panel only')
                try:return self.send(200,ava_mmd.update(self.ava_body()))
                except AvaFailure as error:return self.ava_error(error)
                except MmdError as error:return self.send(error.status,{'error':str(error)})
            if self.path=="/api/v1/settings/ava-service/pasarguard":
                # Consume the bounded POST body before sending a TLS rejection, but
                # only parse it after the browser administrator checks pass.
                try:
                    size=int(self.headers.get('Content-Length','0'))
                    if self.headers.get('Transfer-Encoding') or not 1<=size<=4096:raise ValueError()
                    raw=self.rfile.read(size)
                    if len(raw)!=size:raise ValueError()
                except (ValueError,OSError):
                    self.close_connection=True
                    return self.send(400,{'error':'Invalid credential request'})
                role=self.role()
                if not role:return self.send(401,{'error':'Sign in required'})
                if not self.ava_service_admin(role):return self.send(403,{'error':'Web admin over HTTPS required'})
                if not server_rows():return self.send(404,{'error':'Ava Service is available on the central panel only'})
                origin=self.headers.get('Origin','')
                host=self.headers.get('Host','')
                if not host or origin not in ('https://'+host,'https://'+host.removesuffix(':443')) or self.headers.get_content_type()!='application/json':
                    return self.send(403,{'error':'Same-origin JSON required'})
                try:
                    revision=pasarguard_credential.sync_connection()[2]
                    status=pasarguard_credential.update(json.loads(raw))
                    if pasarguard_credential.sync_connection()[2]!=revision:
                        ava_subscriptions.sync_wake.set()
                except CredentialStorageError:
                    return self.send(503,{'error':'Credential storage unavailable'})
                except (ValueError,TypeError):
                    return self.send(400,{'error':'Invalid credential request'})
                return self.send(200,status)
            if self.path in ("/api/v1/mesh/wg-consent-identities",
                             "/api/v1/mesh/wg-consent-trust",
                             "/api/v1/mesh/wg-consent-trustfile",
                             "/api/v1/mesh/wg-consent-ready",
                             "/api/v1/mesh/wg-consent-preview",
                             "/api/v1/mesh/wg-consent-remove",
                             "/api/v1/mesh/wg-consent-restore",
                             "/api/v1/mesh/wg-consent-review",
                             "/api/v1/mesh/wg-consent-enable",
                             "/api/v1/mesh/wg-consent-cancel",
                             "/api/v1/mesh/routed-apply",
                             "/api/v1/mesh/routed-apply-status",
                             "/api/v1/mesh/routed-apply-cancel",
                             "/api/v1/mesh/routed-delete"):
                try:
                    size=int(self.headers.get('Content-Length','0'))
                    limit=65536 if self.path.endswith('-trustfile') else 1024
                    if self.headers.get('Transfer-Encoding') or not 1<=size<=limit:
                        raise ValueError()
                    raw=self.rfile.read(size)
                    if len(raw)!=size:
                        raise ValueError()
                except (ValueError,OSError):
                    self.close_connection=True
                    return self.send(400,{'error':'Invalid Mesh maintenance request'})
                role=self.role()
                if not role:
                    return self.send(401,{'error':'Sign in required'})
                if (not self.ava_service_admin(role) or not self.same_origin_ava()
                        or self.headers.get_content_type()!='application/json'):
                    return self.send(403,{'error':'Same-origin HTTPS web administrator required'})
                try:
                    body=json.loads(raw)
                    if not isinstance(body,dict):
                        raise ValueError('Invalid Mesh maintenance request')
                    if self.path.startswith('/api/v1/mesh/wg-consent-'):
                        session=self.session()
                        def authorized():
                            return self.session() is session and self.ava_service_admin(self.role())
                        try:
                            if not session or not authorized():
                                return self.send(403,{'error':'Web administrator required'})
                            reply=mesh_consent_request(self.path.rsplit('-',1)[1],body,session,authorized)
                        except mesh_panel.Notice as exc:
                            return self.send(409,{'error':str(exc)})
                        except ValueError as exc:
                            message=str(exc) if str(exc) in (enrollment.STALE,enrollment.BUSY) else 'فهرست نودها معتبر نیست. مقصدها و تعداد نودها را بررسی کنید.'
                            return self.send(409,{'error':message})
                        except Exception:
                            return self.send(503,{'error':'نتیجه قطعی نیست. وضعیت مجوزها را دوباره بررسی کنید.'})
                        return self.send(200,reply)
                    if self.path=="/api/v1/mesh/routed-delete":
                        return self.send(409,{'error':'Unrestricted Mesh deletion is disabled; exact ownership and a rollback plan are required.'})
                    if self.path.endswith(('-status','-cancel')):
                        if set(body)-{'id'} or ('id' in body and not (
                                isinstance(body['id'],str) and 1<=len(body['id'])<=64)):
                            raise ValueError('Invalid Mesh job ID')
                        if self.path.endswith('-status'):
                            return self.send(200,ROUTED_MESH_APPLY_OPERATION.status(body.get('id')))
                        return self.send(200,ROUTED_MESH_APPLY_OPERATION.cancel(body.get('id')))
                    _require_mesh_controller()
                    if set(body) not in ({'ticket','confirm'},{'ticket','confirm','generation'}):
                        raise ValueError(enrollment.STALE)
                    session=self.session()
                    def authorized_build():
                        return self.session() is session and self.ava_service_admin(self.role())
                    try:
                        reply=mesh_consent_request('build',body,session,authorized_build)
                    except Exception:
                        return self.send(409,{'error':enrollment.STALE})
                    return self.send(202,reply)
                except (ValueError,TypeError,RuntimeError) as error:
                    return self.send(400,{'error':str(error)[:250]})
            if self.path in ("/api/v1/mesh/routed-wireguard-preflight",
                             "/api/v1/mesh/routed-wireguard-apply",
                             "/api/v1/mesh/routed-wireguard-apply-status",
                             "/api/v1/mesh/routed-wireguard-migration-stage-preflight",
                             "/api/v1/mesh/routed-wireguard-migration-stage",
                             "/api/v1/mesh/routed-wireguard-migration-stage-status",
                             "/api/v1/mesh/routed-wireguard-migration-pause",
                             "/api/v1/mesh/routed-wireguard-migration-pause-status"):
                try:
                    size=int(self.headers.get('Content-Length','0'))
                    if self.headers.get('Transfer-Encoding') or not 1<=size<=1024:
                        raise ValueError()
                    raw=self.rfile.read(size)
                    if len(raw)!=size:
                        raise ValueError()
                except (ValueError,OSError):
                    self.close_connection=True
                    return self.send(400,{'error':'Invalid WireGuard Mesh lab request'})
                role=self.role()
                if not role:
                    return self.send(401,{'error':'Sign in required'})
                if (not self.ava_service_admin(role) or not self.same_origin_ava()
                        or self.headers.get_content_type()!='application/json'):
                    return self.send(403,{'error':'Same-origin HTTPS web administrator required'})
                try:
                    body=json.loads(raw)
                    if not isinstance(body,dict):
                        raise ValueError('Invalid WireGuard Mesh lab request')
                    from mesh_wg_profile import require_lab_opt_in,require_legacy_pause_opt_in,require_migration_opt_in
                    migration='-migration-stage' in self.path
                    pause='-migration-pause' in self.path
                    if pause:
                        require_legacy_pause_opt_in()
                        job=ROUTED_MESH_WG_PAUSE_LEGACY_OPERATION
                    elif migration:
                        require_migration_opt_in()
                        job=ROUTED_MESH_WG_MIGRATION_OPERATION
                    else:
                        if self.path.endswith('-preflight'):
                            _require_mesh_controller()
                        else:
                            require_lab_opt_in()
                        job=ROUTED_MESH_WG_LAB_OPERATION
                    if self.path.endswith('-status'):
                        if set(body)-{'id'} or ('id' in body and not isinstance(body['id'],str)):
                            raise ValueError('Invalid WireGuard Mesh lab job')
                        return self.send(200,job.status(body.get('id')))
                    if body:
                        raise ValueError('A server-derived Mesh topology is required')
                    if self.path.endswith('-preflight'):
                        return self.send(200,routed_mesh_wireguard_preflight(static=True,migrate=True) if migration
                                         else routed_mesh_wireguard_preflight(static=True))
                    if not migration and not pause:
                        return self.send(409,{'error':enrollment.STALE})
                    return self.send(202,MESH_CONSENT.start(job,self.session()["name"]))
                except (ValueError,TypeError,RuntimeError) as error:
                    return self.send(400,{'error':str(error)[:250]})
            role=self.role()
            if not role:return self.send(401,{"error":"unauthorized"})
            if role==MANAGER_ROLE:
                # A bounded drain avoids a TLS reset while rejecting a forbidden endpoint.
                try:
                    length=int(self.headers.get('Content-Length','0'))
                    if self.headers.get('Transfer-Encoding') or not 0<=length<=4096:
                        self.close_connection=True
                    elif length:
                        self.rfile.read(length)
                except (ValueError,OSError):
                    self.close_connection=True
                return self.send(403,{"error":"فقط بخش تمدید کاربران خودت در دسترس است."})
            if role in ('mfa_setup','mfa_verify') and self.path!='/api/v1/auth/mfa' and not (role=='mfa_setup' and self.path=='/api/v1/settings/panel-tls'):
                return self.send(403,{'error':'Complete multi-factor authentication before using the panel'})
            retry_match=re.fullmatch(r"/api/v1/tunnels/([a-z0-9][a-z0-9_-]{0,47})/retry-update",self.path)
            if retry_match:
                if role!='admin':return self.send(403,{'error':'admin role required'})
                try:
                    import tunnel_lifecycle
                    result=tunnel_lifecycle.retry_pending(sys.modules[__name__],retry_match[1])
                    queue_mesh_reconcile('tunnel-changed:'+retry_match[1],urgent=True)
                    return self.send(200,result)
                except Exception as error:return self.send(409,{'ok':False,'error':str(error)[:1200],
                    'runtime_state':'not_verified_up','pending_update':True})
            if self.path=="/api/v1/mesh/layout":
                if role not in ('admin','operator'):return self.send(403,{'error':'insufficient permissions'})
                if not server_rows():return self.send(403,{'error':'Mesh layout is managed by the central panel'})
                try:return self.send(200,store_mesh_layout(self.body()))
                except (OSError,ValueError,TypeError) as error:return self.send(400,{'error':str(error)[:180]})
            if self.path=="/api/v1/auth/mfa":
                try:
                    if not isinstance(self.connection,ssl.SSLSocket):return self.send(400,{'error':'برای فعال‌سازی یا مدیریت TOTP باید پنل را با HTTPS باز کنی.'})
                    data=self.body();session=self.session();name=session['name'];action=data.get('action')
                    if role=='mfa_verify' and action!='verify-session':return self.send(403,{'error':'Complete multi-factor authentication before changing account security'})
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
                            if needs_totp_setup(name,row['role']):raise ValueError('برای مدیر، ورود دومرحله‌ای اجباری است.')
                            if not verify_password(data.get('current_password',''),row['digest']):raise ValueError('گذرواژهٔ فعلی درست نیست.')
                            matched=_totp_match(_mfa_open(row['totp_secret']),data.get('code',''),row['totp_last_step'])
                            if matched=='replay':raise ValueError('این کد قبلاً استفاده شده؛ کد تازه را وارد کن.')
                            if not row['totp_enabled'] or matched is None:raise ValueError('کد برنامه درست نیست یا قبلاً استفاده شده.')
                            c.execute("UPDATE accounts SET totp_secret='',totp_pending='',totp_pending_at=0,totp_enabled=0,totp_last_step=-1,recovery_codes='[]' WHERE name=?",(name,))
                            for token,entry in list(SESSIONS.items()):
                                if entry.get('name')==name and entry is not session:SESSIONS.pop(token,None)
                            for challenge,entry in list(PENDING_LOGINS.items()):
                                if entry.get('name')==name:PENDING_LOGINS.pop(challenge,None)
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
                # A bot token can mint Telegram identity. Never let a Telegram
                # session acquire ownership of that token or its own allowlist.
                if not self.ava_service_admin(role) or not self.same_origin_ava():
                    return self.reject_ava_customer_post(403,'مدیر کل وب با درخواست HTTPS از همین پنل لازم است.')
                try:
                    data=self.ava_body()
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
                    result={'ok':True}
                    if 'palette' in data:result['palette']=set_account_theme(session['name'],data['palette'])
                    if 'layout_theme' in data:result['layout_theme']=set_account_layout_theme(session['name'],data['layout_theme'])
                    return self.send(200,result)
                except Exception as e:return self.send(400,{'error':str(e)})
            if self.path=="/api/v1/servers/resources":
                if role!="admin":return self.send(403,{"error":"admin role required"})
                try:
                    data=self.body();server_id=data.get('server_id','');enabled=data.get('telegram_resources_enabled');metrics=data.get('telegram_resource_metrics')
                    if not isinstance(server_id,str) or (enabled is not None and not isinstance(enabled,bool)) or (metrics is not None and not isinstance(metrics,list)):raise ValueError('تنظیم گزارش منابع نامعتبر است')
                    if enabled is not None:set_resource_report_enabled(server_id,enabled)
                    if metrics is not None:set_resource_report_metrics(server_id,metrics)
                    settings,metrics=resource_report_config();selected=metrics.get(server_id,list(RESOURCE_REPORT_METRICS))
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
                    cleanup={"removed_backends":0,"removed_rules":0,"refreshed_backends":0}
                    if action in ("create","update","delete","set-enabled"):
                        cleanup=refresh_forward_server_before_write_locked(server_id)
                    if action=="set-enabled":
                        return self.send(200,set_forward_enabled(ident,server_id,data.get("enabled")))
                    if action in ("create","update"):
                        config=normalize_forward(data,server_id,allow_missing_backends=action=="update")
                        current=forward_rows();exists=next((x for x in current if x["id"]==config["id"]),None)
                        if action=="create" and exists:raise ValueError("این شناسه از قبل ثبت شده است")
                        if action=="update" and (not exists or exists.get("server_id","local")!=server_id):raise ValueError("قانون پورت‌فوروارد روی این سرور پیدا نشد")
                        if exists and "enabled" not in data:config["enabled"]=exists.get("enabled",True)
                        desired=[x for x in current if x.get("server_id","local")==server_id and x["id"]!=config["id"]]+[config]
                        applied=apply_forward_set(server_id,desired,strict_rule_ids=[config["id"]])
                        with db() as c:c.execute("INSERT INTO port_forwards(id,config) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config",(config["id"],json.dumps(config)))
                        return self.send(201 if action=="create" else 200,{"ok":True,"item":config,"ha_cleanup":cleanup,"ha_apply":applied})
                    if action=="delete":
                        if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError("شناسهٔ قانون نامعتبر است")
                        current=forward_rows();existing=next((x for x in current if x["id"]==ident),None)
                        if not existing or existing.get("server_id","local")!=server_id:raise ValueError("قانون پورت‌فوروارد روی این سرور پیدا نشد")
                        desired=[x for x in current if x.get("server_id","local")==server_id and x["id"]!=ident]
                        applied=apply_forward_set(server_id,desired,strict_rule_ids=[])
                        with db() as c:c.execute("DELETE FROM port_forwards WHERE id=?",(ident,))
                        return self.send(200,{"ok":True,"ha_apply":applied})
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
            if self.path=="/api/v1/servers/self-route":
                if role!="admin" or server_rows():return self.send(403,{'error':'managed slave admin required'})
                try:return self.send(202,mesh_self_route.enqueue(BASE,self.body()))
                except (OSError,ValueError,TypeError) as error:return self.send(400,{'error':str(error)[:180]})
            host_rewrite_retry=re.fullmatch(r"/api/v1/servers/([a-z0-9][a-z0-9_-]{0,47})/host-rewrite/retry",self.path)
            if host_rewrite_retry:
                if role!='admin':return self.send(403,{'error':'admin role required'})
                try:return self.send(200,retry_server_host_rewrite(host_rewrite_retry[1]))
                except (OSError,ValueError,RuntimeError,TypeError) as error:return self.send(400,{'error':str(error)[:500]})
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
            server_action=re.fullmatch(r"/api/v1/servers/([a-z0-9][a-z0-9_-]{0,47})/(test|install|ipsec-preflight)",self.path)
            if server_action:
                if role!="admin":return self.send(403,{"error":"admin role required"})
                srv=next((x for x in server_rows() if x["id"]==server_action[1]),None)
                if not srv:return self.send(404,{"error":"server not found"})
                try:
                    if server_action[2]=="test":
                        p=subprocess.run(ssh_argv(srv)+["true"],capture_output=True,text=True,timeout=20)
                        if p.returncode:raise RuntimeError((p.stderr or p.stdout)[-1200:])
                        return self.send(200,{"ok":True,"reachable":True})
                    if server_action[2]=="ipsec-preflight":return self.send(200,remote_ipsec_preflight(srv))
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
                    entry=self.session() or {}
                    if action!="list" and (entry.get('telegram_id') or entry.get('name')=='avatun-telegram'):
                        return self.send(403,{'error':'Telegram sessions cannot change web accounts'})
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
                    return self.send(202,request_mesh_status_refresh(force=True))
                if self.path=="/api/v1/mesh/routed-status-operation":
                    return self.send(200,ROUTED_MESH_STATUS_OPERATION.status())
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
            message=re.sub(r'/ava/(mmd/)?sub/[A-Za-z0-9_-]+',r'/ava/\1sub/[redacted]',message)
            message=re.sub(r"(?i)(password|token|secret)=([^&\s]+)",r"\1=[redacted]",message)
            print("api:",message,file=sys.stderr)
    print(f"API on http://{host}:{port} and https://{host}:{port}; password authentication enabled",flush=True)
    db().close()
    threading.Thread(target=panel_assistant.history_sweep,args=(sys.modules[__name__],),
                     name="assistant-history-expiry",daemon=True).start()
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
    threading.Thread(target=mesh_status_refresh_loop,name="mesh-status-refresh",daemon=True).start()
    threading.Thread(target=mesh_view_sync_loop,name="mesh-view-sync",daemon=True).start()
    http_server=ThreadingHTTPServer((host,port),H)
    threading.Thread(target=ava_subscriptions.sync_loop,args=(server_rows,),
                     name="ava-pasarguard-sync",daemon=True).start()
    threading.Thread(target=mmd_provider.sync_loop,args=(server_rows,),
                     name="ava-mmd-sync",daemon=True).start()
    http_server.serve_forever()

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
