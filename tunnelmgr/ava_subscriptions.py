"""Stable, revocable customer links and manager-approved PasarGuard renewals."""
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import http.client
import json
import re
import secrets
import sqlite3
import time
from threading import BoundedSemaphore, Lock
from urllib.parse import urlencode, urlsplit

from ava_service import CredentialStore, _PinnedHttps

PUBLIC = "/ava/sub/"
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
ADMIN = "/api/v1/settings/ava-service/subscriptions"
DIRECTORY = "/api/v1/settings/ava-service/directory"
CUSTOMER = "/api/v1/ava-service/customer"
MAX_SUB = 2 * 1024 * 1024
SYNC_INTERVAL = 60
SYNC_MAX_BACKOFF = 300
DIRECTORY_PAGE_SIZE = 25
DIRECTORY_SORTS = {"username": "username", "expire": "expire", "usage": "used_traffic"}
DIRECTORY_STATUSES = ("active", "on_hold", "limited", "expired", "disabled")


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


def migrate(c):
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
        self.approve_lock = Lock()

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

    def _directory_by_status(self, offset, direction, connection):
        # PasarGuard can filter but cannot order by status. Walk its five
        # known status buckets, asking only for the slice overlapping this page.
        # This keeps position/count global without downloading the full list.
        statuses = DIRECTORY_STATUSES if direction == "asc" else reversed(DIRECTORY_STATUSES)
        rows, seen, total = [], set(), 0
        for status in statuses:
            remaining = DIRECTORY_PAGE_SIZE - len(rows)
            relative = max(0, offset - total) if remaining else 0
            limit = remaining or 1
            batch = self._directory_batch("users", {"offset": relative,
                "limit": limit, "sort": "username", "status": status}, connection)
            if (any(not isinstance(row, dict) or type(row.get("id")) is not int or row.get("status") != status
                    for row in batch["users"])
                    or len(batch["users"]) != min(limit, max(0, batch["total"] - relative))):
                raise Failure(502, "Invalid provider status page")
            total += batch["total"]
            if remaining:
                for row in batch["users"]:
                    if row["id"] in seen:
                        raise Failure(502, "Provider status changed while reading the directory")
                    seen.add(row["id"])
                    rows.append(row)
        return {"users": rows, "total": total}

    def directory(self, kind, offset, sort="username", direction="asc"):
        if (kind not in ("users", "admins") or type(offset) is not int or not 0 <= offset <= 999999
                or not isinstance(sort, str) or sort not in (*DIRECTORY_SORTS, "status")
                or direction not in ("asc", "desc") or kind == "admins" and (sort, direction) != ("username", "asc")):
            raise Failure(400, "Invalid directory query")
        if not self.slots.acquire(blocking=False):
            raise Failure(503, "Service busy")
        try:
            connection = self.credential.sync_connection()
            if sort == "status":
                batch = self._directory_by_status(offset, direction, connection)
            else:
                upstream_sort = ("-" if direction == "desc" else "") + DIRECTORY_SORTS[sort]
                query = {"offset": offset, "limit": DIRECTORY_PAGE_SIZE, "sort": upstream_sort}
                batch = self._directory_batch(kind, query, connection)
        except Failure as exc:
            if exc.upstream_status in (401, 403):
                return {"state": "forbidden", "items": [], "next_offset": None}
            if exc.status == 503 and not self.credential.current_connection()[1]:
                return {"state": "unconfigured", "items": [], "next_offset": None}
            raise
        finally:
            self.slots.release()

        def name(row):
            username = row.get("username") if isinstance(row, dict) else None
            if (not isinstance(username, str) or not 1 <= len(username) <= 255
                    or any(ord(char) < 32 for char in username)):
                raise Failure(502, "Invalid provider account")
            return username

        items = []
        for row in batch[kind]:
            item = {"username": name(row)}
            status = row.get("status")
            item["status"] = status if status in DIRECTORY_STATUSES else None
            if kind == "users":
                owner = row.get("admin")
                item["operator"] = name(owner) if isinstance(owner, dict) and owner.get("username") else None
                for key, source in (("id", "id"), ("used_bytes", "used_traffic"),
                                    ("limit_bytes", "data_limit"), ("total_bytes", "lifetime_used_traffic")):
                    value = row.get(source)
                    if type(value) is int and (1 if key == "id" else 0) <= value <= 2**53 - 1:
                        item[key] = value
                if "data_limit" in row and row["data_limit"] is None:
                    item["limit_bytes"] = 0  # explicit null is an unlimited account in PasarGuard
                for key, source in (("expires_at", "expire"), ("last_activity", "online_at")):
                    stamp = _utc(row.get(source))
                    if stamp is not None:
                        item[key] = stamp.isoformat()
            items.append(item)
        following = offset + len(items)
        return {"state": "connected", "items": items, "total": batch["total"],
                "next_offset": following if items and following < batch["total"] and following <= 999999 else None}

    def _user(self, row):
        try:
            _, user = self._api("/api/user/by-id/" + str(row["user_id"]), provider=row["provider"])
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
        """One read-only provider sweep; persist stable Ava links only for new identities."""
        connection = self.credential.sync_connection()
        if not connection[0] or not connection[1]:
            return
        offset = 0
        while offset is not None:
            if self.credential.sync_connection() != connection:
                return
            # Reserve at most one slot for background work; leave the other slots for requests.
            if not self.slots.acquire(blocking=False):
                raise Failure(503, "Service busy")
            try:
                page = self.issue_batch(offset, include_paths=False, sync_connection=connection)
            finally:
                self.slots.release()
            offset = page["next_offset"]
            if offset is not None:
                time.sleep(0.1)

    def sync_loop(self, is_central, *, wait=time.sleep):
        """Serial background sync, independent of browser sessions; slow down on failure."""
        delay = 0
        while True:
            if delay:
                wait(delay)
            try:
                if self.credential.current_connection()[1] and is_central():
                    self.sync_users()
                delay = SYNC_INTERVAL
            except (Failure, sqlite3.Error):
                delay = min(max(delay, SYNC_INTERVAL) * 2, SYNC_MAX_BACKOFF)

    def issue_batch(self, offset, username=None, *, include_paths=True, sync_connection=None):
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
        if not include_paths and not identities and offset < total:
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
        following = offset + len(identities)
        next_offset = following if username is None and identities and following < total else None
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

    def customer(self, token, action):
        row = self._lookup(token)
        info = self._metadata(self._user(row))
        with self.db() as c:
            if action == "request":
                c.execute("BEGIN IMMEDIATE")
                # Revalidate in the write transaction after the upstream read.
                if not c.execute("SELECT 1 FROM ava_subscriptions WHERE id=? AND token_hash=?",
                                 (row["id"],sha256(token.encode()).hexdigest())).fetchone():
                    raise Failure(404,"Subscription not found")
                if info["status"] in ("unknown","disabled","on_hold") or not info["expires_at"]:
                    raise Failure(409,"This subscription requires manager review")
                c.execute("INSERT OR IGNORE INTO ava_renewals(sub_id,status) VALUES(?,'pending')",(row["id"],))
            latest = c.execute("SELECT status FROM ava_renewals WHERE sub_id=? ORDER BY id DESC LIMIT 1",(row["id"],)).fetchone()
        return {**info,"renewal":latest["status"] if latest else None}

    def admin_list(self, offset=0):
        with self.db() as c:
            subs=c.execute("SELECT id,username,token_hash IS NOT NULL AS enabled FROM ava_subscriptions ORDER BY id DESC LIMIT 51 OFFSET ?",(offset,)).fetchall()
            requests=c.execute("""SELECT r.id,r.status,r.requested_at,r.days,s.username
                FROM ava_renewals r JOIN ava_subscriptions s ON s.id=r.sub_id
                ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'review' THEN 1 ELSE 2 END,r.id DESC LIMIT 50""").fetchall()
        return {"subscriptions":[dict(row) for row in subs[:50]],"renewals":[dict(row) for row in requests],
                "next_offset":offset+50 if len(subs)>50 else None}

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

    def decide(self, request_id, manager, days=None):
        with self.approve_lock:
            with self.db() as c:
                row=c.execute("""SELECT s.*,r.status FROM ava_renewals r JOIN ava_subscriptions s
                    ON s.id=r.sub_id WHERE r.id=?""",(request_id,)).fetchone()
                if row is None or row["status"]!="pending":
                    raise Failure(409,"Request is not pending")
                if days is None:
                    c.execute("UPDATE ava_renewals SET status='rejected',manager=? WHERE id=?",(manager,request_id))
                    return {"status":"rejected"}
                if not row["token_hash"]:
                    raise Failure(409,"Subscription was revoked")
            if type(days) is not int or not 1<=days<=366:
                raise Failure(400,"Invalid renewal period")
            user=self._user(row)
            exp=_utc(user.get("expire"))
            if not exp or user.get("status") not in ("active","expired","limited"):
                raise Failure(409,"This subscription requires manager review")
            target=(max(exp,datetime.now(timezone.utc))+timedelta(days=days)).replace(microsecond=0)
            target_text=target.isoformat()
            with self.db() as c:
                c.execute("UPDATE ava_renewals SET status='applying',manager=?,days=?,target=? WHERE id=?",
                          (manager,days,target_text,request_id))
            try:
                # Replace with an absolute expiry. Never reset quota or clear usage.
                _, updated=self._api("/api/user/by-id/"+str(row["user_id"]), "PUT", {"expire":target_text},row["provider"])
                if _identity(updated)!=_identity(user) or _utc(updated.get("expire"))!=target:
                    raise Failure(502,"Provider did not confirm renewal")
            except Exception:
                with self.db() as c:
                    c.execute("UPDATE ava_renewals SET status='review' WHERE id=?",(request_id,))
                raise Failure(502,"Renewal needs manual reconciliation; do not retry automatically") from None
            with self.db() as c:
                c.execute("UPDATE ava_renewals SET status='approved' WHERE id=?",(request_id,))
            return {"status":"approved","expires_at":target_text}
