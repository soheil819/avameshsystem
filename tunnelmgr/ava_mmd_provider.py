"""Read-only Sir-MmD/vpn-ui management connector and per-account subscription gateway."""
from dataclasses import dataclass, field
from datetime import datetime, timezone
from hashlib import sha256
from html import escape
import hmac
import http.client
from http.cookies import CookieError, SimpleCookie
import json
import re
import secrets
import ssl
import sqlite3
from threading import BoundedSemaphore, Lock
import time
from unicodedata import normalize
from urllib.parse import quote, urlencode, urlsplit

from ava_mmd import ARTIFACT, MAX_BODY, MmdError, _Links, _origin
from ava_service import CredentialStore, _PinnedHttps

ROUTE='/api/v1/settings/ava-service/mmd-provider'
PUBLIC='/ava/mmd/sub/'
SAFE_TOKEN=re.compile(r'[A-Za-z0-9_-]{1,256}')
AVA_TOKEN=re.compile(r'[A-Za-z0-9_-]{43}')
PREFIX=re.compile(r'(?:/[A-Za-z0-9_-]{1,80}){0,6}')
MAX_API=8*1024*1024
PAGE=75
SYNC_INTERVAL=60
SYNC_MAX_BACKOFF=300
_SEARCH_CHARS=str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك','01234567890123456789یک')


def _search_text(value):
    return normalize('NFC',value).translate(_SEARCH_CHARS).casefold()


def migrate(c):
    c.execute("""CREATE TABLE IF NOT EXISTS ava_mmd_accounts(
        id INTEGER PRIMARY KEY, scope TEXT NOT NULL, upstream_id INTEGER NOT NULL,
        name TEXT NOT NULL, enabled INTEGER NOT NULL, seen INTEGER NOT NULL,
        source_hash TEXT NOT NULL, source_cipher BLOB NOT NULL,
        token_hash TEXT UNIQUE, token_cipher BLOB, revoked INTEGER NOT NULL DEFAULT 0,
        UNIQUE(scope,upstream_id,name))""")
    columns={row[1] for row in c.execute('PRAGMA table_info(ava_mmd_accounts)')}
    for column in ('used_bytes','quota_bytes','expiry_ms'):
        if column not in columns:
            c.execute('ALTER TABLE ava_mmd_accounts ADD COLUMN '+column+' INTEGER')
    c.execute('CREATE INDEX IF NOT EXISTS ava_mmd_account_list ON ava_mmd_accounts(scope,seen,name,id)')


def _address(value, *, subscription=False):
    if (not isinstance(value,str) or not re.fullmatch(r'[!-~]{1,600}',value)
            or any(v in value for v in '%\\#@?')):
        raise MmdError(400,'آدرس HTTPS تنظیمات MMD معتبر نیست.')
    try:
        parts=urlsplit(value)
        origin=_origin(f'{parts.scheme}://{parts.netloc}')
    except (ValueError,TypeError):
        raise MmdError(400,'آدرس HTTPS تنظیمات MMD معتبر نیست.') from None
    path=parts.path.rstrip('/')
    if not PREFIX.fullmatch(path) or subscription and not path.endswith('/sub'):
        raise MmdError(400,'مسیر پنل یا مسیر اشتراک MMD معتبر نیست.')
    return origin,path


def _cookie(value):
    if isinstance(value,str):
        value=value.strip().removeprefix('vpn-ui=')
        if re.fullmatch(r'[A-Za-z0-9_.\-+/=%]{20,2048}',value):
            return value
    raise MmdError(400,'مقدار کوکی نشست vpn-ui معتبر نیست.')


