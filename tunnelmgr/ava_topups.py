"""Private evidence queue for manually crediting PasarGuard representative wallets."""
from base64 import b64encode
from datetime import datetime, timezone
from hashlib import sha256
import secrets
import time
from urllib.parse import urlencode

from ava_billing import Billing, RETENTION, fail, jpeg
import ava_wallet as wallet

ADMIN_ACTIONS = {'topup_receipt', 'topup_approve', 'topup_reject'}
SUBMIT = 'topup_submit'


def migrate(c):
    c.execute("""CREATE TABLE IF NOT EXISTS ava_wallet_topups(
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, owner INTEGER NOT NULL,
        admin INTEGER NOT NULL, username TEXT NOT NULL, amount INTEGER NOT NULL,
        fingerprint TEXT NOT NULL UNIQUE, image BLOB,
        status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
        reason TEXT, created INTEGER NOT NULL, decided INTEGER, actor TEXT
    )""")
    c.execute("""CREATE INDEX IF NOT EXISTS ava_wallet_topups_admin
        ON ava_wallet_topups(provider,admin,created DESC,id DESC)""")
    c.execute("""CREATE INDEX IF NOT EXISTS ava_wallet_topups_owner
        ON ava_wallet_topups(provider,owner,status,created DESC,id DESC)""")


