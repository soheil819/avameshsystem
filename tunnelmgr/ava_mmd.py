"""Central-admin Sir-MmD/vpn-ui inventory importer. Never persists subscriber secrets."""
from base64 import b64decode
from binascii import Error as Base64Error
from datetime import datetime, timezone
from html.parser import HTMLParser
import hmac
import http.client
import json
import re
import ssl
from threading import Lock
from urllib.parse import unquote, urljoin, urlsplit

from ava_service import CredentialStore, _PinnedHttps, _panel_origin

ROUTE = "/api/v1/settings/ava-service/mmd"
MAX_BODY = 2 * 1024 * 1024
MAX_ROWS = 150
KINDS = {
    "openconnect": ("OpenConnect", "available"),
    "wireguard": ("WireGuard", "available"),
    "openvpn-tcp": ("OpenVPN TCP", "available"),
    "openvpn-udp": ("OpenVPN UDP", "available"),
    "openvpn": ("OpenVPN", "needs_file"),
    "l2tp": ("L2TP/IPsec", "unsupported"),
    "amneziawg": ("AmneziaWG", "available"),
    "sstp": ("SSTP", "available"),
    "ssh": ("SSH", "unsupported"),
    "ikev2": ("IKEv2", "available"),
    "trojan": ("Trojan", "available"),
    "vless": ("VLESS", "available"),
    "vmess": ("VMess", "available"),
    "ss": ("Shadowsocks", "available"),
    "wg-ambiguous": ("WireGuard / AmneziaWG", "needs_file"),
}
ARTIFACT = re.compile(r"(?:ovpn-[0-9]{1,14}-(?:tcp|udp)|(?:wgc|awg)-[0-9]{1,14}-[0-9]{1,10})")
SUB_PATH = re.compile(r"(?:/[A-Za-z0-9_-]{1,80}){0,6}/sub/[A-Za-z0-9_-]{1,256}/?")
WRAPPER = re.compile(
    r"(?<![A-Za-z0-9=])(OpenConnect|OpenVPN|L2TP/IPsec|SSTP|SSH|IKEv2)"
    r"\s+user=([^\s|#]+)(?=$|\s|[|#])")
WRAPPER_KIND = {"OpenConnect":"openconnect","OpenVPN":"openvpn","L2TP/IPsec":"l2tp",
                "SSTP":"sstp","SSH":"ssh","IKEv2":"ikev2"}


class MmdError(ValueError):
    def __init__(self,status,message):
        super().__init__(message)
        self.status=status


def _origin(value):
    canonical = _panel_origin(value)
    # This provider setting is a public HTTPS origin, not a credential-bearing URL.
    if urlsplit(value).path not in ('','/'):
        raise MmdError(400,'فقط دامنهٔ HTTPS پنل MMD را وارد کنید.')
    return canonical


def _subscription(value, origin):
    if (not isinstance(value,str) or not 1<=len(value)<=1024
            or not re.fullmatch(r"[!-~]+",value) or any(c in value for c in '%\\#@')):
        raise MmdError(400,'لینک ساب MMD نامعتبر است.')
    try:
        parts=urlsplit(value)
        actual=_origin(f'{parts.scheme}://{parts.netloc}')
    except (ValueError,TypeError):
        raise MmdError(400,'لینک ساب MMD نامعتبر است.') from None
    if actual!=origin or not SUB_PATH.fullmatch(parts.path) or parts.query not in ('','html=1','view=html'):
        raise MmdError(400,'لینک باید مسیر ساب همین دامنهٔ HTTPS باشد.')
    return parts.path.rstrip('/')


