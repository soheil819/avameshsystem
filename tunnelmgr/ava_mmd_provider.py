"""Read-only Sir-MmD/vpn-ui management connector and per-account subscription gateway."""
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
from threading import BoundedSemaphore, Lock
import time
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


def migrate(c):
    c.execute("""CREATE TABLE IF NOT EXISTS ava_mmd_accounts(
        id INTEGER PRIMARY KEY, scope TEXT NOT NULL, upstream_id INTEGER NOT NULL,
        name TEXT NOT NULL, enabled INTEGER NOT NULL, seen INTEGER NOT NULL,
        source_hash TEXT NOT NULL, source_cipher BLOB NOT NULL,
        token_hash TEXT UNIQUE, token_cipher BLOB, revoked INTEGER NOT NULL DEFAULT 0,
        UNIQUE(scope,upstream_id,name))""")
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


class MmdProvider:
    def __init__(self,db,state):
        self.db=db
        self.store=CredentialStore(state,'ava-mmd-provider-private')
        self.lock=Lock()
        self.network=Lock()
        self.downloads=BoundedSemaphore(6)
        self.last_downloads={}

    def _cipher(self,create=False):
        self.store._directory(create=create)
        return self.store.wrapping_cipher(create=create)

    def _config(self,required=True):
        try:
            self.store._directory()
            return json.loads(self._cipher().decrypt(self.store._read(self.store.blob,8192)))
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
            c.execute('UPDATE ava_mmd_accounts SET seen=0 WHERE scope=?',(config['scope'],))
            for ident,name,source,enabled in users:
                encoded=source.encode()
                source_hash=hmac.new(config['fingerprint_key'].encode(),encoded,sha256).hexdigest()
                prior=c.execute("""SELECT id,source_hash FROM ava_mmd_accounts
                    WHERE scope=? AND upstream_id=? AND name=?""",(config['scope'],ident,name)).fetchone()
                if prior is not None and prior['source_hash']==source_hash:
                    c.execute('UPDATE ava_mmd_accounts SET seen=1,enabled=? WHERE id=?',(int(enabled),prior['id']))
                    continue
                fresh=secrets.token_urlsafe(32).encode()
                token_hash=sha256(fresh).hexdigest()
                c.execute("""INSERT INTO ava_mmd_accounts(scope,upstream_id,name,enabled,seen,source_hash,
                         source_cipher,token_hash,token_cipher,revoked)
                    VALUES(?,?,?,?,1,?,?,?,?,0)
                    ON CONFLICT(scope,upstream_id,name) DO UPDATE SET enabled=excluded.enabled,seen=1,
                    source_hash=excluded.source_hash,source_cipher=excluded.source_cipher,
                    token_hash=excluded.token_hash,token_cipher=excluded.token_cipher,
                    revoked=ava_mmd_accounts.revoked""",
                    (config['scope'],ident,name,int(enabled),source_hash,cipher.encrypt(encoded),
                     token_hash,cipher.encrypt(fresh)))
            self._save(config)  # Storage failure rolls back the user snapshot.
        return len(users)

    def status(self,offset=0):
        with self.lock:
            cfg=self._config(required=False)
            if cfg is None:
                return {'configured':False,'admin_base':None,'subscription_base':None,
                        'checked_at':None,'users':[],'next_offset':None}
            with self.db() as c:
                rows=c.execute("""SELECT id,name,enabled,revoked FROM ava_mmd_accounts
                  WHERE scope=? AND seen=1 ORDER BY name,id LIMIT ? OFFSET ?""",
                  (cfg['scope'],PAGE+1,offset)).fetchall()
            return {'configured':True,'admin_base':cfg['admin_origin']+cfg['admin_path'],
                    'subscription_base':cfg['sub_origin']+cfg['sub_path'],'checked_at':cfg.get('checked_at'),
                    'users':[{'id':r['id'],'name':r['name'],'enabled':bool(r['enabled']),
                              'revoked':bool(r['revoked'])} for r in rows[:PAGE]],
                    'next_offset':offset+PAGE if len(rows)>PAGE else None}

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
                if not row['enabled'] or action=='reveal' and row['revoked']:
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

    def _sync(self,payload):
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
        else:
            raise MmdError(400,'تنظیمات اتصال MMD ناقص است.')
        try:
            users=self._collect(cfg)
        except MmdError as error:
            # Only an explicit sync may refresh a stale session, at most once.
            # Public subscription probes never submit saved admin credentials.
            credentials=cfg.get('login')
            if action!='sync' or error.status!=409 or not credentials or credentials.get('used_2fa'):
                raise
            cfg['session']=_login(cfg['admin_origin'],cfg['admin_path'],
                                  credentials['username'],credentials['password'])
            users=self._collect(cfg)
        cfg['checked_at']=datetime.now(timezone.utc).isoformat()
        with self.lock:
            if self._config(required=False)!=prior:
                raise MmdError(409,'تنظیمات MMD همزمان تغییر کرده؛ دوباره تلاش کن.')
            count=self._project(cfg,users)
        return {'ok':True,'count':count}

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
            if self._config(required=False)!=cfg:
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
