"""Stable, revocable customer links and manager-approved PasarGuard renewals."""
from contextlib import nullcontext
from dataclasses import dataclass, field
import hmac
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import http.client
import json
import re
import secrets
import sqlite3
import time
from unicodedata import normalize, category
from threading import BoundedSemaphore, Event, RLock
from urllib.parse import urlencode, urlsplit

from ava_service import CredentialStore, _PinnedHttps
import ava_wallet as wallet
import ava_billing as billing
import ava_topups as topups
import ava_adjustments as changes
import ava_external as external

PUBLIC = "/ava/sub/"
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
ADMIN = "/api/v1/settings/ava-service/subscriptions"
DIRECTORY = "/api/v1/settings/ava-service/directory"
CUSTOMER = "/api/v1/ava-service/customer"
MANAGER_LOGIN = "/api/v1/auth/pasarguard"
MANAGER_PORTAL = "/api/v1/ava-service/manager"
MANAGER_USERS = "/api/v1/ava-service/manager/users"
MANAGER_WALLETS = "/api/v1/settings/ava-service/wallets"
MANAGER_ROLE = "ava_manager"
MAX_SUB = 2 * 1024 * 1024
SYNC_INTERVAL = 60
SYNC_MAX_BACKOFF = 300
DIRECTORY_PAGE_SIZE = 25
DIRECTORY_SORTS = {"username": "username", "expire": "expire", "usage": "used_traffic"}
DIRECTORY_STATUSES = ("active", "on_hold", "limited", "expired", "disabled")

_DIRECTORY_CHARS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك", "01234567890123456789یک")


def _directory_search_text(value):
    return normalize("NFC", value or "").translate(_DIRECTORY_CHARS).casefold()


class Failure(Exception):
    def __init__(self, status, message, *, upstream_status=None):
        super().__init__(message)
        self.status = status
        self.upstream_status = upstream_status


def _utc(value):
    if not isinstance(value, str) or not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc) if dt.tzinfo else None
    except (ValueError, OverflowError):
        return None


@dataclass(frozen=True)
class Manager:
    provider: str
    admin_id: int
    username: str
    key: str = field(repr=False)

    @property
    def connection(self):
        return self.provider, self.key

    @property
    def actor(self):
        return "pasarguard:" + str(self.admin_id)


def _own_user_key(admin, *, require_update=True):
    role=admin.get("role") if isinstance(admin,dict) else None
    permissions=role.get("permissions") if isinstance(role,dict) and role.get("is_owner") is False else None
    users=permissions.get("users") if isinstance(permissions,dict) else None
    if not isinstance(users,dict):
        return False
    scope=lambda action: isinstance(users.get(action),dict) and type(users[action].get("scope")) is int and users[action]["scope"]==1
    return scope("read") and (not require_update or scope("update"))


def migrate(c):
    wallet.migrate(c)
    changes.migrate(c)
    c.execute("""CREATE TABLE IF NOT EXISTS ava_direct_customer_rates(
        provider TEXT NOT NULL, admin INTEGER NOT NULL,
        gb INTEGER NOT NULL, day INTEGER NOT NULL, PRIMARY KEY(provider,admin))""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_subscriptions(
        id INTEGER PRIMARY KEY, provider TEXT NOT NULL, user_id INTEGER NOT NULL,
        username TEXT NOT NULL, created_at TEXT NOT NULL, token_hash TEXT UNIQUE,
        UNIQUE(provider,user_id))""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_subscription_links(
        sub_id INTEGER PRIMARY KEY REFERENCES ava_subscriptions(id) ON DELETE CASCADE,
        token_enc TEXT NOT NULL)""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_renewals(
        id INTEGER PRIMARY KEY, sub_id INTEGER NOT NULL, status TEXT NOT NULL,
        requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        manager TEXT, target TEXT, days INTEGER)""")
    c.execute("""CREATE UNIQUE INDEX IF NOT EXISTS ava_renewal_open
        ON ava_renewals(sub_id) WHERE status IN ('pending','applying','review')""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_directory_snapshots(
        scope TEXT PRIMARY KEY, updated_at TEXT, problem TEXT)""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_directory_users(
        scope TEXT NOT NULL, user_id INTEGER NOT NULL, username TEXT NOT NULL, state_rank INTEGER,
        expiration TEXT, used INTEGER, metadata TEXT NOT NULL, PRIMARY KEY(scope,user_id))""")
    for field in ('username','state_rank','expiration','used'):
        c.execute(f'CREATE INDEX IF NOT EXISTS ava_directory_users_{field} ON ava_directory_users(scope,{field},user_id)')
    billing.migrate(c)
    topups.migrate(c)
    external.migrate(c)


def _https(url, method="GET", data=None, key=None, max_bytes=768 * 1024):
    try:
        p = urlsplit(url)
        if p.scheme != "https" or not p.hostname or p.username is not None or p.password is not None or p.fragment:
            raise ValueError()
        # The same public-DNS and strict TLS rules apply to both API and download.
        conn = _PinnedHttps(p.hostname, p.port or 443, timeout=6)
        try:
            headers = {"User-Agent": "AvaClient/1.4.2 (Android subscription client)",
                       "Accept": "application/json" if key else "text/plain"}
            if key:
                headers["X-Api-Key"] = key
            if data is not None:
                headers["Content-Type"] = "application/json"
            conn.request(method, (p.path or "/") + ("?" + p.query if p.query else ""),
                         body=None if data is None else json.dumps(data).encode(), headers=headers)
            response = conn.getresponse()
            if response.status != 200:  # no redirect; never leak API key to a second host
                raise Failure(502, "Provider rejected the request", upstream_status=response.status)
            if response.getheader("Content-Encoding", "identity") != "identity":
                raise Failure(502, "Unsupported provider response")
            result = response.read(max_bytes + 1)
            if len(result) > max_bytes:
                raise Failure(502, "Provider response too large")
            return result
        finally:
            conn.close()
    except (OSError, ValueError, http.client.HTTPException):
        raise Failure(502, "Provider temporarily unavailable") from None


def _identity(user):
    if (not isinstance(user, dict) or type(user.get("id")) is not int or user["id"] < 1
            or not isinstance(user.get("username"), str) or not 1 <= len(user["username"]) <= 255
            or _utc(user.get("created_at")) is None):
        raise Failure(502, "Unrecognized provider account")
    return user["id"], user["username"], _utc(user["created_at"]).isoformat()


