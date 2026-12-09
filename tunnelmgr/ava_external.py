"""Approval queue for representatives whose finances are managed outside Ava."""
import json
import time
from urllib.parse import urlencode

from ava_billing import fail
import ava_adjustments as changes
import ava_wallet as wallet

WALLET = 'wallet'
EXTERNAL = 'external'
REVIEW_ACTIONS = {'external_approve', 'external_reject', 'external_verify', 'external_not_applied'}


def migrate(c):
    c.execute("""CREATE TABLE IF NOT EXISTS ava_representative_modes(
        provider TEXT NOT NULL, admin INTEGER NOT NULL,
        mode TEXT NOT NULL CHECK(mode IN ('wallet','external')),
        PRIMARY KEY(provider,admin))""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_external_requests(
        id INTEGER PRIMARY KEY, provider TEXT NOT NULL, owner INTEGER NOT NULL,
        admin INTEGER NOT NULL, representative TEXT NOT NULL, user_id INTEGER NOT NULL,
        username TEXT NOT NULL, user_created TEXT NOT NULL, nonce TEXT NOT NULL,
        days INTEGER NOT NULL, gb INTEGER NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('pending','applying','review','approved','rejected')),
        created INTEGER NOT NULL, decided INTEGER, actor TEXT, original TEXT, target TEXT,
        UNIQUE(provider,admin,nonce))""")
    c.execute("""CREATE UNIQUE INDEX IF NOT EXISTS ava_external_open
        ON ava_external_requests(provider,user_id) WHERE state IN ('pending','applying','review')""")
    c.execute("""CREATE INDEX IF NOT EXISTS ava_external_owner
        ON ava_external_requests(provider,owner,id DESC)""")
    c.execute("""CREATE INDEX IF NOT EXISTS ava_external_rep
        ON ava_external_requests(provider,admin,id DESC)""")


def mode(c, provider, admin):
    row=c.execute('SELECT mode FROM ava_representative_modes WHERE provider=? AND admin=?',
                  (provider,admin)).fetchone()
    return row['mode'] if row else WALLET


def require_wallet(c,provider,admin):
    if mode(c,provider,admin)!=WALLET:
        raise fail(403,'این نماینده فقط می‌تواند درخواست افزایش حجم یا زمان ثبت کند.')


def in_flight(c,provider,user_id):
    return c.execute("""SELECT 1 FROM ava_external_requests WHERE provider=? AND user_id=?
        AND state IN ('applying','review')""",(provider,user_id)).fetchone() is not None