def _request(origin,path,accept,limit,*,session=None,form=None):
    parts=urlsplit(origin)
    try:
        conn=_PinnedHttps(parts.hostname, port=parts.port or 443,
                          timeout=5,context=ssl.create_default_context())
        try:
            headers={'Accept':accept,'Accept-Encoding':'identity','Connection':'close',
                     'User-Agent':'Mozilla/5.0 (AvaMeshSystem MMD gateway)'}
            if session:
                headers.update({'Cookie':'vpn-ui='+session,'X-Requested-With':'XMLHttpRequest'})
            if form is None:
                conn.request('GET',path,headers=headers)
            else:
                headers.update({'Content-Type':'application/x-www-form-urlencoded',
                                'X-Requested-With':'XMLHttpRequest','Cache-Control':'no-store'})
                conn.request('POST',path,body=urlencode(form).encode('ascii'),headers=headers)
            response=conn.getresponse()
            mime=response.getheader('Content-Type','').split(';',1)[0].strip().lower()
            if response.status in (401,403,404) and session:
                raise MmdError(409,'نشست MMD منقضی شده یا دسترسی خواندن کاربر مجاز نیست.')
            if response.status!=200:
                raise MmdError(502,'پاسخ معتبر از MMD نرسید.')
            data=response.read(limit+1)
            if len(data)>limit:
                raise MmdError(502,'پاسخ MMD از حد مجاز بزرگ‌تر است.')
            if form is not None:
                return data,mime,[value for name,value in response.getheaders() if name.lower()=='set-cookie']
            return data,mime
        finally:
            conn.close()
    except ssl.SSLCertVerificationError:
        raise MmdError(502,'گواهی HTTPS پنل MMD معتبر نیست؛ با دامنهٔ درج‌شده روی گواهی وصل شو.') from None
    except (OSError,http.client.HTTPException,ValueError) as error:
        if isinstance(error,MmdError):
            raise
        raise MmdError(502,'ارتباط امن با MMD برقرار نشد.') from None


def _login(origin,path,username,password,code=''):
    if (not isinstance(username,str) or not 1<=len(username)<=128 or not username.isprintable()
            or not isinstance(password,str) or not 1<=len(password)<=512 or not password.isprintable()
            or not isinstance(code,str) or code and not re.fullmatch(r'[0-9]{6}',code)):
        raise MmdError(400,'نام کاربری، رمز یا کد دومرحله‌ای MMD معتبر نیست.')
    form={'username':username,'password':password}
    if code:
        form['twoFactorCode']=code
    raw,mime,cookies=_request(origin,path+'/login','application/json',16384,form=form)
    try:
        result=json.loads(raw)
        if mime!='application/json' or not isinstance(result,dict):
            raise ValueError()
    except (ValueError,UnicodeError):
        raise MmdError(502,'پاسخ ورود MMD معتبر نیست.') from None
    if result.get('success') is not True:
        detail=result.get('obj')
        if not code and isinstance(detail,dict) and detail.get('twoFactorRequired') is True:
            raise MmdError(409,'برای ورود به MMD نام کاربری، رمز و کد دومرحله‌ای را وارد کن.')
        raise MmdError(409,'MMD اطلاعات ورود را نپذیرفت.')
    try:
        values=[]
        for header in cookies:
            parsed=SimpleCookie()
            parsed.load(header)
            cookie=parsed.get('vpn-ui')
            if cookie is not None and cookie['httponly']:
                values.append(_cookie(cookie.value))
        if len(values)==1:
            return values[0]
    except (MmdError,CookieError,ValueError):
        pass
    raise MmdError(502,'نشست معتبر پس از ورود از MMD دریافت نشد.')


def _account(item):
    if not isinstance(item,dict):
        raise MmdError(502,'اطلاعات کاربران MMD معتبر نیست.')
    ident,name,source=item.get('id'),item.get('email'),item.get('subId')
    enabled=item.get('enable')
    if (type(ident) is not int or not 1<=ident<=2**53-1 or not isinstance(name,str)
            or not 1<=len(name)<=255 or any(x in name for x in '/?#\\%') or not name.isprintable()
            or type(enabled) is not bool):
        raise MmdError(502,'اطلاعات کاربران MMD معتبر نیست.')
    if source in (None,''):
        return None
    if not isinstance(source,str) or not SAFE_TOKEN.fullmatch(source):
        raise MmdError(502,'شناسهٔ اشتراک یکی از کاربران MMD قابل استفاده نیست.')
    return ident,name,source,enabled


def _account_metrics(row):
    def number(key,minimum=0):
        value=row.get(key)
        return value if type(value) is int and minimum<=value<=2**53-1 else None
    up,down=number('up'),number('down')
    usage=None if up is None or down is None else min(up+down,2**53-1)
    return usage,number('total'),number('expiryTime',-(2**53-1))


