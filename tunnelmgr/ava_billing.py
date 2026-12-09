"""Private, manually reviewed payment invoices for PasarGuard subscriptions."""
from base64 import b64decode, b64encode, urlsafe_b64decode, urlsafe_b64encode
from binascii import Error as Base64Error
from datetime import datetime, timezone
import hmac
import json
import re
import secrets
import sqlite3
import struct
import time
from urllib.parse import urlencode

from ava_service import CredentialStore
import ava_wallet as wallet

MAX_IMAGE = 2 * 1024 * 1024
MAX_BODY = ((MAX_IMAGE + 2) // 3) * 4 + 128
EXPIRES = 30 * 60
HISTORY_PAGE = 20
RETENTION = 90 * 86400
OPEN = ('awaiting_receipt', 'pending', 'applying', 'review')
VISIBLE = "('pending','applying','review','approved','rejected')"
ACTIONS = {'billing_card', 'billing_receipt', 'billing_accept', 'billing_reject'}


def fail(status, text):
    from ava_subscriptions import Failure
    return Failure(status, text)


def migrate(c):
    c.execute("""CREATE TABLE IF NOT EXISTS ava_billing_cards(
        provider TEXT NOT NULL, owner INTEGER NOT NULL, secret BLOB NOT NULL,
        PRIMARY KEY(provider,owner))""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_billing_invoices(
        seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE,
        sub_id INTEGER NOT NULL REFERENCES ava_subscriptions(id),
        provider TEXT NOT NULL, owner INTEGER NOT NULL, direct INTEGER NOT NULL,
        days INTEGER NOT NULL, gb INTEGER NOT NULL, total INTEGER NOT NULL,
        charge INTEGER NOT NULL, rate_gb INTEGER NOT NULL, rate_day INTEGER NOT NULL,
        card BLOB, image BLOB, image_at INTEGER,
        state TEXT NOT NULL, expires INTEGER NOT NULL, reason TEXT,
        renewal INTEGER UNIQUE REFERENCES ava_renewals(id))""")
    c.execute("CREATE INDEX IF NOT EXISTS ava_billing_sub ON ava_billing_invoices(sub_id,seq DESC)")
    c.execute("CREATE INDEX IF NOT EXISTS ava_renewals_history ON ava_renewals(sub_id,id DESC)")
    c.execute("CREATE INDEX IF NOT EXISTS ava_billing_owner ON ava_billing_invoices(provider,owner,seq DESC)")
    c.execute("""CREATE UNIQUE INDEX IF NOT EXISTS ava_billing_unsubmitted
        ON ava_billing_invoices(sub_id) WHERE state='awaiting_receipt' AND renewal IS NULL""")


def jpeg(value):
    """Validate marker/length structure, size and image bounds, then strip metadata."""
    if not isinstance(value, str) or not 1 <= len(value) <= MAX_BODY - 80:
        raise fail(400, 'تصویر رسید باید JPEG و حداکثر ۲ مگابایت باشد.')
    try:
        data = b64decode(value, validate=True)
        if not 4 <= len(data) <= MAX_IMAGE or data[:2] != b'\xff\xd8':
            raise ValueError()
        clean = bytearray(data[:2])
        at = 2
        dimensions = False
        scan = False
        scanned = False
        # The Android client produces ordinary baseline JPEG, not arbitrary image containers.
        while at < len(data):
            if scan:
                start = at
                while True:
                    at = data.find(b'\xff', at)
                    if at < 0 or at + 1 >= len(data):
                        raise ValueError()
                    trail = data[at + 1]
                    if trail == 0 or 0xd0 <= trail <= 0xd7:
                        at += 2
                        continue
                    break
                if at == start:
                    raise ValueError()
                clean.extend(data[start:at])
                scan = False
            if data[at] != 0xff:
                raise ValueError()
            while at < len(data) and data[at] == 0xff:
                at += 1
            if at >= len(data):
                raise ValueError()
            marker = data[at]
            at += 1
            if marker == 0xd9:
                if not (dimensions and scanned and at == len(data)):
                    raise ValueError()
                return bytes(clean + b'\xff\xd9')
            if marker not in {0xc0, 0xc2, 0xc4, 0xdb, 0xdd, 0xda, 0xfe, *range(0xe0, 0xf0)}:
                raise ValueError()
            size = int.from_bytes(data[at:at + 2], 'big')
            end = at + size
            if size < 2 or end > len(data):
                raise ValueError()
            if marker in (0xc0, 0xc2):
                if size < 11 or dimensions or data[at+2] != 8:
                    raise ValueError()
                y, x = int.from_bytes(data[at+3:at+5], 'big'), int.from_bytes(data[at+5:at+7], 'big')
                n = data[at+7]
                if not (n in (1, 3) and size == 8 + n * 3 and 1 <= x <= 4096 and 1 <= y <= 4096 and x*y <= 12_000_000):
                    raise ValueError()
                dimensions = True
            if marker == 0xda:
                if not dimensions or size < 8:
                    raise ValueError()
                scan = scanned = True
            if marker < 0xe0:  # no EXIF, comments, embedded thumbnails or location metadata
                clean.extend((0xff, marker))
                clean.extend(data[at:end])
            at = end
    except (ValueError, Base64Error):
        pass
    raise fail(400, 'تصویر رسید JPEG معتبر نیست یا اندازهٔ آن بیش از حد است.')


class Billing:
    def __init__(self, app, directory):
        self.app = app
        self.store = CredentialStore(directory, 'ava-billing-private')

    def cipher(self, create=False):
        try:
            self.store._directory(create=create)
            return self.store.wrapping_cipher(create=create)
        except Exception:
            raise fail(503, 'ذخیرهٔ امن اطلاعات پرداخت در دسترس نیست.') from None

    def unpack(self, blob):
        if blob is None:
            return dict(card=None, holder=None)
        try:
            return json.loads(self.cipher().decrypt(blob))
        except Exception:
            raise fail(503, 'اطلاعات پرداخت در دسترس نیست.') from None

    @staticmethod
    def latest(c, sub_id):
        return c.execute("""SELECT i.*,COALESCE(r.status,i.state) AS status
            FROM ava_billing_invoices i LEFT JOIN ava_renewals r ON r.id=i.renewal
            WHERE i.sub_id=? ORDER BY i.seq DESC LIMIT 1""",(sub_id,)).fetchone()

    @staticmethod
    def expiry(row):
        return row['status']=='awaiting_receipt' and row['expires']<=int(time.time())

    def _visible_state(self, row, user):
        same = self.app._owner(user,row['owner'])
        state = row['status']
        if self.expiry(row) or (state=='awaiting_receipt' and not same):
            state = 'expired'
        transfer_review = not same and state in ('pending','applying','review')
        return ('review' if transfer_review else state), same, transfer_review

    def view(self, row, user):
        if row is None:
            return None
        state,same,transfer_review = self._visible_state(row,user)
        card = self.unpack(row['card'] if same and state=='awaiting_receipt' else None)
        reason = row['reason']
        if state=='rejected' and not reason:
            reason = 'تمدید پس از بررسی اعمال نشد؛ با مسئول سرویس تماس بگیر.'
        transfer_note='مالک سرویس تغییر کرده؛ برای بررسی پرداخت با مسئول قبلی یا پشتیبانی تماس بگیر.'
        return {'id':row['id'],'days':row['days'],'gb':row['gb'],'total_toman':row['total'],
                **card,'status':state,'expires_at':datetime.fromtimestamp(row['expires'],timezone.utc).isoformat(),
                'rejection_reason':reason, **({'review_reason':transfer_note} if transfer_review else {})}

    @staticmethod
    def _cursor(kind, number):
        # Account scope is checked by resolving this key against the current subscription in SQLite.
        # It is independent of the access token so valid history survives subscription-token rotation.
        return urlsafe_b64encode(struct.pack("!BQ",kind,number)).decode("ascii")

    @classmethod
    def _cursor_values(cls, value):
        try:
            if not isinstance(value,str) or not re.fullmatch(r"[A-Za-z0-9_-]{12}",value):
                raise ValueError()
            kind,number=struct.unpack("!BQ",urlsafe_b64decode(value))
            if kind not in (0,1) or not 1<=number<=2**63-1 or cls._cursor(kind,number)!=value:
                raise ValueError()
            return kind,number
        except (ValueError,TypeError,struct.error):
            raise fail(400,'نشانهٔ صفحهٔ تاریخچه نامعتبر است.') from None

    def status(self, c, sub, user, before=None):
        sub_id=sub['id']
        # Existing invoice timestamps were issued with a fixed 1800-second lifetime;
        # subtract that original lifetime without rewriting any stored records.
        values=(sub_id,sub['provider'],sub_id)
        bounds=""
        if before is not None:
            kind,number=self._cursor_values(before)
            if kind==1:
                checkpoint=c.execute("SELECT expires-1800 AS created FROM ava_billing_invoices WHERE sub_id=? AND seq=?",(sub_id,number)).fetchone()
            else:
                checkpoint=c.execute("""SELECT COALESCE(CAST(strftime('%s',r.requested_at) AS INTEGER),-1) AS created
                    FROM ava_renewals r WHERE r.sub_id=? AND r.id=? AND NOT EXISTS
                    (SELECT 1 FROM ava_billing_invoices i WHERE i.renewal=r.id)""",(sub_id,number)).fetchone()
            if checkpoint is None:
                raise fail(400,'نشانهٔ صفحهٔ تاریخچه نامعتبر است.')
            bounds="WHERE (created,kind,number)<(?,?,?)"
            values+=checkpoint['created'],kind,number
        rows=c.execute(f"""WITH recorded AS (
                SELECT i.seq AS number,1 AS kind,i.id AS public_id,
                       i.expires-1800 AS created,i.expires,i.owner,
                       COALESCE(r.status,i.state) AS status,i.days,i.gb,i.total AS total_toman,
                       i.reason AS rejection_reason
                FROM ava_billing_invoices i LEFT JOIN ava_renewals r ON r.id=i.renewal
                WHERE i.sub_id=?
                UNION ALL
                SELECT r.id AS number,0 AS kind,'legacy-'||r.id AS public_id,
                       COALESCE(CAST(strftime('%s',r.requested_at) AS INTEGER),-1),NULL,NULL,
                       r.status,COALESCE(h.days,r.days),h.gb,h.quote,NULL
                FROM ava_renewals r LEFT JOIN ava_wallet_holds h ON h.renewal=r.id AND h.provider=?
                WHERE r.sub_id=? AND NOT EXISTS (SELECT 1 FROM ava_billing_invoices i WHERE i.renewal=r.id)
            ) SELECT * FROM recorded {bounds} ORDER BY created DESC,kind DESC,number DESC LIMIT ?""",
            (*values,HISTORY_PAGE+1)).fetchall()
        history=[]
        for row in rows[:HISTORY_PAGE]:
            # No card, receipt, username, bearer, wholesale cost, or secret is selected by this query.
            status=self._visible_state(row,user)[0] if row['kind']==1 else row['status']
            history.append({'id':row['public_id'],'status':status,
                'created_at':datetime.fromtimestamp(row['created'],timezone.utc).isoformat() if row['created']>=0 else '',
                'days':row['days'],'gb':row['gb'],'total_toman':row['total_toman'],
                'rejection_reason':row['rejection_reason']})
        anchor=rows[HISTORY_PAGE-1] if len(rows)>HISTORY_PAGE else None
        return {'invoice':self.view(self.latest(c,sub_id),user),'history':history,
                'next_before':self._cursor(anchor['kind'],anchor['number']) if anchor is not None else None}

    @staticmethod
    def bind(c, sub_id, invoice):
        # Supersede an old receipt-less request rather than hold two approvals for one user.
        c.execute("""UPDATE ava_renewals SET status='rejected'
            WHERE sub_id=? AND status='pending' AND id NOT IN
            (SELECT renewal FROM ava_billing_invoices WHERE renewal IS NOT NULL)""",(sub_id,))
        try:
            renewal=c.execute("INSERT INTO ava_renewals(sub_id,status) VALUES(?,'pending')",(sub_id,)).lastrowid
        except sqlite3.IntegrityError:
            raise fail(409,'درخواست تمدید دیگری برای این حساب باز است.') from None
        c.execute("UPDATE ava_billing_invoices SET renewal=?,state='pending' WHERE id=?",(renewal,invoice))

    def quote(self, c, sub, user, days, gb, is_direct):
        owner=user['admin']['id']
        if is_direct:
            charge, total = 0, self.app._direct_total(self.app._direct_rates(c,sub['provider'],user['admin']),days,gb)
            wholesale = {'day':0,'gb':0}
        else:
            charge,total = wallet.pricing(c,sub['provider'],owner,days,gb,'retail')
            wholesale=wallet.admin_rates(c,sub['provider'],owner) or wallet.rates(c,sub['provider'])
            if total is None:
                raise fail(409,'قیمت فروش این سرویس هنوز ثبت نشده.')
        return total,charge,wholesale

    def order(self, token, payload):
        action=payload.get('action')
        sub=self.app._lookup(token)
        user=self.app._user(sub)
        owner=user.get('admin')
        if not isinstance(owner,dict) or type(owner.get('id')) is not int or not 1<=owner['id']<2**53:
            raise fail(409,'مسئول سرویس مشخص نیست.')
        owner_id=owner['id']
        stamp=int(time.time())
        if action=='invoice' and set(payload)=={'action','days','gb'}:
            days=wallet.number(payload['days'],0,366); gb=wallet.number(payload['gb'],0,10000)
            self.app.renewal_change(user,days,gb)
            provider, owner_admin=self.app._direct_admin()
            if provider!=sub['provider']:
                raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
            direct=self.app._owner(user,owner_admin['id'])
            with self.app.db() as c:
                c.execute('BEGIN IMMEDIATE')
                self.check_token(c,sub,token)
                from ava_external import mode, EXTERNAL
                if not direct and mode(c,sub['provider'],owner_id)==EXTERNAL:
                    raise fail(409,'برای تمدید با نماینده سرویس تماس بگیر.')
                current=self.latest(c,sub['id'])
                if current is not None and current['status'] in OPEN:
                    if current['renewal'] is not None:
                        return {'invoice':self.view(current,user)}
                    if not self.expiry(current) and current['owner']==owner_id:
                        if (current['days'],current['gb'])!=(days,gb):
                            raise fail(409,'یک فاکتور باز داری. برای تغییر سفارش صبر کن تا منقضی شود.')
                        return {'invoice':self.view(current,user)}
                    c.execute("UPDATE ava_billing_invoices SET state='expired',card=NULL WHERE seq=?",(current['seq'],))
                total,charge,rates=self.quote(c,sub,user,days,gb,direct)
                row=c.execute('SELECT secret FROM ava_billing_cards WHERE provider=? AND owner=?',
                              (sub['provider'],owner_id)).fetchone()
                if total and row is None:
                    raise fail(409,'مسئول سرویس هنوز شمارهٔ کارت پرداخت ثبت نکرده.')
                ident=secrets.token_urlsafe(24)
                c.execute("""INSERT INTO ava_billing_invoices
                    (id,sub_id,provider,owner,direct,days,gb,total,charge,rate_gb,rate_day,card,state,expires)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (ident,sub['id'],sub['provider'],owner_id,direct,days,gb,total,charge,rates['gb'],rates['day'],
                     row['secret'] if total else None,'awaiting_receipt',stamp+EXPIRES))
                if not total:
                    self.bind(c,sub['id'],ident)
                return {'invoice':self.view(self.latest(c,sub['id']),user)}
        if action!='receipt' or set(payload)!={'action','id','image'}:
            raise fail(400,'درخواست فاکتور نامعتبر است.')
        ident=self.identifier(payload)
        data=jpeg(payload['image'])
        with self.app.db() as c:
            c.execute('BEGIN IMMEDIATE')
            self.check_token(c,sub,token)
            current=self.latest(c,sub['id'])
            if current is None or current['id']!=ident or current['owner']!=owner_id:
                raise fail(404,'فاکتور پیدا نشد.')
            if current['image'] is not None:
                if hmac.compare_digest(self.cipher().decrypt(current['image']),data):
                    return {'invoice':self.view(current,user)}
                raise fail(409,'این فاکتور قبلاً رسید دارد.')
            if current['status']!='awaiting_receipt' or self.expiry(current):
                raise fail(409,'این فاکتور دیگر رسید نمی‌پذیرد.')
            self.bind(c,sub['id'],ident)
            c.execute("UPDATE ava_billing_invoices SET image=?,image_at=?,card=NULL WHERE id=?",
                      (self.cipher().encrypt(data),stamp,ident))
            return {'invoice':self.view(self.latest(c,sub['id']),user)}

    @staticmethod
    def identifier(payload):
        ident=payload.get('id')
        if not isinstance(ident,str) or not re.fullmatch(r'[A-Za-z0-9_-]{32}',ident):
            raise fail(400,'شناسهٔ فاکتور نامعتبر است.')
        return ident

    @staticmethod
    def check_token(c, sub, token):
        from hashlib import sha256
        if not c.execute('SELECT 1 FROM ava_subscriptions WHERE id=? AND token_hash=?',
                         (sub['id'],sha256(token.encode()).hexdigest())).fetchone():
            raise fail(404,'اشتراک پیدا نشد.')

    def identity(self, scope):
        if scope is None:
            provider,admin=self.app._direct_admin()
            return provider,admin['id'],True
        self.app.verify_manager(scope)
        return scope.provider,scope.admin_id,False

    def portal(self, scope):
        from ava_subscriptions import Failure, _identity
        if scope is None:
            # Empty setup needs no upstream identity read; every write still verifies owner.
            provider,_=self.app.credential.current_connection()
            with self.app.db() as c:
                exists=c.execute('SELECT 1 FROM ava_billing_cards WHERE provider=? LIMIT 1',(provider,)).fetchone()
                if exists is None:
                    exists=c.execute('SELECT 1 FROM ava_billing_invoices WHERE provider=? AND direct=1 LIMIT 1',(provider,)).fetchone()
            if exists is None:
                return {'card':None,'holder':None,'requests':[]}
            try:
                provider,owner,direct=self.identity(scope)
            except Failure:
                return None
        else:
            # The manager portal already authenticated the same scoped key.
            provider,owner,direct=scope.provider,scope.admin_id,False
        with self.app.db() as c:
            card=c.execute('SELECT secret FROM ava_billing_cards WHERE provider=? AND owner=?',(provider,owner)).fetchone()
            rows=c.execute(f"""SELECT i.id,i.days,i.gb,i.total,i.charge,i.reason,i.image IS NOT NULL AS receipt,
                    r.status,s.user_id,s.username,s.created_at
                FROM ava_billing_invoices i JOIN ava_renewals r ON r.id=i.renewal
                    JOIN ava_subscriptions s ON s.id=i.sub_id
                WHERE i.provider=? AND i.owner=? AND i.direct=? AND r.status IN {VISIBLE}
                ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'review' THEN 1 ELSE 2 END,i.seq DESC LIMIT 30""",
                (provider,owner,direct)).fetchall()
        current=set()
        if rows:
            ids=sorted({r['user_id'] for r in rows})
            query=urlencode({'ids':ids,'admin_ids':owner,'limit':len(ids)},doseq=True)
            _,batch=self.app._api('/api/users?'+query,provider=provider,connection=scope.connection if scope else None)
            if not isinstance(batch,dict) or not isinstance(batch.get('users'),list) or len(batch['users'])>len(ids):
                raise fail(502,'فهرست صاحبان درخواست در دسترس نیست.')
            current={_identity(u) for u in batch['users'] if self.app._owner(u,owner)}
        result=[]
        for r in rows:
            if (r['user_id'],r['username'],r['created_at']) not in current:
                continue
            result.append({'id':r['id'],'username':r['username'],'days':r['days'],'gb':r['gb'],
                           'total_toman':r['total'],'charge_toman':r['charge'],'status':r['status'],
                           'receipt':bool(r['receipt']),'rejection_reason':r['reason']})
        return {**self.unpack(card['secret'] if card else None),'requests':result}

    def manage(self, scope, actor, payload):
        provider,owner,direct=self.identity(scope)
        action=payload.get('action')
        if action=='billing_card' and set(payload)=={'action','card','holder'}:
            card,holder=payload['card'],payload['holder']
            if (not isinstance(card,str) or not re.fullmatch(r'[0-9]{16}',card) or card=='0'*16
                    or not isinstance(holder,str) or not 1<=len(holder.strip())<=120 or any(x not in '\u200c\u200d' and not x.isprintable() for x in holder)):
                raise fail(400,'شمارهٔ کارت ۱۶ رقمی و نام صاحب کارت را وارد کن.')
            secret=self.cipher(create=True).encrypt(json.dumps({'card':card,'holder':holder.strip()}).encode())
            with self.app.db() as c:
                c.execute("""INSERT INTO ava_billing_cards VALUES(?,?,?)
                    ON CONFLICT(provider,owner) DO UPDATE SET secret=excluded.secret""",(provider,owner,secret))
            return {'ok':True}
        keys={'action','id','reason'} if action=='billing_reject' else {'action','id'}
        if action not in ACTIONS or set(payload)!=keys:
            raise fail(400,'عملیات فاکتور نامعتبر است.')
        ident=self.identifier(payload)
        with self.app.db() as c:
            found=c.execute("""SELECT i.*,r.status,s.* FROM ava_billing_invoices i
                JOIN ava_renewals r ON r.id=i.renewal JOIN ava_subscriptions s ON s.id=i.sub_id
                WHERE i.id=? AND i.provider=? AND i.owner=? AND i.direct=?""",(ident,provider,owner,direct)).fetchone()
        if found is None:
            raise fail(404,'فاکتور پیدا نشد.')
        user=self.app._managed_user(found,scope) if scope else self.app._user(found)
        if not self.app._owner(user,owner):
            raise fail(404,'کاربر دیگر متعلق به این حساب نیست.')
        if action=='billing_receipt':
            if found['image'] is None:
                raise fail(404,'رسید در دسترس نیست.')
            return {'image':b64encode(self.cipher().decrypt(found['image'])).decode('ascii')}
        if action=='billing_reject':
            reason=payload['reason']
            if not isinstance(reason,str) or not 1<=len(reason.strip())<=500 or any(x not in '\n\u200c\u200d' and not x.isprintable() for x in reason):
                raise fail(400,'دلیل رد، بین ۱ تا ۵۰۰ نویسه، لازم است.')
            with self.app.approve_lock, self.app.db() as c:
                c.execute('BEGIN IMMEDIATE')
                if not c.execute("UPDATE ava_renewals SET status='rejected',manager=? WHERE id=? AND status='pending'",
                                 (actor,found['renewal'])).rowcount:
                    raise fail(409,'فاکتور دیگر در انتظار بررسی نیست.')
                c.execute('UPDATE ava_billing_invoices SET reason=? WHERE id=?',(reason.strip(),ident))
            return {'status':'rejected'}
        if found['status']=='approved':
            return {'status':'approved'}
        validated={key:found[key] for key in ('renewal','owner','total','charge','rate_gb','rate_day','days','gb')}
        return self.app.decide(found['renewal'],actor,found['days'],scope=scope,gb=found['gb'],direct=direct,
                               billing=validated)

    def cleanup(self):
        stamp=int(time.time())
        with self.app.db() as c:
            c.execute("""UPDATE ava_billing_invoices SET state='expired',card=NULL
                WHERE renewal IS NULL AND state='awaiting_receipt' AND expires<=?""",(stamp,))
            c.execute("""UPDATE ava_billing_invoices SET image=NULL WHERE image_at<=?
                AND renewal IN (SELECT id FROM ava_renewals WHERE status IN ('approved','rejected')) AND image IS NOT NULL""",
                (stamp-RETENTION,))