class External:
    def __init__(self, app):
        self.app=app

    def connection(self):
        connection=self.app.credential.sync_connection()
        provider,owner=self.app._direct_admin(connection)
        return connection,provider,owner['id']

    def admin(self,connection,ident,username):
        _,batch=self.app._api('/api/admins?'+urlencode({'ids':ident,'limit':2}),connection=connection)
        if not isinstance(batch,dict) or not isinstance(batch.get('admins'),list):
            raise fail(502,'فهرست مدیران پاسارگارد در دسترس نیست.')
        matches=[a for a in batch['admins'] if isinstance(a,dict) and type(a.get('id')) is int
                 and a['id']==ident and a.get('username')==username
                 and a.get('status') in ('active','limited') and a.get('is_disabled') is not True
                 and not (isinstance(a.get('role'),dict) and a['role'].get('is_owner') is True)]
        if len(matches)!=1:
            raise fail(409,'هویت فعال نماینده در پاسارگارد تأیید نشد.')

    def configure(self,payload):
        if set(payload)!={'action','id','username','mode','expected_mode'}:
            raise fail(400,'تنظیمات نوع نماینده نامعتبر است.')
        ident=wallet.number(payload['id'],1,2**53-1)
        desired,expected=payload['mode'],payload['expected_mode']
        username=payload['username']
        if desired not in (WALLET,EXTERNAL) or expected not in (WALLET,EXTERNAL) or not isinstance(username,str) or not 1<=len(username)<=255:
            raise fail(400,'نوع یا نام نماینده نامعتبر است.')
        with self.app.approve_lock:
            connection,provider,owner=self.connection()
            if ident==owner:
                raise fail(400,'نوع حساب مدیر کل تغییر نمی‌کند.')
            self.admin(connection,ident,username)
            with self.app.db() as c:
                c.execute('BEGIN IMMEDIATE')
                with self.app.credential.guard_sync_connection(connection) as current:
                    if not current:
                        raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
                    before=mode(c,provider,ident)
                    if before==desired:
                        return {'mode':desired}
                    if before!=expected:
                        raise fail(409,'نوع نماینده تغییر کرده؛ فهرست را دوباره بخوان.')
                    if desired==EXTERNAL:
                        for sql,params in (
                            ("SELECT 1 FROM ava_wallet_topups WHERE provider=? AND admin=? AND status='pending'",(provider,ident)),
                            ("SELECT 1 FROM ava_wallet_holds WHERE provider=? AND admin=? AND state='held'",(provider,ident)),
                            ("SELECT 1 FROM ava_adjustments WHERE provider=? AND admin=? AND state IN ('applying','review')",(provider,ident)),
                            ("""SELECT 1 FROM ava_billing_invoices i LEFT JOIN ava_renewals r ON r.id=i.renewal
                                WHERE i.provider=? AND i.owner=? AND i.direct=0 AND
                                (r.status IN ('pending','applying','review') OR
                                 (i.renewal IS NULL AND i.state='awaiting_receipt' AND i.expires>?))""",(provider,ident,int(time.time()))),
                        ):
                            if c.execute(sql,params).fetchone():
                                raise fail(409,'اول فاکتور، شارژ یا تغییر مالی باز این نماینده را تعیین تکلیف کن.')
                    elif c.execute("""SELECT 1 FROM ava_external_requests WHERE provider=? AND admin=?
                        AND state IN ('pending','applying','review')""",(provider,ident)).fetchone():
                        raise fail(409,'اول درخواست‌های باز این نماینده را تعیین تکلیف کن.')
                    c.execute("""INSERT INTO ava_representative_modes VALUES(?,?,?)
                        ON CONFLICT(provider,admin) DO UPDATE SET mode=excluded.mode""",(provider,ident,desired))
                    c.commit()
            return {'mode':desired}

    @staticmethod
    def view(row, admin=False):
        result={k:row[k] for k in ('id','username','days','gb','created','state')}
        if admin:
            result['representative']=row['representative']
        return result

    def portal(self,scope=None):
        if scope is not None:
            self.app.verify_manager(scope)
            with self.app.db() as c:
                if mode(c,scope.provider,scope.admin_id)!=EXTERNAL:
                    raise fail(403,'این بخش مخصوص نماینده با کنترل مالی بیرونی است.')
                rows=c.execute("""SELECT * FROM ava_external_requests WHERE provider=? AND admin=? AND representative=?
                    ORDER BY CASE WHEN state IN ('pending','applying','review') THEN 0 ELSE 1 END,id DESC LIMIT 50""",
                    (scope.provider,scope.admin_id,scope.username)).fetchall()
            if rows:
                from ava_subscriptions import _identity
                ids=sorted({row['user_id'] for row in rows})
                query=urlencode({'ids':ids,'admin_ids':scope.admin_id,'limit':len(ids)},doseq=True)
                _,batch=self.app._api('/api/users?'+query,connection=scope.connection)
                if not isinstance(batch,dict) or not isinstance(batch.get('users'),list) or len(batch['users'])>len(ids):
                    raise fail(502,'فهرست پاسارگارد معتبر نیست.')
                current={_identity(user) for user in batch['users'] if self.app._owner(user,scope.admin_id)}
                rows=[row for row in rows if (row['user_id'],row['username'],row['user_created']) in current]
            if scope.provider!=self.app.credential.current_connection()[0] or self.app.manager_mode(scope)!=EXTERNAL:
                raise fail(409,'اتصال یا نوع نماینده تغییر کرده است.')
        else:
            connection,provider,owner=self.connection()
            with self.app.db() as c:
                rows=c.execute("""SELECT * FROM ava_external_requests WHERE provider=? AND owner=?
                    ORDER BY CASE WHEN state IN ('pending','applying','review') THEN 0 ELSE 1 END,id DESC LIMIT 100""",
                    (provider,owner)).fetchall()
            if connection!=self.app.credential.sync_connection():
                raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
        return {'requests':[self.view(row,scope is None) for row in rows]}

    def submit(self,scope,payload):
        from ava_subscriptions import _identity
        if set(payload)!={'action','id','days','gb','nonce'} or not changes.new_nonce(payload.get('nonce')):
            raise fail(400,'درخواست افزایش نامعتبر است.')
        try:
            ident=wallet.number(payload['id'],1,2**53-1)
            days=wallet.number(payload['days'],0,366)
            gb=wallet.number(payload['gb'],0,10000)
        except wallet.WalletError:
            raise fail(400,'حجم و زمان باید عدد صحیح صفر یا بیشتر باشند.') from None
        if not (days or gb):
            raise fail(400,'برای حجم یا زمان عددی بیشتر از صفر وارد کن.')
        nonce=payload['nonce']
        self.app.verify_manager(scope)
        with self.app.db() as c:
            if mode(c,scope.provider,scope.admin_id)!=EXTERNAL:
                raise fail(403,'این حساب نماینده با کنترل مالی بیرونی نیست.')
        connection,provider,owner=self.connection()
        if scope.provider!=provider:
            raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
        user=self.app._adjust_user(scope,ident)
        _,name,created=_identity(user)
        self.app.renewal_change(user,days,gb)
        with self.app.db() as c:
            c.execute('BEGIN IMMEDIATE')
            with self.app.credential.guard_sync_connection(connection) as current:
                if not current or mode(c,provider,scope.admin_id)!=EXTERNAL:
                    raise fail(409,'اتصال یا نوع نماینده تغییر کرده است.')
                previous=c.execute('SELECT * FROM ava_external_requests WHERE provider=? AND admin=? AND nonce=?',
                                   (provider,scope.admin_id,nonce)).fetchone()
                if previous:
                    if tuple(previous[k] for k in ('user_id','days','gb','username','user_created','representative'))!=(ident,days,gb,name,created,scope.username):
                        raise fail(409,'شناسه عملیات قبلاً استفاده شده است.')
                    return self.view(previous)
                if c.execute("""SELECT 1 FROM ava_external_requests WHERE provider=? AND user_id=?
                             AND state IN ('pending','applying','review')""",(provider,ident)).fetchone():
                    raise fail(409,'برای این کاربر یک درخواست باز وجود دارد.')
                if c.execute("""SELECT COUNT(*) FROM ava_external_requests WHERE provider=? AND admin=?
                             AND state IN ('pending','applying','review')""",(provider,scope.admin_id)).fetchone()[0]>=25:
                    raise fail(409,'ابتدا منتظر بررسی درخواست‌های قبلی بمان.')
                rowid=c.execute("""INSERT INTO ava_external_requests
                    (provider,owner,admin,representative,user_id,username,user_created,nonce,days,gb,state,created)
                    VALUES(?,?,?,?,?,?,?,?,?,?,'pending',?)""",
                    (provider,owner,scope.admin_id,scope.username,ident,name,created,nonce,days,gb,int(time.time()))).lastrowid
                c.commit()
                return {'id':rowid,'state':'pending'}

    def manage(self,payload,actor):
        from ava_subscriptions import _identity
        action=payload.get('action')
        if action not in REVIEW_ACTIONS or set(payload)!={'action','id'}:
            raise fail(400,'عملیات بررسی نامعتبر است.')
        ident=wallet.number(payload['id'],1,2**53-1)
        with self.app.approve_lock:
            connection,provider,owner=self.connection()
            with self.app.db() as c:
                row=c.execute('SELECT * FROM ava_external_requests WHERE id=? AND provider=? AND owner=?',
                              (ident,provider,owner)).fetchone()
            if not row:
                raise fail(404,'درخواست پیدا نشد.')
            desired='approved' if action in ('external_approve','external_verify') else 'rejected'
            if row['state']==desired:
                return {'id':ident,'state':desired}
            if row['state'] not in (('pending',) if action in ('external_approve','external_reject') else ('applying','review')):
                raise fail(409,'این عملیات برای وضعیت فعلی درخواست مجاز نیست.')
            if action=='external_reject':
                self.finish(row,actor,desired,connection)
                return {'id':ident,'state':desired}
            endpoint='/api/user/by-id/'+str(row['user_id'])
            _,user=self.app._api(endpoint,connection=connection)
            identity=(row['user_id'],row['username'],row['user_created'])
            if _identity(user)!=identity:
                raise fail(409,'هویت کاربر تغییر کرده؛ بررسی دستی لازم است.')
            if action in ('external_verify','external_not_applied'):
                if not changes.matches(user,json.loads(row['target' if desired=='approved' else 'original'])):
                    raise fail(409,'وضعیت فعلی پاسارگارد با نتیجه انتخاب‌شده مطابقت ندارد.')
                self.finish(row,actor,desired,connection)
                return {'id':ident,'state':desired}
            self.admin(connection,row['admin'],row['representative'])
            # Read the current user again just before the write; never target a reassigned user.
            _,user=self.app._api(endpoint,connection=connection)
            if _identity(user)!=identity or not self.app._owner(user,row['admin']):
                raise fail(409,'کاربر دیگر متعلق به این نماینده نیست.')
            target,original,_=self.app.renewal_change(user,row['days'],row['gb'])
            with self.app.db() as c:
                c.execute('BEGIN IMMEDIATE')
                with self.app.credential.guard_sync_connection(connection) as current:
                    if not current or mode(c,provider,row['admin'])!=EXTERNAL:
                        raise fail(409,'اتصال یا نوع نماینده تغییر کرده است.')
                    self.app._adjust_pending(c,provider,row['user_id'])
                    if not c.execute("""UPDATE ava_external_requests SET state='applying',actor=?,original=?,target=?
                        WHERE id=? AND state='pending'""",(actor,json.dumps(original),json.dumps(target),ident)).rowcount:
                        raise fail(409,'وضعیت درخواست تغییر کرده است.')
                    c.commit()
            try:
                if connection!=self.app.credential.sync_connection():
                    raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
                _,updated=self.app._api(endpoint,'PUT',target,connection=connection)
                if _identity(updated)!=identity or not self.app._owner(updated,row['admin']) or not changes.matches(updated,target):
                    raise fail(502,'پاسارگارد تغییر را تأیید نکرد.')
                self.finish({'id':ident,'state':'applying'},actor,'approved',connection)
            except Exception:
                with self.app.db() as c:
                    c.execute("UPDATE ava_external_requests SET state='review' WHERE id=? AND state='applying'",(ident,))
                raise fail(502,'نتیجه قطعی نیست؛ وضعیت پاسارگارد را تطبیق بده. دوباره اعمال نمی‌شود.') from None
            return {'id':ident,'state':'approved'}

    def finish(self,row,actor,state,connection):
        with self.app.db() as c:
            c.execute('BEGIN IMMEDIATE')
            with self.app.credential.guard_sync_connection(connection) as current:
                if not current:
                    raise fail(409,'اتصال پاسارگارد تغییر کرده است.')
                if not c.execute("""UPDATE ava_external_requests SET state=?,actor=?,decided=?
                    WHERE id=? AND state=?""",(state,actor,int(time.time()),row['id'],row['state'])).rowcount:
                    raise fail(409,'وضعیت درخواست تغییر کرده است.')
                c.commit()