class Topups:
    def __init__(self, app):
        self.app = app

    @staticmethod
    def _view(row, *, admin):
        return {'id':row['id'], 'amount':row['amount'], 'status':row['status'],
                'created_at':datetime.fromtimestamp(row['created'],timezone.utc).isoformat(),
                'reason':row['reason'], 'has_receipt':bool(row['has_receipt']),
                **({'username':row['username']} if admin else {})}

    def portal(self, scope=None):
        if scope is not None:
            self.app.verify_manager(scope)
        connection=self.app.credential.sync_connection()
        provider,owner=self.app._direct_admin(connection)
        if scope is not None and scope.provider!=provider:
            raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
        with self.app.db() as c:
            if scope is not None:
                from ava_external import require_wallet
                require_wallet(c,provider,scope.admin_id)
                card=c.execute('SELECT secret FROM ava_billing_cards WHERE provider=? AND owner=?',
                               (provider,owner['id'])).fetchone()
                rows=c.execute("""SELECT id,amount,status,reason,created,image IS NOT NULL has_receipt
                    FROM ava_wallet_topups WHERE provider=? AND admin=? AND username=?
                    ORDER BY created DESC,id DESC LIMIT 50""",(provider,scope.admin_id,scope.username)).fetchall()
            else:
                card=None
                rows=c.execute("""SELECT id,amount,status,reason,created,image IS NOT NULL has_receipt,username
                    FROM ava_wallet_topups WHERE provider=? AND owner=?
                    ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END,created DESC,id DESC LIMIT 50""",
                    (provider,owner['id'])).fetchall()
        if self.app.credential.sync_connection()!=connection:
            raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
        payment=self.app.billing.unpack(card['secret'] if card else None)
        return {'topups':{**payment,'requests':[self._view(r,admin=scope is None) for r in rows]}}

    def submit(self, scope, payload, *, verified=False):
        if set(payload)!={'action','amount','image'}:
            raise fail(400,'درخواست شارژ نامعتبر است.')
        # The upload route verifies live access before reading a large body.
        if not verified:
            self.app.verify_manager(scope)
        self.app.require_manager_wallet(scope)
        connection=self.app.credential.sync_connection()
        provider,owner=self.app._direct_admin(connection)
        if provider!=scope.provider:
            raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
        try:
            amount=wallet.number(payload['amount'],1)
        except wallet.WalletError:
            raise fail(400,'مبلغ شارژ باید عدد صحیح مثبت به تومان باشد.') from None
        image=jpeg(payload['image'])
        fingerprint=sha256(image).hexdigest()
        proof=self.app.billing.cipher(create=True).encrypt(image)
        with self.app.db() as c:
            c.execute('BEGIN IMMEDIATE')
            with self.app.credential.guard_sync_connection(connection) as current:
                if not current:
                    raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
                from ava_external import require_wallet
                require_wallet(c,provider,scope.admin_id)
                previous=c.execute('SELECT * FROM ava_wallet_topups WHERE fingerprint=?',(fingerprint,)).fetchone()
                if previous is not None:
                    if ((previous['provider'],previous['admin'],previous['username'],previous['amount'])==
                            (provider,scope.admin_id,scope.username,amount)):
                        return {'id':previous['id'],'status':previous['status']}
                    raise fail(409,'این تصویر رسید قابل ثبت نیست. رسید مستقل همین پرداخت را بارگذاری کن.')
                if c.execute("""SELECT COUNT(*) FROM ava_wallet_topups
                    WHERE provider=? AND admin=? AND status='pending'""",(provider,scope.admin_id)).fetchone()[0]>=8:
                    raise fail(409,'ابتدا منتظر بررسی درخواست‌های شارژ قبلی بمان.')
                ident=secrets.token_urlsafe(24)
                c.execute("""INSERT INTO ava_wallet_topups
                    (id,provider,owner,admin,username,amount,fingerprint,image,status,created)
                    VALUES(?,?,?,?,?,?,?,?,'pending',?)""",
                    (ident,provider,owner['id'],scope.admin_id,scope.username,amount,fingerprint,proof,int(time.time())))
                c.commit()
                return {'id':ident,'status':'pending'}

    def manage(self, actor, payload):
        action=payload.get('action')
        keys={'action','id','reason'} if action=='topup_reject' else {'action','id'}
        if action not in ADMIN_ACTIONS or set(payload)!=keys:
            raise fail(400,'عملیات شارژ نامعتبر است.')
        ident=Billing.identifier(payload)
        connection=self.app.credential.sync_connection()
        provider,owner=self.app._direct_admin(connection)
        with self.app.db() as c:
            found=c.execute('SELECT * FROM ava_wallet_topups WHERE id=? AND provider=? AND owner=?',
                            (ident,provider,owner['id'])).fetchone()
        if found is None:
            raise fail(404,'درخواست شارژ پیدا نشد.')
        if action=='topup_receipt':
            if found['image'] is None:
                raise fail(404,'رسید در دسترس نیست.')
            with self.app.credential.guard_sync_connection(connection) as current:
                if not current:
                    raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
                try:
                    image=self.app.billing.cipher().decrypt(found['image'])
                except Exception:
                    raise fail(503,'دریافت امن تصویر ممکن نشد.') from None
                return {'image':b64encode(image).decode('ascii')}
        reason=None
        if action=='topup_reject':
            reason=payload['reason']
            if (not isinstance(reason,str) or not 1<=len(reason.strip())<=500
                    or any(x not in '\n\u200c\u200d' and not x.isprintable() for x in reason)):
                raise fail(400,'دلیل رد، بین ۱ تا ۵۰۰ نویسه، لازم است.')
            reason=reason.strip()
        else:
            if found['status']=='approved':
                return {'id':ident,'status':'approved'}
            # Never grant credit to a stale or recycled upstream admin identity.
            query=urlencode({'ids':found['admin'],'limit':2})
            _,batch=self.app._api('/api/admins?'+query,provider=provider,connection=connection)
            if not isinstance(batch,dict) or not isinstance(batch.get('admins'),list):
                raise fail(502,'اطلاعات نماینده در پاسارگارد در دسترس نیست.')
            matching=[a for a in batch['admins'] if isinstance(a,dict) and type(a.get('id')) is int
                      and a['id']==found['admin'] and a.get('username')==found['username']
                      and a.get('status') in ('active','limited') and a.get('is_disabled') is not True]
            if len(matching)!=1:
                raise fail(409,'هویت فعال نماینده تأیید نشد؛ برای بررسی پرداخت اقدام کن.')
        desired='rejected' if reason is not None else 'approved'
        with self.app.db() as c:
            c.execute('BEGIN IMMEDIATE')
            with self.app.credential.guard_sync_connection(connection) as current:
                if not current:
                    raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
                if not c.execute("""UPDATE ava_wallet_topups SET status=?,reason=?,decided=?,actor=?
                    WHERE id=? AND provider=? AND owner=? AND status='pending'""",
                    (desired,reason,int(time.time()),actor,ident,provider,owner['id'])).rowcount:
                    state=c.execute('SELECT status,reason FROM ava_wallet_topups WHERE id=?',(ident,)).fetchone()
                    if state is not None and state['status']==desired and state['reason']==reason:
                        return {'id':ident,'status':desired}
                    raise fail(409,'این درخواست شارژ قبلاً تعیین تکلیف شده است.')
                if desired=='approved':
                    # ':' is not accepted by the existing manually supplied ledger reference UI/API.
                    # This dedicated namespace and the transaction prevent double credit under retries.
                    amount=wallet.credit(c,provider,found['admin'],found['amount'],'ava-topup:'+ident,actor)
                    c.commit()
                    return {'id':ident,'status':desired,'balance':amount}
                c.commit()
        return {'id':ident,'status':desired}

    def cleanup(self):
        with self.app.db() as c:
            c.execute("""UPDATE ava_wallet_topups SET image=NULL
                WHERE status IN ('approved','rejected') AND decided<=? AND image IS NOT NULL""",
                (int(time.time())-RETENTION,))