def _fetch(origin,path,accept):
    parsed=urlsplit(origin)
    try:
        conn=_PinnedHttps(parsed.hostname,port=parsed.port or 443,
                         timeout=5,context=ssl.create_default_context())
        try:
            conn.request('GET',path,headers={
                'Accept':accept,'User-Agent':'Mozilla/5.0 (AvaMeshSystem MMD inventory)',
                'Accept-Encoding':'identity','Connection':'close',
            })
            resp=conn.getresponse()
            mime=resp.getheader('Content-Type','').split(';',1)[0].strip().lower()
            expected=('text/html',) if accept=='text/html' else ('text/plain','application/octet-stream')
            if resp.status!=200 or mime not in expected:
                raise MmdError(502,'پاسخ معتبر MMD از دامنهٔ تنظیم‌شده نرسید.')
            data=resp.read(MAX_BODY+1)
            if len(data)>MAX_BODY:
                raise MmdError(502,'پاسخ اشتراک بیش از اندازهٔ مجاز است.')
            return data.decode('utf-8-sig')
        finally:
            conn.close()
    except (OSError,http.client.HTTPException,ValueError) as error:
        if isinstance(error,MmdError):
            raise
        raise MmdError(502,'ارتباط امن با MMD برقرار نشد.') from None


class _Links(HTMLParser):
    def __init__(self,origin,path):
        super().__init__(convert_charrefs=True)
        self.origin=origin
        self.path=path
        self.keys={}
        self.verified=False

    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if tag=='template' and attrs.get('id')=='subscription-data':
            link=attrs.get('data-sub-url')
            if not isinstance(link,str):
                return
            try:
                # Match the requested token path and the same configured HTTPS origin.
                self.verified=(_subscription(urljoin(self.origin+self.path,link),self.origin)==self.path
                               and attrs.get('data-sid')==self.path.rsplit('/',1)[1])
            except (ValueError,TypeError):
                return
        if tag!='a' or 'sub-config-btn' not in (attrs.get('class') or '').split():
            return
        href=attrs.get('href')
        if not href or len(href)>1200 or any(c in href for c in '%\\#@'):
            return
        try:
            resolved=urlsplit(urljoin(self.origin+self.path,href))
            host=_origin(f'{resolved.scheme}://{resolved.netloc}')
        except ValueError:
            return
        prefix=self.path+'/configs/'
        if host!=self.origin or resolved.query or not resolved.path.startswith(prefix):
            return
        key=resolved.path[len(prefix):]
        if ARTIFACT.fullmatch(key):
            self.keys[key]=None
        if len(self.keys)>MAX_ROWS:
            raise MmdError(502,'تعداد کانفیگ‌های اشتراک بیش از حد مجاز است.')


def _records(raw):
    cleaned=raw.strip()
    if not cleaned:
        return []
    if '://' not in cleaned:
        try:
            value=re.sub(r'\s+','',cleaned)
            cleaned=b64decode(value+'='*(-len(value)%4),altchars=b'-_',validate=True).decode('utf-8')
        except (ValueError,Base64Error):
            raise MmdError(502,'قالب لیست اشتراک MMD معتبر نیست.') from None
    result=[r.strip() for r in cleaned.splitlines() if r.strip()]
    if len(result)>MAX_ROWS:
        raise MmdError(502,'تعداد کانفیگ‌های اشتراک بیش از حد مجاز است.')
    return result


def _kind(raw, *, mmd_artifacts):
    try:
        url=urlsplit(raw)
    except ValueError:
        return None
    scheme=url.scheme
    if scheme=='trojan' and not url.query and not url.path and mmd_artifacts:
        # The official display-only Trojan cards embed both a protocol label and the
        # credential details. A mere label like "#OpenVPN" is still real Trojan.
        label=unquote(url.fragment)
        secret=unquote(url.username or '')
        for m in WRAPPER.finditer(label):
            after=label[m.end():]
            password=' pass='+secret
            def boundary(text):
                return not text or text[0].isspace() or text[0] in '|#-_:;'
            login=m.group(2)
            if secret and (after.startswith(password) and boundary(after[len(password):])
                           or not after.startswith(' pass=') and hmac.compare_digest(secret.encode(),login.encode())):
                return WRAPPER_KIND[m.group(1)]
    if scheme in ('trojan','vless','vmess','ss','ssh'):
        return scheme
    if scheme=='wireguard':
        return 'wg-ambiguous'
    return None