@dataclass(frozen=True)
class BillingSubject:
    """An MMD account and its current upstream owner, not an Ava/PasarGuard identity."""
    panel_scope: str
    local_id: int
    upstream_account_id: int
    upstream_owner_id: int
    name: str
    token_hash: str = field(repr=False)
    source_hash: str = field(repr=False)
    traffic_id: int
    enabled: bool
    used_bytes: int | None
    quota_bytes: int | None
    expiry_ms: int | None
    source: str = field(repr=False)


    @property
    def direct(self):
        return self.upstream_owner_id==0


class MmdProvider:
    def __init__(self,db,state):
        self.db=db
        self.store=CredentialStore(state,'ava-mmd-provider-private')
        self.lock=Lock()
        self.network=Lock()
        self.downloads=BoundedSemaphore(6)
        self.search_slots=BoundedSemaphore(3)
        self.last_downloads={}
        self.sync_problem=None
        self.reauth_blocked_scope=None

    def _cipher(self,create=False):
        self.store._directory(create=create)
        return self.store.wrapping_cipher(create=create)

    def _config(self,required=True):
        try:
            self.store._directory()
            return json.loads(self._cipher().decrypt(self.store._read(self.store.blob,12288)))
        except FileNotFoundError:
            if required:
                raise MmdError(409,'اتصال MMD هنوز تنظیم نشده.') from None
            return None
        except Exception:
            raise MmdError(503,'اطلاعات اتصال MMD قابل خواندن نیست.') from None

    def _save(self,config):
        try:
            blob=self._cipher(create=True).encrypt(json.dumps(config,ensure_ascii=False,separators=(',',':')).encode())
            self.store._write(self.store.blob,blob,replace=True)
        except Exception:
            raise MmdError(503,'ذخیرهٔ امن اتصال MMD ممکن نشد.') from None

    @staticmethod
    def _api(config,endpoint):
        raw,mime=_request(config['admin_origin'],config['admin_path']+'/panel/api/inbounds/'+endpoint,
                          'application/json',MAX_API if endpoint=='list' else 64*1024,session=config['session'])
        try:
            data=json.loads(raw)
            if mime!='application/json' or not isinstance(data,dict) or data.get('success') is not True:
                raise ValueError()
            return data.get('obj')
        except (ValueError,UnicodeError):
            raise MmdError(502,'پاسخ API کاربران MMD معتبر نیست.') from None

    def _collect(self,config):
        inputs=self._api(config,'list')
        if not isinstance(inputs,list) or len(inputs)>2000:
            raise MmdError(502,'فهرست API کاربران MMD معتبر نیست.')
        by_id={}
        secrets_seen={}
        for inbound in inputs:
            if not isinstance(inbound,dict) or not isinstance(inbound.get('clientStats'),list):
                # An incomplete snapshot must not mark existing subscribers unavailable.
                raise MmdError(502,'فهرست کاربران در پاسخ MMD کامل نیست.')
            for row in inbound['clientStats']:
                item=_account(row)
                if item is None:
                    continue
                ident,name,source,enabled=item
                item=(*item,*_account_metrics(row))
                if ident in by_id and by_id[ident]!=item or source in secrets_seen and secrets_seen[source]!=ident:
                    raise MmdError(502,'مالکیت اشتراک در پاسخ MMD یکتا نیست.')
                by_id[ident]=item
                secrets_seen[source]=ident
                if len(by_id)>20000:
                    raise MmdError(502,'تعداد کاربران MMD از حد مجاز بیشتر است.')
        return list(by_id.values())

    def _project(self,config,users):
        cipher=self._cipher(create=True)
        with self.db() as c:
            c.execute('BEGIN IMMEDIATE')
            existing={(r['upstream_id'],r['name']):r for r in c.execute(
                """SELECT id,upstream_id,name,source_hash,seen,enabled,used_bytes,quota_bytes,expiry_ms
                   FROM ava_mmd_accounts WHERE scope=?""",(config['scope'],))}
            for ident,name,source,enabled,used,quota,expiry in users:
                encoded=source.encode()
                source_hash=hmac.new(config['fingerprint_key'].encode(),encoded,sha256).hexdigest()
                prior=existing.pop((ident,name),None)
                if prior is not None and prior['source_hash']==source_hash:
                    values=(1,int(enabled),used,quota,expiry)
                    if values!=tuple(prior[k] for k in ('seen','enabled','used_bytes','quota_bytes','expiry_ms')):
                        c.execute("""UPDATE ava_mmd_accounts
                            SET seen=?,enabled=?,used_bytes=?,quota_bytes=?,expiry_ms=? WHERE id=?""",
                            (*values,prior['id']))
                    continue
                fresh=secrets.token_urlsafe(32).encode()
                token_hash=sha256(fresh).hexdigest()
                c.execute("""INSERT INTO ava_mmd_accounts(scope,upstream_id,name,enabled,seen,source_hash,
                         source_cipher,token_hash,token_cipher,revoked,used_bytes,quota_bytes,expiry_ms)
                    VALUES(?,?,?,?,1,?,?,?,?,0,?,?,?)
                    ON CONFLICT(scope,upstream_id,name) DO UPDATE SET enabled=excluded.enabled,seen=1,
                    source_hash=excluded.source_hash,source_cipher=excluded.source_cipher,
                    token_hash=excluded.token_hash,token_cipher=excluded.token_cipher,
                    used_bytes=excluded.used_bytes,quota_bytes=excluded.quota_bytes,expiry_ms=excluded.expiry_ms,
                    revoked=ava_mmd_accounts.revoked""",
                    (config['scope'],ident,name,int(enabled),source_hash,cipher.encrypt(encoded),
                     token_hash,cipher.encrypt(fresh),used,quota,expiry))
            c.executemany('UPDATE ava_mmd_accounts SET seen=0 WHERE id=?',
                          ((r['id'],) for r in existing.values() if r['seen']))
            self._save(config)  # Storage failure rolls back the user snapshot.
        return len(users)

    def search(self,payload):
        if (set(payload)!={'offset','search'} or type(payload['offset']) is not int
                or not 0<=payload['offset']<=20000 or not isinstance(payload['search'],str)
                or len(payload['search'])>255
                or (payload['search'] and not payload['search'].isprintable())):
            raise MmdError(400,'عبارت یا صفحهٔ جست‌وجوی MMD معتبر نیست.')
        return self.status(payload['offset'],search=_search_text(payload['search'].strip()))

    def status(self,offset=0,*,search=None):
        with self.lock:
            cfg=self._config(required=False)
            extra={'total':0} if search is not None else {}
            if cfg is None:
                return {'configured':False,'admin_base':None,'subscription_base':None,
                        'checked_at':None,'sync_problem':None,'users':[],'next_offset':None,**extra}
            with self.db() as c:
                where='WHERE scope=? AND seen=1'
                params=(cfg['scope'],)
                if search:
                    c.create_function('mmd_search_text',1,_search_text,deterministic=True)
                    where+=""" AND instr(mmd_search_text(name || ' ' || CASE
                        WHEN revoked THEN 'لینک لغو شده' WHEN enabled THEN 'فعال' ELSE 'غیرفعال' END),?)>0"""
                    params+=(search,)
                rows=c.execute(f"""SELECT id,name,enabled,revoked,used_bytes,quota_bytes,expiry_ms
                  FROM ava_mmd_accounts {where} ORDER BY name,id LIMIT ? OFFSET ?""",
                  (*params,PAGE+1,offset)).fetchall()
                if search is not None:
                    extra['total']=c.execute(f'SELECT count(*) FROM ava_mmd_accounts {where}',params).fetchone()[0]
            return {'configured':True,'admin_base':cfg['admin_origin']+cfg['admin_path'],
                    'subscription_base':cfg['sub_origin']+cfg['sub_path'],'checked_at':cfg.get('checked_at'),
                    'sync_problem':self.sync_problem,
                    'users':[{'id':r['id'],'name':r['name'],'enabled':bool(r['enabled']),
                              'revoked':bool(r['revoked']),'used_bytes':r['used_bytes'],
                              'quota_bytes':r['quota_bytes'],'expiry_ms':r['expiry_ms']} for r in rows[:PAGE]],
                    'next_offset':offset+PAGE if len(rows)>PAGE else None,**extra}

    def update(self,payload):
        action=payload.get('action')
        if action in ('configure','login','sync'):
            if not self.network.acquire(blocking=False):
                raise MmdError(503,'همگام‌سازی MMD در حال اجراست.')
            try:
                return self._sync(payload)
            finally:
                self.network.release()
        if action=='clear' and set(payload)=={'action'}:
            with self.lock:
                try:
                    self.store.clear()
                    self.reauth_blocked_scope=self.sync_problem=None
                except OSError:
                    raise MmdError(503,'حذف تنظیمات MMD ممکن نشد.') from None
            return {'ok':True}
        if action not in ('reveal','revoke','rotate') or set(payload)!={'action','id'} or type(payload['id']) is not int or not 1<=payload['id']<=2**63-1:
            raise MmdError(400,'عملیات MMD معتبر نیست.')
        with self.lock:
            cfg=self._config()
            with self.db() as c:
                c.execute('BEGIN IMMEDIATE')
                row=c.execute('SELECT * FROM ava_mmd_accounts WHERE scope=? AND id=? AND seen=1',
                              (cfg['scope'],payload['id'])).fetchone()
                if row is None:
                    raise MmdError(404,'کاربر MMD پیدا نشد.')
                if action=='revoke':
                    c.execute('UPDATE ava_mmd_accounts SET revoked=1,token_hash=NULL,token_cipher=NULL WHERE id=?',(row['id'],))
                    return {'ok':True}
                if action=='reveal' and row['revoked']:
                    raise MmdError(409,'لینک این کاربر لغو شده است.')
                if action=='rotate' and not row['enabled']:
                    raise MmdError(409,'اشتراک این کاربر فعال نیست.')
                try:
                    cipher=self._cipher()
                    if action=='rotate':
                        token=secrets.token_urlsafe(32)
                        raw=token.encode()
                        c.execute("""UPDATE ava_mmd_accounts SET revoked=0,token_hash=?,token_cipher=? WHERE id=?""",
                                  (sha256(raw).hexdigest(),cipher.encrypt(raw),row['id']))
                    else:
                        token=cipher.decrypt(row['token_cipher']).decode('ascii')
                except Exception:
                    raise MmdError(503,'لینک این کاربر قابل خواندن نیست.') from None
                return {'path':PUBLIC+token}

    def _sync(self,payload,*,background=False):
        action=payload.get('action')
        with self.lock:
            prior=self._config(required=False)
        required={'action','admin_base','subscription_base'}
        fields=set(payload)
        if (action=='configure' and fields==required|{'session'}
                or action=='login' and fields==required|{'username','password','code'}):
            ao,ap=_address(payload['admin_base'])
            so,sp=_address(payload['subscription_base'],subscription=True)
            credentials=None
            if action=='login':
                username,password,code=(payload.pop(k) for k in ('username','password','code'))
                session=_login(ao,ap,username,password,code)
                credentials={'username':username,'password':password,'used_2fa':bool(code)}
            else:
                session=_cookie(payload['session'])
            scope=secrets.token_urlsafe(18)
            fingerprint_key=secrets.token_urlsafe(32)
            if prior and (ao,ap,so,sp)==tuple(prior[k] for k in ('admin_origin','admin_path','sub_origin','sub_path')):
                scope=prior['scope']
                fingerprint_key=prior['fingerprint_key']
            cfg={'admin_origin':ao,'admin_path':ap,'sub_origin':so,'sub_path':sp,
                 'session':session,'scope':scope,'fingerprint_key':fingerprint_key}
            if credentials is not None:
                cfg['login']=credentials
        elif action=='sync' and set(payload)=={'action'} and prior:
            cfg=dict(prior)
        elif background and action=='sync' and not prior:
            return None
        else:
            raise MmdError(400,'تنظیمات اتصال MMD ناقص است.')
        try:
            users=self._collect(cfg)
        except MmdError as error:
            # Never refresh from a public download. On background failure,
            # suppress repeated invalid-password attempts until an admin reconnects.
            credentials=cfg.get('login')
            if action!='sync' or error.status!=409 or not credentials or credentials.get('used_2fa'):
                raise
            if background and self.reauth_blocked_scope==cfg['scope']:
                raise
            try:
                cfg['session']=_login(cfg['admin_origin'],cfg['admin_path'],
                                      credentials['username'],credentials['password'])
                users=self._collect(cfg)
            except MmdError as refresh_error:
                if refresh_error.status==409:
                    self.reauth_blocked_scope=cfg['scope']
                raise
        cfg['checked_at']=datetime.now(timezone.utc).isoformat()
        with self.lock:
            if self._config(required=False)!=prior:
                raise MmdError(409,'تنظیمات MMD همزمان تغییر کرده؛ دوباره تلاش کن.')
            count=self._project(cfg,users)
            self.reauth_blocked_scope=self.sync_problem=None
        return {'ok':True,'count':count}

    def sync_loop(self,is_central,*,wait=time.sleep):
        delay=SYNC_INTERVAL
        while True:
            wait(delay)
            if not self.network.acquire(blocking=False):
                continue
            try:
                if is_central():
                    self._sync({'action':'sync'},background=True)
                delay=SYNC_INTERVAL
            except (MmdError,sqlite3.Error) as error:
                # The last good inventory stays visible. Never persist provider errors or secrets.
                with self.lock:
                    self.sync_problem=('reauth' if isinstance(error,MmdError) and error.status==409
                                       else 'unavailable')
                delay=min(delay*2,SYNC_MAX_BACKOFF)
            finally:
                self.network.release()

    def customer_status(self, token):
        """Read Core's reconciled snapshot, including disabled subscriptions eligible for review."""
        if not AVA_TOKEN.fullmatch(token):
            raise MmdError(404,'Subscription not found')
        digest=sha256(token.encode()).hexdigest()
        with self.lock:
            cfg=self._config(required=False)
            if not cfg:
                raise MmdError(404,'Subscription not found')
            with self.db() as c:
                row=c.execute("""SELECT name,enabled,used_bytes,quota_bytes,expiry_ms
                    FROM ava_mmd_accounts WHERE scope=? AND token_hash=? AND seen=1 AND revoked=0""",
                    (cfg['scope'],digest)).fetchone()
        if row is None:
            raise MmdError(404,'Subscription not found')
        return {**self.customer_metrics(bool(row['enabled']),row['used_bytes'],row['quota_bytes'],row['expiry_ms']),
                'username':row['name']}

    @staticmethod
    def customer_metrics(enabled,used,limit,expiry):
        end=None
        if expiry is not None and expiry>0:
            try:
                end=datetime.fromtimestamp(expiry/1000,timezone.utc)
            except (OverflowError, OSError, ValueError):
                expiry=None
        pending=bool(enabled and expiry is not None and expiry<0)
        if end and end<=datetime.now(timezone.utc):
            status='expired'
        elif limit and used is not None and used>=limit:
            status='limited'
        elif not enabled:
            status='disabled'
        else:
            status='on_hold' if pending else 'active'
        return {'status':status,'used_bytes':used,'limit_bytes':limit,
                'expires_at':end.isoformat() if end else None,'expiry_unlimited':expiry==0,
                'first_connection_days':(-expiry+86_399_999)//86_400_000 if pending else None,
                'renewal':None}

    @staticmethod
    def _billing_client_page(cfg, name):
        query=urlencode({'page':1,'size':100,'search':name})
        path=cfg['admin_path']+'/panel/api/clients/list?'+query
        try:
            body,mime=_request(cfg['admin_origin'],path,'application/json',MAX_API,session=cfg['session'])
            wrapper=json.loads(body)
            page=wrapper.get('obj') if isinstance(wrapper,dict) and wrapper.get('success') is True else None
            if (mime!='application/json' or not isinstance(page,dict)
                    or not isinstance(page.get('rows'),list) or type(page.get('total')) is not int
                    or not 1<=page['total']<=100 or len(page['rows'])!=page['total']
                    or type(page.get('page')) is not int or page['page']!=1
                    or any(not isinstance(row,dict) for row in page['rows'])):
                raise ValueError()
            return page['rows']
        except (MmdError,ValueError,UnicodeError):
            raise MmdError(503,'مالک حساب در MMD قابل تأیید نیست.') from None

    def billing_subject(self, token):
        """Resolve the bearer against a live MMD owner. Never guess from a name or cached owner."""
        if not isinstance(token,str) or not AVA_TOKEN.fullmatch(token):
            raise MmdError(404,'Subscription not found')
        digest=sha256(token.encode()).hexdigest()
        with self.lock:
            cfg=self._config(required=False)
            if not cfg:
                raise MmdError(404,'Subscription not found')
            with self.db() as c:
                row=c.execute("""SELECT id,name,upstream_id,source_hash,source_cipher FROM ava_mmd_accounts
                    WHERE scope=? AND token_hash=? AND seen=1 AND revoked=0""",(cfg['scope'],digest)).fetchone()
            if row is None:
                raise MmdError(404,'Subscription not found')
            try:
                source=self._cipher().decrypt(row['source_cipher']).decode('ascii')
            except Exception:
                raise MmdError(404,'Subscription not found') from None
        name=row['name']
        upstream=self._api(cfg,'getClientTraffics/'+quote(name,safe=''))
        if (_account(upstream) or ())[:3]!=(row['upstream_id'],name,source):
            raise MmdError(404,'Subscription not found')

        # Traffic IDs and account IDs come from different MMD tables. Tie them
        # through both the exact account name and its actual subscription ID.
        pages=self._billing_client_page(cfg,name)
        matches=[entry for entry in pages if isinstance(entry.get('email'),str)
                 and entry['email'].casefold()==name.casefold()]
        if len(matches)!=1 or matches[0]['email']!=name or matches[0].get('subId')!=source:
            raise MmdError(409,'مالک حساب در MMD قابل تأیید نیست.')
        account_id=matches[0].get('id')
        owner_id=matches[0].get('ownedByReseller')
        if type(account_id) is not int or not 1<=account_id<=2**53-1 or type(owner_id) is not int or not 0<=owner_id<=2**53-1:
            raise MmdError(409,'مالک حساب در MMD قابل تأیید نیست.')
        used,quota,expiry=_account_metrics(upstream)
        subject=BillingSubject(cfg['scope'],row['id'],account_id,owner_id,name,digest,row['source_hash'],
                               row['upstream_id'],upstream['enable'],used,quota,expiry,source)
        with self.lock:
            live=self._config(required=False)
            keys=('scope','session','admin_origin','admin_path','sub_origin','sub_path')
            if not live or any(live.get(k)!=cfg.get(k) for k in keys):
                raise MmdError(409,'اتصال MMD تغییر کرده است.')
            with self.db() as c:
                self.check_billing_subject(c,subject)
        return subject

    def billing_subject_by_id(self, scope, ident):
        with self.lock:
            cfg=self._config(required=False)
            if not cfg or cfg['scope']!=scope:
                raise MmdError(404,'Subscription not found')
            with self.db() as c:
                row=c.execute("""SELECT token_cipher FROM ava_mmd_accounts
                    WHERE id=? AND scope=? AND seen=1 AND revoked=0""",(ident,scope)).fetchone()
            if not row or not row['token_cipher']:
                raise MmdError(404,'Subscription not found')
            try:
                token=self._cipher().decrypt(row['token_cipher']).decode('ascii')
            except Exception:
                raise MmdError(404,'Subscription not found') from None
        return self.billing_subject(token)

    @staticmethod
    def check_billing_subject(c,subject):
        """Repeat the token/identity guard in the transaction that creates an invoice."""
        if not c.execute("""SELECT 1 FROM ava_mmd_accounts WHERE scope=? AND id=? AND name=?
                AND token_hash=? AND source_hash=? AND seen=1 AND revoked=0""",
                (subject.panel_scope,subject.local_id,subject.name,subject.token_hash,subject.source_hash)).fetchone():
            raise MmdError(404,'Subscription not found')

    def _owned(self,token):
        if not AVA_TOKEN.fullmatch(token):
            raise MmdError(404,'Subscription not found')
        digest=sha256(token.encode()).hexdigest()
        with self.lock:
            cfg=self._config(required=False)
            if not cfg:
                raise MmdError(404,'Subscription not found')
            with self.db() as c:
                row=c.execute("""SELECT * FROM ava_mmd_accounts
                    WHERE scope=? AND token_hash=? AND seen=1 AND enabled=1 AND revoked=0""",
                    (cfg['scope'],digest)).fetchone()
            if row is None:
                raise MmdError(404,'Subscription not found')
            stamp=time.monotonic()
            window,count=self.last_downloads.get(row['id'],(stamp,0))
            if stamp-window>=60:
                window,count=stamp,0
            if count>=80:
                raise MmdError(429,'Subscription temporarily busy')
            if len(self.last_downloads)>=512:
                self.last_downloads={k:v for k,v in self.last_downloads.items() if stamp-v[0]<60}
                if len(self.last_downloads)>=512 and row['id'] not in self.last_downloads:
                    raise MmdError(503,'Subscription temporarily busy')
            self.last_downloads[row['id']]=(window,count+1)
            try:
                source=self._cipher().decrypt(row['source_cipher']).decode('ascii')
            except Exception:
                raise MmdError(404,'Subscription not found') from None
        try:
            current=_account(self._api(cfg,'getClientTraffics/'+quote(row['name'],safe='')))
            if current!=(row['upstream_id'],row['name'],source,True):
                raise MmdError(404,'Subscription not found')
        except MmdError:
            raise MmdError(404,'Subscription not found') from None
        return cfg,source,row['id'],digest

    def _still_owned(self,cfg,ident,digest):
        with self.lock:
            live=self._config(required=False)
            keys=('scope','session','admin_origin','admin_path','sub_origin','sub_path')
            if not live or any(live.get(k)!=cfg.get(k) for k in keys):
                raise MmdError(404,'Subscription not found')
            with self.db() as c:
                if not c.execute("""SELECT 1 FROM ava_mmd_accounts WHERE id=? AND token_hash=? AND seen=1
                     AND enabled=1 AND revoked=0""",(ident,digest)).fetchone():
                    raise MmdError(404,'Subscription not found')

    def public(self,suffix,accept,*,authority):
        token,sep,key=suffix.partition('/configs/')
        if sep and not ARTIFACT.fullmatch(key):
            raise MmdError(404,'Subscription not found')
        cfg,source,ident,digest=self._owned(token)
        origin=cfg['sub_origin']
        path=cfg['sub_path']+'/'+source
        if not sep and 'text/html' not in accept.lower():
            body,mime=_request(origin,path,'text/plain',MAX_BODY)
            if mime not in ('text/plain','application/octet-stream'):
                raise MmdError(502,'Subscription not available')
            self._still_owned(cfg,ident,digest)
            return body,'text/plain; charset=utf-8'
        body,mime=_request(origin,path,'text/html',MAX_BODY)
        if mime!='text/html':
            raise MmdError(502,'Subscription not available')
        parsed=_Links(origin,path)
        try:
            parsed.feed(body.decode('utf-8-sig'))
            parsed.close()
        except UnicodeError:
            raise MmdError(502,'Subscription not available') from None
        if not parsed.verified:
            raise MmdError(502,'Subscription not available')
        if sep:
            if key not in parsed.keys:
                raise MmdError(404,'Subscription not found')
            data,mime=_request(origin,path+'/configs/'+key,'text/plain, application/octet-stream',MAX_BODY)
            if mime not in ('text/plain','application/octet-stream','application/x-wireguard-profile','application/x-openvpn-profile'):
                raise MmdError(502,'Subscription not available')
            self._still_owned(cfg,ident,digest)
            return data,'text/plain; charset=utf-8'
        base=PUBLIC+token
        url='https://'+authority+base
        # The provider template/credentials/scripts are never served through this HTML gateway.
        anchors=''.join(f'<a class="sub-config-btn" href="{base}/configs/{key}" download="{key}.{ext}">{key}</a>'
                        for key in parsed.keys for ext in ('ovpn' if key.startswith('ovpn-') else 'conf',))
        page=f'<!doctype html><meta charset="utf-8"><template id="subscription-data" data-sid="{token}" data-sub-url="{escape(url,quote=True)}"></template>'+anchors
        self._still_owned(cfg,ident,digest)
        return page.encode(),'text/html; charset=utf-8'