class AvaSubscriptions:
    def __init__(self, db, credential, state_dir):
        self.db = db
        self.credential = credential
        self.link_store = CredentialStore(state_dir, "ava-link-private")
        self.slots = BoundedSemaphore(6)
        self.sync_wake = Event()
        self.approve_lock = RLock()
        self.external = external.External(self)
        self.billing = billing.Billing(self,state_dir)
        self.topups = topups.Topups(self)
        self.adjust_quote_key=secrets.token_bytes(32)

    def _api(self, path, method="GET", data=None, provider=None, connection=None):
        origin, key = connection[:2] if connection is not None else self.credential.current_connection()
        if not origin or not key or provider is not None and provider != origin:
            raise Failure(503, "Provider connection not configured")
        try:
            result = json.loads(_https(origin + path, method, data, key))
        except (ValueError, UnicodeError):
            raise Failure(502, "Invalid provider response") from None
        return origin, result

    def _directory_batch(self, kind, query, connection):
        if self.credential.sync_connection() != connection:
            raise Failure(503, "Provider connection changed")
        _, batch = self._api("/api/" + kind + "?" + urlencode(query), connection=connection)
        if self.credential.sync_connection() != connection:
            raise Failure(503, "Provider connection changed")
        if (not isinstance(batch, dict) or not isinstance(batch.get(kind), list)
                or len(batch[kind]) > query["limit"] or type(batch.get("total")) is not int or batch["total"] < 0):
            raise Failure(502, "Invalid provider list")
        return batch

    @staticmethod
    def _directory_scope(connection):
        # Keep a snapshot tied to the exact credential, not just its host. No API key is stored.
        return sha256(("ava-directory-v1\0"+connection[0]+"\0"+connection[1]).encode()).hexdigest()

    @staticmethod
    def _directory_name(row):
        username = row.get("username") if isinstance(row, dict) else None
        if not isinstance(username,str) or not 1<=len(username)<=255 or any(ord(char)<32 for char in username):
            raise Failure(502,"Invalid provider account")
        return username

    def _directory_user(self,row):
        item={"username":self._directory_name(row)}
        status=row.get("status")
        item["status"]=status if status in DIRECTORY_STATUSES else None
        owner=row.get("admin")
        item["operator"]=self._directory_name(owner) if isinstance(owner,dict) and owner.get("username") else None
        for key,source in (("id","id"),("used_bytes","used_traffic"),("limit_bytes","data_limit"),("total_bytes","lifetime_used_traffic")):
            value=row.get(source)
            if type(value) is int and (1 if key=="id" else 0)<=value<=2**53-1:
                item[key]=value
        if "id" not in item:
            raise Failure(502,"Invalid provider account identity")
        if "data_limit" in row and row["data_limit"] is None:
            item["limit_bytes"]=0
        for key,source in (("expires_at","expire"),("last_activity","online_at")):
            value=_utc(row.get(source))
            if value is not None:item[key]=value.isoformat()
        return item

    def _cached_users(self,connection,offset,sort,direction,search,status):
        empty={"items":[],"next_offset":None}
        if not all(connection[:2]):
            return {"state":"unconfigured",**empty}
        scope=self._directory_scope(connection)
        with self.credential.guard_sync_connection(connection) as current:
            if not current:
                return {"state":"syncing",**empty}
            with self.db() as c:
                c.execute("BEGIN")
                metadata=c.execute("SELECT updated_at,problem FROM ava_directory_snapshots WHERE scope=?",(scope,)).fetchone()
                if metadata is not None and metadata["problem"]=="forbidden":
                    return {"state":"forbidden",**empty}
                if metadata is None or metadata["updated_at"] is None:
                    state="unavailable" if metadata is not None and metadata["problem"] else "syncing"
                    return {"state":state,**empty}
                column={"username":"username","expire":"expiration","usage":"used","status":"state_rank"}[sort]
                order="DESC" if direction=="desc" else "ASC"
                tie=",username ASC,user_id ASC" if sort=="status" else ",user_id "+order
                where = ["scope=?"]
                args = [scope]
                if status != "all":
                    where.append("state_rank=?")
                    args.append(DIRECTORY_STATUSES.index(status))
                if search:
                    c.create_function("ava_search_text", 1, _directory_search_text, deterministic=True)
                    where.append("""(instr(ava_search_text(username),?)>0 OR instr(CAST(user_id AS TEXT),?)>0
                        OR instr(ava_search_text(json_extract(metadata,'$.operator')),?)>0)""")
                    args.extend([search] * 3)
                conditions = " AND ".join(where)
                rows=c.execute(f"""SELECT metadata FROM ava_directory_users WHERE {conditions}
                    ORDER BY {column} IS NULL,{column} {order}{tie} LIMIT ? OFFSET ?""",
                    (*args,DIRECTORY_PAGE_SIZE,offset)).fetchall()
                total=c.execute(f"SELECT COUNT(*) FROM ava_directory_users WHERE {conditions}",args).fetchone()[0]
        items=[json.loads(row["metadata"]) for row in rows]
        synced=_utc(metadata["updated_at"])
        stale=metadata["problem"] is not None or not synced or (datetime.now(timezone.utc)-synced).total_seconds()>3*SYNC_INTERVAL
        return {"state":"connected","items":items,"total":total,"synced_at":metadata["updated_at"],
                "stale":stale,
                "next_offset":offset+len(items) if items and offset+len(items)<total else None}

    def directory(self, kind, offset, sort="username", direction="asc", *, search="", status="all"):
        if (kind not in ("users","admins") or type(offset) is not int or not 0<=offset<=999999
                or not isinstance(sort,str) or sort not in (*DIRECTORY_SORTS,"status")
                or direction not in ("asc","desc") or not isinstance(status,str)
                or status not in ("all",*DIRECTORY_STATUSES) or not isinstance(search,str) or len(search)>255
                or any(category(char) in ("Cc","Cs") for char in search)
                or kind=="admins" and (sort,direction,search,status)!=("username","asc","","all")):
            raise Failure(400,"Invalid directory query")
        connection=self.credential.sync_connection()
        if kind=="users":
            return self._cached_users(connection,offset,sort,direction,_directory_search_text(search.strip()),status)
        if not all(connection[:2]):
            return {"state":"unconfigured","items":[],"next_offset":None}
        if not self.slots.acquire(blocking=False):
            raise Failure(503,"Service busy")
        try:
            batch=self._directory_batch("admins",{"offset":offset,"limit":DIRECTORY_PAGE_SIZE,"sort":"username"},connection)
        except Failure as exc:
            if exc.upstream_status in (401,403):
                return {"state":"forbidden","items":[],"next_offset":None}
            raise
        finally:
            self.slots.release()
        items=[]
        for row in batch["admins"]:
            status=row.get("status") if isinstance(row,dict) else None
            item={"username":self._directory_name(row),"status":status if status in DIRECTORY_STATUSES else None}
            if type(row.get("id")) is int and 0<row["id"]<2**53:
                item["id"]=row["id"]
            items.append(item)
        if any("id" in item for item in items):
            with self.db() as conn:
                for item in items:
                    if "id" in item:
                        item["wallet"]={**wallet.wallet_view(conn,connection[0],item["id"]),
                                        "mode":external.mode(conn,connection[0],item["id"])}
        following=offset+len(items)
        return {"state":"connected","items":items,"total":batch["total"],
                "next_offset":following if items and following<batch["total"] and following<=999999 else None}

    def _manager_identity(self, connection):
        try:
            _, admin=self._api("/api/admin",connection=connection)
        except Failure as exc:
            if exc.upstream_status in (401,403):
                raise Failure(401,"کلید ورود پاسارگارد نامعتبر یا منقضی شده.") from None
            raise
        if not (isinstance(admin,dict) and type(admin.get("id")) is int and 0<admin["id"]<2**53
                and isinstance(admin.get("username"),str) and 1<=len(admin["username"])<=255
                and admin.get("status") in ("active","limited") and admin.get("is_disabled") is not True
                and _own_user_key(admin,require_update=False)):
            raise Failure(403,"کلید اختصاصی با مجوز خواندن و ویرایش فقط کاربران خودت لازم است.")
        with self.db() as c:
            access=external.mode(c,connection[0],admin["id"])
        if access==external.WALLET and not _own_user_key(admin):
            raise Failure(403,"کلید اختصاصی با مجوز ویرایش فقط کاربران خودت لازم است.")
        return admin["id"],admin["username"]

    def manager_mode(self, manager):
        with self.db() as c:
            return external.mode(c,manager.provider,manager.admin_id)

    def require_manager_wallet(self, manager):
        with self.db() as c:
            external.require_wallet(c,manager.provider,manager.admin_id)

    def manager_login(self, key):
        origin, central_key=self.credential.current_connection()
        if not origin or not central_key:
            raise Failure(503,"اتصال پاسارگارد تنظیم نشده.")
        if (not isinstance(key,str) or not re.fullmatch(r"pg_key_[a-fA-F0-9-]{36}",key)
                or hmac.compare_digest(key,central_key)):
            raise Failure(401,"کلید ورود پاسارگارد نامعتبر است.")
        ident,username=self._manager_identity((origin,key))
        return Manager(origin,ident,username,key)

    def verify_manager(self, manager):
        if self.credential.current_connection()[0]!=manager.provider:
            raise Failure(401,"اتصال پاسارگارد تغییر کرده؛ دوباره وارد شو.")
        if self._manager_identity(manager.connection)!=(manager.admin_id,manager.username):
            raise Failure(401,"هویت پاسارگارد تغییر کرده؛ دوباره وارد شو.")

    @staticmethod
    def _owner(user, admin_id):
        owner=user.get("admin")
        return isinstance(owner,dict) and type(owner.get("id")) is int and owner["id"]==admin_id

    def _managed_user(self,row,manager):
        if row["provider"]!=manager.provider:
            raise Failure(404,"درخواست پیدا نشد.")
        try:
            user=self._user(row,connection=manager.connection)
        except Failure as exc:
            if exc.status in (404,409) or exc.upstream_status in (401,403):
                raise Failure(404,"درخواست پیدا نشد.") from None
            raise
        if not self._owner(user,manager.admin_id):
            raise Failure(404,"درخواست پیدا نشد.")
        return user

    def manager_portal(self, manager, before=None):
        self.verify_manager(manager)
        if self.manager_mode(manager)==external.EXTERNAL:
            return {"mode":external.EXTERNAL,"renewals":[],"next_before":None,"wallet":None}
        page=[]
        scan=before or 2**63-1
        # Paginate by the caller's visible requests only. Check current provider ownership in batches.
        deadline=time.monotonic()+15
        while len(page)<26:
            if time.monotonic()>deadline:
                raise Failure(503,"خواندن درخواست‌ها طول کشید؛ دوباره امتحان کن.")
            with self.db() as c:
                rows=c.execute("""SELECT r.id AS renewal, r.status, r.requested_at, r.days, s.*
                    FROM ava_renewals r JOIN ava_subscriptions s ON s.id=r.sub_id
                    WHERE s.provider=? AND r.id<? AND NOT EXISTS (SELECT 1 FROM ava_billing_invoices i WHERE i.renewal=r.id)
                    ORDER BY r.id DESC LIMIT 50""",(manager.provider,scan)).fetchall()
            if not rows:
                break
            ids=sorted({r["user_id"] for r in rows})
            query=urlencode({"ids":ids,"admin_ids":manager.admin_id,"limit":len(ids)},doseq=True)
            _,batch=self._api("/api/users?"+query,connection=manager.connection)
            if not isinstance(batch,dict) or not isinstance(batch.get("users"),list) or len(batch["users"])>len(ids):
                raise Failure(502,"فهرست پاسارگارد معتبر نیست.")
            by_id={}
            for user in batch["users"]:
                key=_identity(user)
                if self._owner(user,manager.admin_id):
                    by_id[key]=user
            for row in rows:
                if (row["user_id"],row["username"],row["created_at"]) not in by_id:
                    continue
                page.append({"id":row["renewal"],"username":row["username"],"status":row["status"],
                             "requested_at":row["requested_at"],"days":row["days"]})
                if len(page)==26:
                    break
            scan=rows[-1]["renewal"]
            if len(rows)<50:
                break
        with self.db() as c:
            value=wallet.summary(c,manager.provider,manager.admin_id)
        return {"mode":external.WALLET,"renewals":page[:25],"next_before":page[24]["id"] if len(page)>25 else None,
                "wallet":value,"billing":self.billing.portal(manager)}

    def _user(self, row, connection=None):
        try:
            _, user = self._api("/api/user/by-id/" + str(row["user_id"]), provider=row["provider"], connection=connection)
        except Failure as exc:
            if exc.upstream_status == 404:
                raise Failure(404, "Provider account no longer available") from None
            raise
        if _identity(user) != (row["user_id"], row["username"], row["created_at"]):
            raise Failure(409, "Provider account changed. Manager review required.")
        return user

    def _link_cipher(self, connection, *, create=False):
        try:
            if create:
                self.link_store._directory(create=True)
                # A lost wrapping key must fail closed, not encrypt new rows with a replacement.
                create = not connection.execute("SELECT 1 FROM ava_subscription_links LIMIT 1").fetchone()
            return self.link_store.wrapping_cipher(create=create)
        except Exception:
            raise Failure(503, "Subscription key storage unavailable") from None

    def reveal(self, user_id):
        origin, key = self.credential.current_connection()
        if not origin or not key:
            raise Failure(503, "Provider connection not configured")
        with self.db() as c:
            row = c.execute("""SELECT s.*, l.token_enc FROM ava_subscriptions s
                LEFT JOIN ava_subscription_links l ON l.sub_id=s.id
                WHERE s.provider=? AND s.user_id=?""", (origin, user_id)).fetchone()
            if not row:
                raise Failure(404, "Subscription link not yet available")
            if not row["token_hash"]:
                raise Failure(410, "Subscription link revoked")
            if not row["token_enc"]:
                raise Failure(409, "Legacy link not recoverable; existing link remains valid")
            cipher = self._link_cipher(c)
        self._user(row)  # Check identity and access against the current provider credential.
        try:
            token = cipher.decrypt(row["token_enc"].encode()).decode("ascii")
            if not TOKEN.fullmatch(token) or sha256(token.encode()).hexdigest() != row["token_hash"]:
                raise ValueError()
        except Exception:
            raise Failure(503, "Subscription could not be decrypted") from None
        return {"path": PUBLIC + token}

    def sync_users(self):
        """Refresh links and replace the persisted directory only after a complete provider sweep."""
        connection=self.credential.sync_connection()
        if not all(connection[:2]):
            return
        scope=self._directory_scope(connection)
        offset=0
        projected={}
        expected=None
        try:
            while offset is not None:
                if self.credential.sync_connection()!=connection:
                    return
                if not self.slots.acquire(blocking=False):
                    raise Failure(503,"Service busy")
                try:
                    page=self.issue_batch(offset,include_paths=False,sync_connection=connection,capture_directory=True)
                finally:
                    self.slots.release()
                if expected is None:expected=page["total"]
                if page["total"]!=expected or expected>50000:
                    raise Failure(502,"Provider directory changed within one sweep")
                for row in page["directory"]:
                    if row["id"] in projected:
                        raise Failure(502,"Duplicate provider account in directory")
                    projected[row["id"]]=row
                offset=page["next_offset"]
                if offset is not None:time.sleep(0.1)
            if expected!=len(projected):
                raise Failure(502,"Provider directory sweep incomplete")
            with self.credential.guard_sync_connection(connection) as current:
                if not current:return
                with self.db() as c:
                    c.execute("BEGIN IMMEDIATE")
                    c.execute("DELETE FROM ava_directory_users WHERE scope!=?",(scope,))
                    c.execute("DELETE FROM ava_directory_snapshots WHERE scope!=?",(scope,))
                    existing={r[0] for r in c.execute("SELECT user_id FROM ava_directory_users WHERE scope=?",(scope,))}
                    c.executemany("DELETE FROM ava_directory_users WHERE scope=? AND user_id=?",
                                  ((scope,i) for i in existing-projected.keys()))
                    c.executemany("""INSERT INTO ava_directory_users VALUES(?,?,?,?,?,?,?)
                        ON CONFLICT(scope,user_id) DO UPDATE SET username=excluded.username,state_rank=excluded.state_rank,
                        expiration=excluded.expiration,used=excluded.used,metadata=excluded.metadata
                        WHERE ava_directory_users.metadata!=excluded.metadata""",
                        ((scope,i,row["username"],DIRECTORY_STATUSES.index(row["status"]) if row["status"] else None,
                          row.get("expires_at"),row.get("used_bytes"),json.dumps(row,ensure_ascii=False))
                         for i,row in projected.items()))
                    c.execute("""INSERT INTO ava_directory_snapshots VALUES(?,?,NULL)
                        ON CONFLICT(scope) DO UPDATE SET updated_at=excluded.updated_at,problem=NULL""",
                        (scope,datetime.now(timezone.utc).isoformat(timespec="seconds")))
        except (Failure,sqlite3.Error) as exc:
            problem="forbidden" if getattr(exc,"upstream_status",None) in (401,403) else "unavailable"
            with self.credential.guard_sync_connection(connection) as current:
                if current:
                    with self.db() as c:
                        c.execute("""INSERT INTO ava_directory_snapshots(scope,problem) VALUES(?,?)
                            ON CONFLICT(scope) DO UPDATE SET problem=CASE
                            WHEN ava_directory_snapshots.problem='forbidden' THEN 'forbidden' ELSE excluded.problem END""",
                            (scope,problem))
            raise

    def sync_loop(self, is_central, *, wait=None):
        """Serial background sync, independent of browser sessions; slow down on failure."""
        delay = 0
        next_billing_cleanup = 0
        while True:
            if delay:
                if wait is None:
                    self.sync_wake.wait(delay)
                    self.sync_wake.clear()
                else:
                    wait(delay)
            try:
                if self.credential.current_connection()[1] and is_central():
                    self.sync_users()
                    if time.monotonic()>=next_billing_cleanup:
                        self.billing.cleanup()
                        self.topups.cleanup()
                        next_billing_cleanup=time.monotonic()+3600
                delay = SYNC_INTERVAL
            except (Failure, sqlite3.Error):
                delay = min(max(delay, SYNC_INTERVAL) * 2, SYNC_MAX_BACKOFF)

    def issue_batch(self, offset, username=None, *, include_paths=True, sync_connection=None, capture_directory=False):
        if type(offset) is not int or not 0 <= offset <= 1000000:
            raise Failure(400, "Invalid page")
        if username is not None and (not isinstance(username,str) or not re.fullmatch(r"[A-Za-z0-9._@+-]{1,128}",username)):
            raise Failure(400,"Invalid username")
        query={"offset":offset,"limit":25,"sort":"username"}
        if username is not None:
            query={"username":username,"limit":2}
        origin, batch = self._api("/api/users?"+urlencode(query), connection=sync_connection)
        if not isinstance(batch, dict) or not isinstance(batch.get("users"), list) or len(batch["users"]) > 25:
            raise Failure(502, "Invalid provider list")
        directory=[self._directory_user(user) for user in batch["users"]] if capture_directory else None
        if capture_directory:
            identities=[]
            for user in batch["users"]:
                try:identities.append(_identity(user))
                except Failure:pass  # Show the user; require a verified creation time before issuing a link.
        else:
            identities = [_identity(user) for user in batch["users"]]
        if username is not None:
            identities=[item for item in identities if item[1]==username]
            if len(identities)!=1:
                raise Failure(404,"Exact username not found")
        total = batch.get("total")
        if type(total) is not int or total < 0:
            if not include_paths:
                raise Failure(502, "Invalid provider pagination")
            total = offset + len(identities)
        page_size=len(batch["users"])
        if not include_paths and page_size != min(25,max(0,total-offset)):
            raise Failure(502, "Provider returned an incomplete import page")
        issued = []
        imported = 0
        cipher = None
        guard = self.credential.guard_sync_connection(sync_connection) if sync_connection else nullcontext(True)
        with self.db() as c:
            if sync_connection and identities:
                holders = ",".join("?" for _ in identities)
                existing = {row[0] for row in c.execute(
                    "SELECT user_id FROM ava_subscriptions WHERE provider=? AND user_id IN (" + holders + ")",
                    (origin, *(item[0] for item in identities)))}
                missing = [item for item in identities if item[0] not in existing]
            else:
                missing = identities
            if missing:
                c.execute("BEGIN IMMEDIATE")
            with guard as current:
                if not current:
                    raise Failure(503, "Provider connection changed")
                for user_id, account_name, created in missing:
                    old = c.execute("SELECT id,username,created_at,token_hash FROM ava_subscriptions WHERE provider=? AND user_id=?",
                                    (origin,user_id)).fetchone()
                    if old:
                        continue    # bulk never replaces or revives an existing/revoked link
                    token = secrets.token_urlsafe(32)
                    row = c.execute("INSERT INTO ava_subscriptions(provider,user_id,username,created_at,token_hash) VALUES(?,?,?,?,?)",
                                    (origin,user_id,account_name,created,sha256(token.encode()).hexdigest()))
                    if cipher is None:
                        cipher = self._link_cipher(c, create=True)
                    c.execute("INSERT INTO ava_subscription_links(sub_id, token_enc) VALUES (?,?)",
                              (row.lastrowid, cipher.encrypt(token.encode()).decode()))
                    imported += 1
                    if include_paths:
                        issued.append({"id":row.lastrowid,"username":account_name,"path":PUBLIC+token})
                if missing:
                    c.commit()
        following = offset + page_size
        next_offset = following if username is None and page_size and following < total else None
        if capture_directory:
            return {"created":imported,"processed":page_size,"next_offset":next_offset,"directory":directory,"total":total}
        return ({"issued":issued,"next_offset":next_offset} if include_paths else
                {"created":imported,"processed":len(identities),"next_offset":next_offset})

    def _lookup(self, token):
        if not TOKEN.fullmatch(token or ""):
            raise Failure(404, "Subscription not found")
        with self.db() as c:
            row = c.execute("SELECT * FROM ava_subscriptions WHERE token_hash=?",
                            (sha256(token.encode()).hexdigest(),)).fetchone()
        if row is None:
            raise Failure(404, "Subscription not found")
        return row

    def download(self, token):
        row = self._lookup(token)
        user = self._user(row)
        link = user.get("subscription_url")
        if not isinstance(link,str) or not link or len(link)>4096:
            raise Failure(502, "Provider subscription unavailable")
        # Use the actual provider subscription endpoint so its existing limits still apply.
        body = _https(link,max_bytes=MAX_SUB)
        try:
            decoded = body.decode("utf-8")
        except UnicodeError:
            raise Failure(502, "Invalid subscription format") from None
        if not decoded.strip() or decoded.lstrip().startswith("<"):
            raise Failure(502, "Invalid subscription format")
        return body, self._metadata(user)

    @staticmethod
    def _metadata(user):
        used, limit = user.get("used_traffic"), user.get("data_limit")
        exp = _utc(user.get("expire"))
        return {"status":user.get("status") if user.get("status") in ("active","disabled","expired","limited","on_hold") else "unknown",
                "used_bytes":used if type(used) is int and used>=0 else None,
                "limit_bytes":limit if type(limit) is int and limit>=0 else None,
                "expires_at":exp.isoformat() if exp else None}

    @staticmethod
    def _direct_rates(c, provider, owner):
        if not isinstance(owner,dict) or type(owner.get("id")) is not int:
            return None
        row=c.execute("SELECT gb,day FROM ava_direct_customer_rates WHERE provider=? AND admin=?",
                      (provider,owner["id"])).fetchone()
        return dict(row) if row is not None else None

    def _direct_admin(self, connection=None):
        connection=self.credential.current_connection() if connection is None else connection
        if not all(connection[:2]):
            raise Failure(503,"اتصال پاسارگارد تنظیم نشده.")
        # The HTTPS route holds a single permit for the operation (identity + provider work).
        _,admin=self._api("/api/admin",connection=connection)
        role=admin.get("role") if isinstance(admin,dict) else None
        if not (isinstance(role,dict) and role.get("is_owner") is True
                and type(admin.get("id")) is int and 0<admin["id"]<2**53
                and isinstance(admin.get("username"),str) and admin["username"]
                and admin.get("status") in ("active","limited") and admin.get("is_disabled") is not True):
            raise Failure(409,"کلید پاسارگارد باید متعلق به مدیر کل باشد.")
        return connection[0],admin

    def direct_pricing(self,payload=None):
        provider,admin=self._direct_admin()
        with self.db() as c:
            if payload is not None:
                try:
                    gb,day=wallet.number(payload["gb"]),wallet.number(payload["day"])
                except wallet.WalletError as exc:
                    raise Failure(400,"تعرفه باید عدد صحیح صفر یا بیشتر باشد.") from exc
                c.execute("""INSERT INTO ava_direct_customer_rates(provider,admin,gb,day) VALUES(?,?,?,?)
                    ON CONFLICT(provider,admin) DO UPDATE SET gb=excluded.gb,day=excluded.day""",
                    (provider,admin["id"],gb,day))
            rate=self._direct_rates(c,provider,admin)
        return {"rates":rate,"username":admin["username"]}

    @staticmethod
    def _direct_total(rate,days,gb):
        if rate is None:
            raise Failure(409,"تعرفهٔ مشتریان مستقیم را اول تنظیم کن.")
        try:
            return wallet.number(days*rate["day"]+gb*rate["gb"])
        except wallet.WalletError as exc:
            raise Failure(400,"مبلغ نهایی خارج از محدوده است.") from exc

    def customer(self, token, action, before=None):
        row = self._lookup(token)
        user=self._user(row)
        info = self._metadata(user)
        with self.db() as c:
            c.execute("BEGIN IMMEDIATE" if action=="request" else "BEGIN")
            # Verify again after the upstream read. The page and authentication share one snapshot.
            self.billing.check_token(c,row,token)
            if action == "request":
                owner=user.get("admin")
                if isinstance(owner,dict) and type(owner.get("id")) is int and external.mode(c,row["provider"],owner["id"])==external.EXTERNAL:
                    raise Failure(409,"برای تمدید با نماینده سرویس تماس بگیر.")
                if info["status"] in ("unknown","disabled","on_hold") or not (info["expires_at"] or info["limit_bytes"]):
                    raise Failure(409,"This subscription requires manager review")
                c.execute("INSERT OR IGNORE INTO ava_renewals(sub_id,status) VALUES(?,'pending')",(row["id"],))
            latest = c.execute("SELECT status FROM ava_renewals WHERE sub_id=? ORDER BY id DESC LIMIT 1",(row["id"],)).fetchone()
            details=self.billing.status(c,row,user,before)
        return {**info,"username":row["username"],"renewal":latest["status"] if latest else None,
                "billing":details}

    def admin_list(self, offset=0):
        with self.db() as c:
            subs=c.execute("SELECT id,username,token_hash IS NOT NULL AS enabled FROM ava_subscriptions ORDER BY id DESC LIMIT 51 OFFSET ?",(offset,)).fetchall()
            provider,_=self.credential.current_connection()
            priced=bool(provider and wallet.pricing_enabled(c,provider))
            requests=c.execute("""SELECT r.id,r.status,r.requested_at,r.days,s.username,s.provider,s.user_id,s.created_at
                FROM ava_renewals r JOIN ava_subscriptions s ON s.id=r.sub_id
                WHERE NOT EXISTS (SELECT 1 FROM ava_billing_invoices i WHERE i.renewal=r.id)
                ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'review' THEN 1 ELSE 2 END,r.id DESC LIMIT 50""").fetchall()
            has_direct=bool(provider and c.execute(
                "SELECT 1 FROM ava_direct_customer_rates WHERE provider=? LIMIT 1",(provider,)).fetchone())
        direct_ids=set()
        if has_direct and (ids:=sorted({r["user_id"] for r in requests if r["provider"]==provider and r["status"]=="pending"})):
            try:
                current,admin=self._direct_admin()
                with self.db() as c:
                    configured=current==provider and self._direct_rates(c,provider,admin) is not None
                if configured:
                    query=urlencode({"ids":ids,"admin_ids":admin["id"],"limit":len(ids)},doseq=True)
                    _,batch=self._api("/api/users?"+query,provider=provider)
                    if isinstance(batch,dict) and isinstance(batch.get("users"),list) and len(batch["users"])<=len(ids):
                        direct_ids={_identity(u) for u in batch["users"] if isinstance(u,dict) and self._owner(u,admin["id"])}
            except Failure:
                pass  # Don't infer ownership when the provider is unavailable.
        renewal_rows=[{**{k:r[k] for k in ("id","status","requested_at","days","username")},
                       "direct":r["provider"]==provider and (r["user_id"],r["username"],r["created_at"]) in direct_ids}
                      for r in requests]
        return {"subscriptions":[dict(row) for row in subs[:50]],"renewals":renewal_rows,
                "paid_mode":priced,"next_offset":offset+50 if len(subs)>50 else None,
                "billing":self.billing.portal(None)}

    def revoke(self, sub_id):
        with self.approve_lock,self.db() as c:
            c.execute("BEGIN IMMEDIATE")
            if not c.execute("UPDATE ava_subscriptions SET token_hash=NULL WHERE id=?",(sub_id,)).rowcount:
                raise Failure(404,"Subscription not found")
            c.execute("DELETE FROM ava_subscription_links WHERE sub_id=?", (sub_id,))
            c.execute("UPDATE ava_renewals SET status='rejected' WHERE sub_id=? AND status='pending'",(sub_id,))
        return {"ok":True}

    def rotate(self, sub_id):
        token=secrets.token_urlsafe(32)
        with self.approve_lock,self.db() as c:
            c.execute("BEGIN IMMEDIATE")
            row=c.execute("SELECT * FROM ava_subscriptions WHERE id=?",(sub_id,)).fetchone()
            if not row:
                raise Failure(404,"Subscription not found")
            self._user(row)
            cipher = self._link_cipher(c, create=True)
            c.execute("UPDATE ava_subscriptions SET token_hash=? WHERE id=?",(sha256(token.encode()).hexdigest(),sub_id))
            c.execute("INSERT INTO ava_subscription_links(sub_id,token_enc) VALUES(?,?) "
                      "ON CONFLICT(sub_id) DO UPDATE SET token_enc=excluded.token_enc",
                      (sub_id,cipher.encrypt(token.encode()).decode()))
        return {"id":sub_id,"username":row["username"],"path":PUBLIC+token}

    def _adjust_user(self,manager,user_id):
        try:
            _,user=self._api("/api/user/by-id/"+str(user_id),connection=manager.connection)
        except Failure as exc:
            if exc.upstream_status in (403,404):
                raise Failure(404,"کاربر پیدا نشد.") from None
            raise
        if _identity(user)[0]!=user_id or not self._owner(user,manager.admin_id):
            raise Failure(404,"کاربر پیدا نشد.")
        return user

    def manager_users(self,manager,offset):
        self.verify_manager(manager)
        query={"offset":offset,"limit":25,"sort":"username","admin_ids":manager.admin_id}
        _,batch=self._api("/api/users?"+urlencode(query),connection=manager.connection)
        if (not isinstance(batch,dict) or not isinstance(batch.get("users"),list) or len(batch["users"])>25
                or type(batch.get("total")) is not int or batch["total"]<0):
            raise Failure(502,"فهرست پاسارگارد معتبر نیست.")
        if self.credential.current_connection()[0]!=manager.provider:
            raise Failure(401,"اتصال پاسارگارد تغییر کرده؛ دوباره وارد شو.")
        mode=self.manager_mode(manager)
        users=[]
        now=int(time.time())
        for user in batch["users"]:
            ident,name,_=_identity(user)
            if not self._owner(user,manager.admin_id):
                # Do not expose even a count from a provider response that violates scope.
                raise Failure(502,"پاسارگارد فهرست مجاز را برنگرداند.")
            users.append({"id":ident,"username":name,**self._metadata(user),
                          "can_reduce":mode==external.WALLET and user.get("status")=="active" and not changes.expired(user,now)})
        next_offset=offset+len(users)
        return {"mode":mode,"items":users,"total":batch["total"],
                "next_offset":next_offset if users and next_offset<batch["total"] else None}

    def _adjust_pending(self,c,provider,ident):
        if external.in_flight(c,provider,ident) or changes.pending(c,provider,ident) or c.execute("""SELECT 1 FROM ava_renewals r
            JOIN ava_subscriptions s ON s.id=r.sub_id
            WHERE s.provider=? AND s.user_id=? AND r.status IN ('applying','review') LIMIT 1""",(provider,ident)).fetchone():
            raise Failure(409,"یک تغییر قبلی برای این کاربر هنوز تعیین تکلیف نشده.")

    def manager_adjust(self,scope,payload,apply):
        self.verify_manager(scope)
        ident,days,gb,direction=changes.validate_request(payload)
        request=changes.json_text([ident,days,gb,direction])
        nonce=payload.get("nonce")
        if apply and not changes.new_nonce(nonce):
            raise Failure(400,"شناسهٔ عملیات نامعتبر است.")
        now=int(time.time())
        anchor=wallet.number(payload.get("anchor"),0,2**53-1) if apply else now
        with self.approve_lock:
            self.require_manager_wallet(scope)
            if apply:
                with self.db() as c:
                    old=c.execute("SELECT * FROM ava_adjustments WHERE provider=? AND admin=? AND nonce=?",
                                   (scope.provider,scope.admin_id,nonce)).fetchone()
                if old:
                    if old["request"]!=request:
                        raise Failure(409,"شناسهٔ عملیات قبلاً استفاده شده.")
                    if old["state"] in ("applying","review"):
                        raise Failure(409,"وضعیت این تغییر هنوز قطعی نیست؛ دوباره ارسال نکن.")
                    return {"status":old["state"],"amount":old["amount"]}
            if not 0<=now-anchor<=180:
                raise Failure(409,"مهلت تأیید گذشته؛ دوباره مبلغ را بگیر.")
            user=self._adjust_user(scope,ident)
            identity=_identity(user)
            with self.db() as c:
                if apply:
                    c.execute("BEGIN IMMEDIATE")
                self._adjust_pending(c,scope.provider,ident)
                plan=changes.plan(c,scope,identity,user,days,gb,direction,anchor)
                # Reconfirm the exact before/after state and fee if upstream/rates changed.
                signed_plan={**plan,"grants":[g[:4] for g in plan["grants"]]}
                expected=changes.mac(self.adjust_quote_key,scope.provider,scope.admin_id,identity,anchor,request,signed_plan)
                bal=wallet.balance(c,scope.provider,scope.admin_id)
                if not apply:
                    return {"amount":plan["amount"],"balance":bal,"anchor":anchor,"check":expected}
                check=payload.get("check")
                if not isinstance(check,str) or not re.fullmatch(r"[a-f0-9]{64}",check) or not hmac.compare_digest(check,expected):
                    raise Failure(409,"وضعیت کاربر یا مبلغ تغییر کرده؛ دوباره مبلغ را بگیر.")
                amount=plan["amount"]
                if amount>bal:
                    raise wallet.WalletError("Insufficient wallet balance")
                wallet.number(bal+wallet.held_amount(c,scope.provider,scope.admin_id)
                    +wallet.pending_refunds(c,scope.provider,scope.admin_id)+max(0,-amount))
                rowid=c.execute("""INSERT INTO ava_adjustments(provider,admin,user_id,user_created,username,nonce,request,state,amount,plan)
                    VALUES(?,?,?,?,?,?,?,'applying',?,?)""",
                    (scope.provider,scope.admin_id,ident,identity[2],identity[1],nonce,request,amount,changes.json_text(plan))).lastrowid
                if amount>0:
                    wallet.entry(c,scope.provider,scope.admin_id,-amount,"entitlement_debit",rowid,scope.actor)
            try:
                # The provider enforces this key's own-only scope on the actual write.
                _,updated=self._api("/api/user/by-id/"+str(ident),"PUT",plan["target"],connection=scope.connection)
                if (_identity(updated)!=identity or not self._owner(updated,scope.admin_id)
                    or not changes.matches(updated,plan["target"])):
                    raise Failure(502,"Provider did not confirm change")
                if plan["payouts"] and "data_limit" in plan["target"]:
                    # GET expressly loads lifetime traffic; a PUT response need not carry it.
                    current=self._adjust_user(scope,ident)
                    if (_identity(current)!=identity or not changes.matches(current,plan["target"])
                        or not changes.after_reduction_ok(current,plan)):
                        raise Failure(502,"Provider did not confirm the usable balance")
                with self.db() as c:
                    c.execute("BEGIN IMMEDIATE")
                    row=c.execute("SELECT * FROM ava_adjustments WHERE id=?",(rowid,)).fetchone()
                    return changes.finish(c,row,scope.actor,True)
            except Exception:
                with self.db() as c:
                    c.execute("UPDATE ava_adjustments SET state='review' WHERE id=? AND state='applying'",(rowid,))
                raise Failure(502,"نتیجه قطعی نیست؛ مدیر کل باید بررسی کند. دوباره ارسال نکن.") from None

    def _provider(self):
        origin,key=self.credential.current_connection()
        if not origin or not key:
            raise Failure(503,"اتصال پاسارگارد تنظیم نشده.")
        return origin

    def wallet_admin(self, payload=None, actor=None):
        provider=self._provider()
        if payload is None:
            with self.db() as c:
                holds=c.execute("""SELECT h.renewal,h.admin,h.charge,r.status,s.username
                  FROM ava_wallet_holds h JOIN ava_renewals r ON r.id=h.renewal
                  JOIN ava_subscriptions s ON s.id=r.sub_id
                  WHERE h.provider=? AND h.state='held' ORDER BY h.renewal DESC LIMIT 50""",(provider,)).fetchall()
                adjustments=c.execute("""SELECT id,admin,username,amount,state FROM ava_adjustments
                   WHERE provider=? AND state IN ('applying','review') ORDER BY id DESC LIMIT 50""",(provider,)).fetchall()
                return {"rates":wallet.rates(c,provider),"holds":[dict(r) for r in holds],
                        "adjustments":[dict(r) for r in adjustments]}
        action=payload.get("action")
        if action=="configure_mode":
            return self.external.configure(payload)
        if action in external.REVIEW_ACTIONS:
            return self.external.manage(payload,actor)
        if action=="rates" and set(payload)=={"action","gb","day"}:
            values=wallet.number(payload["gb"]),wallet.number(payload["day"])
            with self.db() as c:
                c.execute("""INSERT INTO ava_wallet_rates VALUES(?,?,?) ON CONFLICT(provider)
                    DO UPDATE SET gb=excluded.gb,day=excluded.day""",(provider,*values))
            return {"ok":True}
        if action=="configure_admin" and set(payload)=={"action","id","username","target","expected","rates","expected_rates","reference"}:
            ident=wallet.number(payload["id"],1,2**53-1)
            username,reference=payload["username"],payload["reference"]
            if (not isinstance(username,str) or not 1<=len(username)<=255 or any(ord(x)<32 for x in username)
                    or not isinstance(reference,str) or not re.fullmatch(r"[a-zA-Z0-9_-]{12,64}",reference)):
                raise Failure(400,"اطلاعات ادمین نامعتبر است.")
            connection=self.credential.sync_connection()
            if connection[0]!=provider:
                raise Failure(409,"پاسارگارد تغییر کرده؛ دوباره فهرست را بخوان.")
            _,batch=self._api("/api/admins?"+urlencode({"ids":ident,"limit":2}),connection=connection)
            if not isinstance(batch,dict) or not isinstance(batch.get("admins"),list):
                raise Failure(502,"فهرست مدیران پاسارگارد در دسترس نیست.")
            matches=[r for r in batch["admins"] if isinstance(r,dict) and type(r.get("id")) is int
                     and r["id"]==ident and r.get("username")==username]
            if len(matches)!=1:
                raise Failure(404,"ادمین پاسارگارد پیدا نشد یا نامش تغییر کرده.")
            with self.db() as c:
                c.execute("BEGIN IMMEDIATE")
                with self.credential.guard_sync_connection(connection) as current:
                    if not current:
                        raise Failure(409,"پاسارگارد تغییر کرده؛ دوباره فهرست را بخوان.")
                    external.require_wallet(c,provider,ident)
                    result=wallet.admin_config(c,provider,ident,target=payload["target"],expected=payload["expected"],
                                               custom=payload["rates"],expected_custom=payload["expected_rates"],
                                               reference=reference,actor=actor)
                    c.commit()
            return result
        if action=="credit" and set(payload)=={"action","username","amount","reference"}:
            username,reference=payload["username"],payload["reference"]
            if (not isinstance(username,str) or not 1<=len(username)<=128 or any(ord(x)<32 for x in username)
                    or not isinstance(reference,str) or not re.fullmatch(r"[a-zA-Z0-9_-]{12,64}",reference)):
                raise Failure(400,"اطلاعات شارژ نامعتبر است.")
            amount=wallet.number(payload["amount"],1)
            _,batch=self._api("/api/admins?"+urlencode({"username":username,"limit":2}),provider=provider)
            if not isinstance(batch,dict) or not isinstance(batch.get("admins"),list):
                raise Failure(502,"فهرست مدیران پاسارگارد در دسترس نیست.")
            matches=[r for r in batch["admins"] if isinstance(r,dict) and r.get("username")==username
                     and type(r.get("id")) is int and 0<r["id"]<2**53]
            if len(matches)!=1:
                raise Failure(404,"ادمین پاسارگارد پیدا نشد.")
            with self.db() as c:
                c.execute("BEGIN IMMEDIATE")
                external.require_wallet(c,provider,matches[0]["id"])
                result=wallet.credit(c,provider,matches[0]["id"],amount,reference,actor)
            return {"balance":result}
        if action in ("adjust_capture","adjust_reverse") and set(payload)=={"action","id"}:
            ident=wallet.number(payload["id"],1,2**53-1)
            with self.approve_lock:
                with self.db() as c:
                    row=c.execute("""SELECT * FROM ava_adjustments WHERE id=? AND provider=?
                          AND state IN ('applying','review')""",(ident,provider)).fetchone()
                if not row:
                    raise Failure(404,"عملیات نیازمند بررسی پیدا نشد.")
                _,user=self._api("/api/user/by-id/"+str(row["user_id"]),provider=provider)
                if _identity(user)!=(row["user_id"],row["username"],row["user_created"]):
                    raise Failure(409,"هویت کاربر تغییر کرده؛ بررسی دستی لازم است.")
                finish=action=="adjust_capture"
                plan=json.loads(row["plan"])
                if (not changes.matches(user,plan["target" if finish else "original"])
                    or finish and not changes.after_reduction_ok(user,plan)):
                    raise Failure(409,"وضعیت پاسارگارد با نتیجهٔ انتخاب‌شده مطابقت ندارد.")
                with self.db() as c:
                    c.execute("BEGIN IMMEDIATE")
                    return changes.finish(c,row,actor,finish)
        if action in ("capture","refund") and set(payload)=={"action","id"}:
            ident=wallet.number(payload["id"],1,2**53-1)
            with self.approve_lock:
                with self.db() as c:
                    row=c.execute("""SELECT s.*,h.original,h.target FROM ava_wallet_holds h
                      JOIN ava_renewals r ON r.id=h.renewal JOIN ava_subscriptions s ON s.id=r.sub_id
                      WHERE h.renewal=? AND h.provider=? AND h.state='held'
                      AND r.status IN ('applying','review')""",(ident,provider)).fetchone()
                if not row:
                    raise Failure(404,"تمدید نیازمند بررسی پیدا نشد.")
                provider_user=self._user(row)
                expected=json.loads(row["target"] if action=="capture" else row["original"])
                for key,value in expected.items():
                    matches=(_utc(provider_user.get(key))==_utc(value)) if key=="expire" else (type(provider_user.get(key)) is int and provider_user[key]==value)
                    if not matches:
                        raise Failure(409,"دادهٔ فعلی پاسارگارد با نتیجهٔ انتخاب‌شده مطابقت ندارد؛ مبلغ مسدود ماند.")
                with self.db() as c:
                    c.execute("BEGIN IMMEDIATE")
                    wallet.settle(c,ident,"captured" if action=="capture" else "refunded",actor)
                    changes.finish_renewal_purchase(c,ident,action=="capture")
                    c.execute("UPDATE ava_renewals SET status=? WHERE id=?",("approved" if action=="capture" else "rejected",ident))
            return {"ok":True}
        raise Failure(400,"عملیات کیف پول نامعتبر است.")

    def manager_action(self, manager, payload):
        with self.approve_lock:
            if payload.get("action")=="request_increase":
                return self.external.submit(manager,payload)
            self.require_manager_wallet(manager)
            return self._wallet_manager_action(manager,payload)

    def _wallet_manager_action(self, manager, payload):
        if payload.get("action") in billing.ACTIONS:
            return self.billing.manage(manager,manager.actor,payload)
        action=payload.get("action")
        if action=="quote_adjust" and set(payload)=={"action","id","days","gb","direction"}:
            return self.manager_adjust(manager,payload,False)
        if action=="apply_adjust" and set(payload)=={"action","id","days","gb","direction","nonce","anchor","check"}:
            return self.manager_adjust(manager,payload,True)
        if action=="sales" and set(payload)=={"action",*wallet.SALES}:
            self.verify_manager(manager)
            with self.db() as c:
                c.execute("BEGIN IMMEDIATE")
                values=wallet.sale_prices(c,manager.provider,manager.admin_id,payload["retail_gb"],payload["retail_day"])
                # Legacy reseller columns are retained only for old backups; not exposed or used.
                c.execute("""INSERT INTO ava_wallet_sale_rates VALUES(?,?,?,?,0,0)
                    ON CONFLICT(provider,admin) DO UPDATE SET retail_gb=excluded.retail_gb,
                    retail_day=excluded.retail_day""",(manager.provider,manager.admin_id,*values))
            return {"ok":True}
        if action=="quote" and set(payload)=={"action","id","days","gb"}:
            ident=wallet.number(payload["id"],1,2**53-1)
            self.verify_manager(manager)
            with self.db() as c:
                row=c.execute("""SELECT s.*,r.status FROM ava_renewals r JOIN ava_subscriptions s
                    ON s.id=r.sub_id WHERE r.id=?""",(ident,)).fetchone()
            if row is None:
                raise Failure(404,"درخواست پیدا نشد.")
            self._managed_user(row,manager)
            if row["status"]!="pending":
                raise Failure(409,"این درخواست دیگر در انتظار تأیید نیست.")
            with self.db() as c:
                charge,quote=wallet.pricing(c,manager.provider,manager.admin_id,payload["days"],payload["gb"],"retail")
                return {"charge":charge,"quote":quote,"balance":wallet.balance(c,manager.provider,manager.admin_id)}
        if action=="reject" and set(payload)=={"action","id"}:
            ident=wallet.number(payload["id"],1,2**53-1)
            return self.decide(ident,manager.actor,scope=manager)
        if action=="approve" and set(payload)=={"action","id","days","gb","expected"}:
            ident=wallet.number(payload["id"],1,2**53-1)
            return self.decide(ident,manager.actor,wallet.number(payload["days"],0,366),scope=manager,
                               gb=wallet.number(payload["gb"],0,10000),
                               expected=wallet.number(payload["expected"]))
        raise Failure(400,"عملیات تمدید نامعتبر است.")

    @staticmethod
    def renewal_change(user,days,gb):
        if type(days) is not int or not 0<=days<=366 or type(gb) is not int or not 0<=gb<=10000 or not (days or gb):
            raise Failure(400,"Invalid renewal period")
        if user.get("status") not in ("active","expired","limited"):
            raise Failure(409,"This subscription requires manager review")
        change,original={},{}
        target_text=None
        if days:
            exp=_utc(user.get("expire"))
            if not exp:
                raise Failure(409,"حساب تاریخ انقضای قابل تمدید ندارد.")
            original["expire"]=exp.isoformat()
            target_text=(max(exp,datetime.now(timezone.utc))+timedelta(days=days)).replace(microsecond=0).isoformat()
            change["expire"]=target_text
        if gb:
            limit=user.get("data_limit")
            if type(limit) is not int or not 0<limit or limit+gb*wallet.GIB>2**53-1:
                raise Failure(409,"برای حساب نامحدود یا سقف نامعتبر نمی‌شود حجم اضافه کرد.")
            original["data_limit"]=limit
            change["data_limit"]=limit+gb*wallet.GIB
        return change,original,target_text

    def decide(self, request_id, manager, days=None, *, scope=None, gb=0, market="retail", expected=None, direct=False, quote_only=False, billing=None):
        with self.approve_lock:
            if scope is not None:
                self.verify_manager(scope)
                self.require_manager_wallet(scope)
            with self.db() as c:
                row=c.execute("""SELECT s.*,r.status FROM ava_renewals r JOIN ava_subscriptions s
                    ON s.id=r.sub_id WHERE r.id=?""",(request_id,)).fetchone()
                billed=c.execute("SELECT id,owner FROM ava_billing_invoices WHERE renewal=?",(request_id,)).fetchone()
                if (billed is None)!=(billing is None):
                    raise Failure(409,"این درخواست باید از بخش فاکتورها بررسی شود.")
                if billing is not None and (billed["owner"]!=billing["owner"] or billing["renewal"]!=request_id):
                    raise Failure(409,"فاکتور تغییر کرده است.")
                paid_mode=bool(row and wallet.pricing_enabled(c,row["provider"]))
            if scope is not None:
                if row is None:
                    raise Failure(404,"درخواست پیدا نشد.")
                user=self._managed_user(row,scope)
            else:
                user=None
            if row is None or row["status"]!="pending":
                raise Failure(409,"Request is not pending")
            if days is None:
                with self.db() as c:
                    c.execute("UPDATE ava_renewals SET status='rejected',manager=? WHERE id=?",(manager,request_id))
                return {"status":"rejected"}
            if not row["token_hash"]:
                raise Failure(409,"Subscription was revoked")
            if scope is None and paid_mode and not direct:
                raise Failure(409,"برای تمدید با تعرفه، از حساب ادمین مسئول وارد شو.")
            if type(days) is not int or not 0<=days<=366 or type(gb) is not int or not 0<=gb<=10000 or not (days or gb):
                raise Failure(400,"Invalid renewal period")
            direct_admin=None
            if direct:
                direct_provider,direct_admin=self._direct_admin()
                if direct_provider!=row["provider"]:
                    raise Failure(404,"کاربر مستقیم پیدا نشد.")
            user=user or self._user(row)
            if direct_admin is not None and not self._owner(user,direct_admin["id"]):
                raise Failure(404,"این درخواست متعلق به مشتری مستقیم مدیر کل نیست.")
            if billing is not None and not self._owner(user,billing["owner"]):
                raise Failure(404,"این درخواست دیگر متعلق به این مسئول نیست.")
            change,original,target_text=self.renewal_change(user,days,gb)
            with self.db() as c:
                c.execute("BEGIN IMMEDIATE")
                direct_quote=None
                if scope is None:
                    rate=self._direct_rates(c,row["provider"],user.get("admin"))
                    if billing is not None:
                        direct_quote=billing["total"]
                    elif direct:
                        direct_quote=self._direct_total(rate,days,gb)
                        if quote_only:
                            return {"quote":direct_quote}
                        if type(expected) is not int or expected!=direct_quote:
                            raise Failure(409,"قیمت تغییر کرد؛ دوباره محاسبه کن.")
                    elif rate is not None or wallet.pricing_enabled(c,row["provider"]):
                        raise Failure(409,"برای تمدید از تعرفهٔ مشتری مستقیم یا حساب نماینده استفاده کن.")
                self._adjust_pending(c,row["provider"],row["user_id"])
                if not c.execute("""UPDATE ava_renewals SET status='applying',manager=?,days=?,target=?
                    WHERE id=? AND status='pending'""",(manager,days,target_text,request_id)).rowcount:
                    raise Failure(409,"Request is not pending")
                charge,quote=(None,None) if scope is None else wallet.reserve(
                    c,request_id,scope.provider,scope.admin_id,days,gb,market,json.dumps(original),json.dumps(change),manager,
                    expected,frozen=(billing["charge"],billing["total"]) if billing is not None else None)
                if scope is not None:
                    effective=({"gb":billing["rate_gb"],"day":billing["rate_day"]} if billing is not None else
                               wallet.admin_rates(c,scope.provider,scope.admin_id) or wallet.rates(c,scope.provider))
                    used,life=changes.usage(user)
                    grants=[]
                    if gb:
                        grants.append(["data_limit",original["data_limit"],change["data_limit"],effective["gb"],used,life])
                    if days:
                        end=changes.epoch(target_text)
                        grants.append(["expire",end-days*changes.DAY,end,effective["day"],used,life])
                    c.execute("INSERT INTO ava_renewal_purchase_plans VALUES(?,?,?,?,?,?)",
                              (request_id,scope.provider,scope.admin_id,row["user_id"],row["created_at"],changes.json_text(grants)))
            try:
                # The manager's own-scoped key is used for the provider write, never the global key.
                conn=scope.connection if scope is not None else None
                _, updated=self._api("/api/user/by-id/"+str(row["user_id"]), "PUT", change,row["provider"],connection=conn)
                if (_identity(updated)!=_identity(user)
                    or (scope is not None and not self._owner(updated,scope.admin_id))
                    or (direct_admin is not None and not self._owner(updated,direct_admin["id"]))
                    or ("expire" in change and _utc(updated.get("expire"))!=_utc(target_text))
                    or ("data_limit" in change and updated.get("data_limit")!=change["data_limit"])):
                    raise Failure(502,"Provider did not confirm renewal")
            except Exception:
                with self.db() as c:
                    c.execute("UPDATE ava_renewals SET status='review' WHERE id=?",(request_id,))
                raise Failure(502,"نتیجهٔ تمدید قطعی نیست؛ مدیر کل باید بررسی کند. دوباره ارسال نکن.") from None
            with self.db() as c:
                c.execute("BEGIN IMMEDIATE")
                if scope is not None:
                    wallet.settle(c,request_id,"captured",manager)
                    changes.finish_renewal_purchase(c,request_id,True)
                c.execute("UPDATE ava_renewals SET status='approved' WHERE id=?",(request_id,))
            return {"status":"approved","expires_at":target_text,**({"charged":charge,"quoted":quote} if scope else {"quoted":direct_quote} if direct else {})}