def inspect(origin,path):
    html=_fetch(origin,path,'text/html')
    links=_Links(origin,path)
    links.feed(html)
    links.close()
    if not links.verified:
        raise MmdError(502,'نشان صفحهٔ اشتراک MMD برای همین حساب تأیید نشد.')
    raw=_fetch(origin,path,'text/plain')
    found=[]
    artifacts=links.keys
    def add(kind,source):
        if len(found)>=MAX_ROWS:
            raise MmdError(502,'تعداد کانفیگ‌های اشتراک بیش از حد مجاز است.')
        name,state=KINDS[kind]
        found.append({'name':name,'protocol':kind,'source':source,'state':state})
    artifact_kinds=set()
    for key in artifacts:
        kind=('openvpn-'+key.rsplit('-',1)[1] if key.startswith('ovpn-') else
              'amneziawg' if key.startswith('awg-') else 'wireguard')
        artifact_kinds.add(kind)
        add(kind,'download')
    native=[]
    for entry in _records(raw):
        kind=_kind(entry,mmd_artifacts=links.verified)
        if kind is not None:
            native.append(kind)
    for kind in native:
        # The official artifacts replace incomplete/raw aliases rather than creating duplicate or broken profiles.
        if (kind=='openvpn' and any(k.startswith('openvpn-') for k in artifact_kinds)
                or kind=='wg-ambiguous' and artifact_kinds.intersection({'wireguard','amneziawg'})
                or kind=='ssh' and any(r['protocol']=='ssh' for r in found)):
            continue
        add(kind,'record')
    if not found:
        raise MmdError(422,'کانفیگ قابل‌شناسایی در این ساب MMD پیدا نشد.')
    return found


class MmdInventory:
    def __init__(self,path):
        self.private=CredentialStore(path,'ava-mmd-private')
        self.file=self.private.root/'inventory.json'
        self.lock=Lock()
        self.fetching=Lock()
        self.revision=0

    def _read(self):
        try:
            self.private._directory()
            return json.loads(self.private._read(self.file,128*1024))
        except FileNotFoundError:
            return {'origin':None,'checked_at':None,'profiles':[]}
        except (ValueError,OSError):
            raise MmdError(503,'فهرست MMD قابل خواندن نیست.') from None

    def _write(self,value):
        try:
            self.private._directory(create=True)
            data=json.dumps(value,ensure_ascii=False,separators=(',',':')).encode()
            self.private._write(self.file,data,replace=True)
        except OSError:
            raise MmdError(503,'ذخیرهٔ فهرست MMD ممکن نشد.') from None

    def status(self):
        with self.lock:
            return self._read()

    def update(self,payload):
        action=payload.get('action')
        if action=='set_origin' and set(payload)=={'action','origin'}:
            try:
                origin=_origin(payload['origin'])
            except (ValueError,TypeError):
                raise MmdError(400,'فقط دامنهٔ HTTPS پنل MMD را وارد کنید.') from None
            with self.lock:
                prior=self._read()
                if prior['origin']==origin:
                    return prior
                state={'origin':origin,'checked_at':None,'profiles':[]}
                self._write(state)
                self.revision+=1
                return state
        if action=='clear' and set(payload)=={'action'}:
            with self.lock:
                state={'origin':None,'checked_at':None,'profiles':[]}
                self._write(state)
                self.revision+=1
                return state
        if action not in ('inspect','import') or set(payload)!={'action','subscription_url'}:
            raise MmdError(400,'درخواست MMD نامعتبر است.')
        with self.lock:
            origin=self._read()['origin']
            revision=self.revision
        if not origin:
            raise MmdError(409,'ابتدا دامنهٔ MMD را ثبت کنید.')
        path=_subscription(payload['subscription_url'],origin)
        if not self.fetching.acquire(blocking=False):
            raise MmdError(503,'یک بررسی MMD در حال اجراست؛ دوباره امتحان کنید.')
        try:
            profiles=inspect(origin,path)
        finally:
            self.fetching.release()
        result={'origin':origin,'checked_at':datetime.now(timezone.utc).isoformat(),'profiles':profiles}
        with self.lock:
            if revision!=self.revision or self._read()['origin']!=origin:
                raise MmdError(409,'تنظیمات MMD تغییر کرد؛ دوباره تلاش کنید.')
            if action=='import':
                self._write(result)
                self.revision+=1
        return result
