"""Core-only, scoped sessions for existing vpn-ui representative accounts."""
from dataclasses import dataclass, field
from hashlib import sha256
import json
import re
import secrets
from threading import Lock
import time

from ava_mmd_provider import MmdError, _login, _request

ROOT='/api/v1/ava-service/mmd/representative'
COOKIE='__Secure-ava_mmd_rep'
LIFETIME=1800
MAX_SESSIONS=256
TOKEN=re.compile(r'[A-Za-z0-9_-]{43}')


@dataclass(frozen=True)
class Representative:
    owner_id: int
    username: str
    panel: tuple
    upstream_session: str = field(repr=False)


class RepresentativeAuth:
    def __init__(self, provider, *, clock=time.monotonic):
        self.provider=provider
        self.clock=clock
        self.lock=Lock()
        self.sessions={}

    @staticmethod
    def panel(cfg):
        return tuple(cfg[k] for k in ('scope','admin_origin','admin_path'))

    def config(self):
        with self.provider.lock:
            cfg=self.provider._config(required=False)
        if not cfg:
            raise MmdError(503,'اتصال MMD هنوز تنظیم نشده.')
        return cfg

    @staticmethod
    def read(cfg, path, session, limit=1024*1024):
        try:
            raw,mime=_request(cfg['admin_origin'],cfg['admin_path']+path,'application/json',limit,session=session)
            wrapper=json.loads(raw)
            if mime!='application/json' or not isinstance(wrapper,dict) or wrapper.get('success') is not True:
                raise ValueError()
            return wrapper.get('obj')
        except (MmdError,ValueError,UnicodeError):
            raise MmdError(503,'هویت نماینده در MMD قابل تأیید نیست.') from None

    @classmethod
    def roster_id(cls,cfg,username):
        people=cls.read(cfg,'/panel/resellers/list',cfg['session'])
        if not isinstance(people,list) or len(people)>10000 or any(not isinstance(p,dict) for p in people):
            raise MmdError(503,'فهرست نمایندگان MMD معتبر نیست.')
        matches=[p for p in people if isinstance(p.get('username'),str)
                 and p['username'].casefold()==username.casefold()]
        if len(matches)!=1 or matches[0]['username']!=username or matches[0].get('enable') is not True:
            raise MmdError(401,'ورود نمایندهٔ MMD تأیید نشد.')
        uid=matches[0].get('id')
        if type(uid) is not int or not 1<=uid<2**53 or sum(p.get('id')==uid for p in people)!=1:
            raise MmdError(503,'هویت نماینده در MMD قابل تأیید نیست.')
        return uid

    @classmethod
    def require_role(cls,cfg,session):
        status=cls.read(cfg,'/panel/api/inbounds/resellerBalance',session,65536)
        if not isinstance(status,dict) or status.get('isReseller') is not True:
            raise MmdError(401,'ورود فقط برای نمایندهٔ فعال MMD ممکن است.')

    def login(self,username,password,code):
        if not isinstance(username,str) or not 1<=len(username)<=128 or not username.isprintable():
            raise MmdError(400,'اطلاعات ورود نامعتبر است.')
        cfg=self.config()
        # Do not expose whether a username is on the roster: authenticate first.
        cookie=_login(cfg['admin_origin'],cfg['admin_path'],username,password,code)
        self.require_role(cfg,cookie)
        before=self.roster_id(cfg,username)
        cfg_after=self.config()
        if self.panel(cfg)!=self.panel(cfg_after) or before!=self.roster_id(cfg_after,username):
            raise MmdError(409,'اتصال یا هویت نماینده تغییر کرده؛ دوباره وارد شو.')
        person=Representative(before,username,self.panel(cfg),cookie)
        token=secrets.token_urlsafe(32)
        stamp=self.clock()
        with self.lock:
            self.sessions={key:value for key,value in self.sessions.items() if value[0]>stamp}
            if len(self.sessions)>=MAX_SESSIONS:
                raise MmdError(503,'ظرفیت نشست‌ها پر است؛ بعداً دوباره امتحان کن.')
            self.sessions[self.digest(token)]=(stamp+LIFETIME,person)
        return token,person

    @staticmethod
    def digest(token):
        return sha256(token.encode('ascii')).hexdigest()

    def logout(self,token):
        if isinstance(token,str) and TOKEN.fullmatch(token):
            with self.lock:
                self.sessions.pop(self.digest(token),None)

    def verify(self,token):
        if not isinstance(token,str) or not TOKEN.fullmatch(token):
            raise MmdError(401,'دوباره با حساب MMD وارد شو.')
        key=self.digest(token)
        with self.lock:
            found=self.sessions.get(key)
            if not found or found[0]<=self.clock():
                self.sessions.pop(key,None)
                raise MmdError(401,'دوباره با حساب MMD وارد شو.')
        expires,person=found
        cfg=self.config()
        try:
            if person.panel!=self.panel(cfg) or self.roster_id(cfg,person.username)!=person.owner_id:
                raise MmdError(401,'هویت نماینده تغییر کرده؛ دوباره وارد شو.')
            self.require_role(cfg,person.upstream_session)
        except MmdError:
            self.logout(token)
            raise
        with self.lock:
            if expires<=self.clock() or self.sessions.get(key)!=found:
                raise MmdError(401,'دوباره با حساب MMD وارد شو.')
        return person
