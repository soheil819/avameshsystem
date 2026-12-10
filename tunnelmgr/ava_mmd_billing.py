"""MMD checkout and management, isolated from the PasarGuard namespace."""
from base64 import b64encode
from datetime import datetime, timezone
from dataclasses import asdict
import hmac
import json
import re
import secrets
from threading import Lock
import time

from ava_billing import jpeg, RETENTION
from ava_mmd import MmdError
from ava_mmd_renewal_terms import RenewalTerms, MAX_TOMAN, terms, total_toman
from ava_service import CredentialStore

CUSTOMER='/api/v1/ava-service/mmd/customer'
ADMIN='/api/v1/settings/ava-service/mmd-billing'
EXPIRES=30*60
OPEN=('awaiting_receipt','pending','applying','review')
PAGE=20


def migrate(c):
    c.execute("""CREATE TABLE IF NOT EXISTS ava_mmd_billing_settings(
        scope TEXT NOT NULL, owner INTEGER NOT NULL, day INTEGER NOT NULL, gb INTEGER NOT NULL, card BLOB,
        PRIMARY KEY(scope,owner))""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_mmd_invoices(
        seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE,
        scope TEXT NOT NULL, local_id INTEGER NOT NULL, account_id INTEGER NOT NULL,
        source_hash TEXT NOT NULL, owner INTEGER NOT NULL, name TEXT NOT NULL, days INTEGER NOT NULL,
        gb INTEGER NOT NULL, total INTEGER NOT NULL, card BLOB, image BLOB, image_at INTEGER,
        status TEXT NOT NULL, expires INTEGER NOT NULL, created INTEGER NOT NULL,
        reason TEXT, review_reason TEXT, plan TEXT)""")
    c.execute("""CREATE UNIQUE INDEX IF NOT EXISTS ava_mmd_one_open ON ava_mmd_invoices(scope,local_id)
        WHERE status IN ('awaiting_receipt','pending','applying','review')""")
    c.execute("""CREATE INDEX IF NOT EXISTS ava_mmd_invoice_owner ON ava_mmd_invoices(scope,owner,seq DESC)""")


def stamp(value):
    return datetime.fromtimestamp(value,timezone.utc).isoformat()


class MmdBilling:
    def __init__(self,provider,path,*,clock=time.time,applier=None):
        self.provider=provider
        self.db=provider.db
        self.store=CredentialStore(path,'ava-mmd-billing-private')
        self.clock=clock
        self.approve_lock=Lock()
        self.applier=applier

    def cipher(self,create=False):
        try:
            self.store._directory(create=create)
            return self.store.wrapping_cipher(create=create)
        except Exception:
            raise MmdError(503,'ذخیرهٔ امن اطلاعات پرداخت در دسترس نیست.') from None

    def card(self,blob):
        if not blob:
            return dict(card=None,holder=None)
        try:
            return json.loads(self.cipher().decrypt(blob))
        except Exception:
            raise MmdError(503,'اطلاعات پرداخت در دسترس نیست.') from None

    @staticmethod
    def where(subject):
        return subject.panel_scope,subject.local_id,subject.upstream_account_id,subject.source_hash

    @staticmethod
    def same(row,subject):
        return (row['scope'],row['local_id'],row['account_id'],row['source_hash'],row['owner'])==(
            *MmdBilling.where(subject),subject.upstream_owner_id)

    def pricing(self,c,scope,owner):
        return c.execute('SELECT day,gb,card FROM ava_mmd_billing_settings WHERE scope=? AND owner=?',(scope,owner)).fetchone()

    @staticmethod
    def payable(rate):
        return bool(rate and (rate['card'] or (rate['day']==0 or rate['gb']==0)))

    def check_scope(self,scope):
        live=self.provider._config(required=False)
        if not live or live['scope']!=scope:
            raise MmdError(409,'اتصال MMD تغییر کرده است.')

    def latest(self,c,subject):
        return c.execute("""SELECT * FROM ava_mmd_invoices WHERE scope=? AND local_id=? AND account_id=?
            AND source_hash=? ORDER BY seq DESC LIMIT 1""",self.where(subject)).fetchone()

    def visible_status(self,row,subject):
        same=self.same(row,subject)
        state=row['status']
        if state=='awaiting_receipt' and (not same or row['expires']<=self.clock()):
            return 'expired'
        if state in ('pending','applying','review') and not same:
            return 'review'
        return state

    def view(self,row,subject):
        if row is None:return None
        state=self.visible_status(row,subject)
        meta=self.card(row['card'] if state=='awaiting_receipt' and self.same(row,subject) else None)
        reason=('مالک سرویس تغییر کرده؛ برای بررسی پرداخت با پشتیبانی تماس بگیر.'
                if state=='review' and not self.same(row,subject) else row['review_reason'])
        return dict(id=row['id'],days=row['days'],gb=row['gb'],total_toman=row['total'],**meta,
                    status=state,expires_at=stamp(row['expires']),rejection_reason=row['reason'],review_reason=reason)

    def status(self,token,before=None):
        info=self.provider.customer_status(token)
        try:
            subject=self.provider.billing_subject(token)
        except MmdError:
            if before is not None:raise
            return info
        if before is not None and (not re.fullmatch(r'[1-9][0-9]{0,18}',before) or int(before)>=2**63):
            raise MmdError(400,'صفحهٔ سوابق نامعتبر است.')
        with self.db() as c:
            c.execute('BEGIN')
            self.provider.check_billing_subject(c,subject)
            latest=self.latest(c,subject)
            rate=self.pricing(c,subject.panel_scope,subject.upstream_owner_id)
            if not self.payable(rate) and latest is None:
                return info
            rows=c.execute("""SELECT * FROM ava_mmd_invoices WHERE scope=? AND local_id=? AND account_id=? AND source_hash=?
                AND seq<? ORDER BY seq DESC LIMIT ?""",(*self.where(subject),int(before) if before else 2**63-1,PAGE+1)).fetchall()
        history=[dict(id=r['id'],status=self.visible_status(r,subject),created_at=stamp(r['created']),
                      days=r['days'],gb=r['gb'],total_toman=r['total'],rejection_reason=r['reason']) for r in rows[:PAGE]]
        invoice=self.view(latest,subject)
        info=self.provider.customer_metrics(subject.enabled,subject.used_bytes,subject.quota_bytes,subject.expiry_ms)
        return {**info,'username':subject.name,'renewal':invoice['status'] if invoice else None,
                'billing':{'invoice':invoice,'history':history,'next_before':str(rows[PAGE-1]['seq']) if len(rows)>PAGE else None}}

    @staticmethod
    def identifier(value):
        if not isinstance(value,str) or not re.fullmatch(r'[A-Za-z0-9_-]{32}',value):
            raise MmdError(400,'شناسهٔ فاکتور نامعتبر است.')
        return value

    def order(self,token,data):
        action=data.get('action')
        if action=='receipt' and set(data)=={'action','id','image'}:
            ident=self.identifier(data['id'])
        elif action=='invoice' and set(data)=={'action','days','gb'}:
            ident=None
        else:
            raise MmdError(400,'درخواست تمدید نامعتبر است.')
        subject=self.provider.billing_subject(token)
        now=int(self.clock())
        if ident is not None:
            image=jpeg(data['image'])
        else:
            expired=subject.expiry_ms is not None and 0<subject.expiry_ms<=now*1000
            depleted=(subject.quota_bytes and subject.used_bytes is not None
                      and subject.used_bytes>=subject.quota_bytes)
            if not (subject.enabled or expired or depleted) or not subject.enabled and subject.expiry_ms is not None and subject.expiry_ms<0:
                raise MmdError(409,'حساب غیرفعال است؛ برای تمدید با مسئول سرویس تماس بگیر.')
            plan=terms(data['days'],data['gb'],expiry_ms=subject.expiry_ms,quota_bytes=subject.quota_bytes,now_ms=now*1000)
        with self.provider.lock, self.db() as c:
            self.check_scope(subject.panel_scope)
            c.execute('BEGIN IMMEDIATE')
            self.provider.check_billing_subject(c,subject)
            current=self.latest(c,subject)
            if ident is not None:
                if current is None or current['id']!=ident or not self.same(current,subject):
                    raise MmdError(404,'فاکتور پیدا نشد.')
                if current['image'] is not None:
                    if not hmac.compare_digest(self.cipher().decrypt(current['image']),image):
                        raise MmdError(409,'این فاکتور قبلاً رسید دارد.')
                    return {'invoice':self.view(current,subject)}
                if self.visible_status(current,subject)!='awaiting_receipt':
                    raise MmdError(409,'این فاکتور دیگر رسید نمی‌پذیرد.')
                c.execute("""UPDATE ava_mmd_invoices SET image=?,image_at=?,card=NULL,status='pending'
                    WHERE id=?""",(self.cipher().encrypt(image),now,ident))
            else:
                if current and current['status'] in OPEN:
                    if self.visible_status(current,subject)=='expired':
                        c.execute("""UPDATE ava_mmd_invoices SET status='expired',card=NULL WHERE id=?""",(current['id'],))
                    elif not self.same(current,subject) or (current['days'],current['gb'])!=(plan.days,plan.gb):
                        raise MmdError(409,'برای این حساب یک درخواست باز وجود دارد.')
                    else:
                        return {'invoice':self.view(current,subject)}
                c.execute("""UPDATE ava_mmd_invoices SET status='expired',card=NULL
                    WHERE scope=? AND local_id=? AND status='awaiting_receipt'
                    AND (source_hash!=? OR owner!=? OR expires<=?)""",
                    (subject.panel_scope,subject.local_id,subject.source_hash,subject.upstream_owner_id,now))
                if c.execute("""SELECT 1 FROM ava_mmd_invoices WHERE scope=? AND local_id=?
                    AND status IN ('awaiting_receipt','pending','applying','review')""",
                    (subject.panel_scope,subject.local_id)).fetchone():
                    raise MmdError(409,'برای این حساب یک درخواست باز وجود دارد.')
                rate=self.pricing(c,subject.panel_scope,subject.upstream_owner_id)
                if rate is None:
                    raise MmdError(409,'تعرفهٔ تمدید برای این سرویس هنوز ثبت نشده.')
                total=total_toman(plan,day_price=rate['day'],gb_price=rate['gb'])
                if total and not rate['card']:
                    raise MmdError(409,'مسئول سرویس هنوز شمارهٔ کارت پرداخت ثبت نکرده.')
                c.execute("""INSERT INTO ava_mmd_invoices(id,scope,local_id,account_id,source_hash,owner,name,
                    days,gb,total,card,status,expires,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (secrets.token_urlsafe(24),*self.where(subject),subject.upstream_owner_id,subject.name,
                    plan.days,plan.gb,total,rate['card'] if total else None,
                    'awaiting_receipt' if total else 'pending',now+EXPIRES,now))
            return {'invoice':self.view(self.latest(c,subject),subject)}

    def panel(self,person):
        with self.provider.lock:
            cfg=self.provider._config()
        if person is not None and person.panel!=(cfg['scope'],cfg['admin_origin'],cfg['admin_path']):
            raise MmdError(401,'اتصال MMD تغییر کرده؛ دوباره وارد شو.')
        return cfg,person.owner_id if person else 0

    def portal(self,person):
        cfg,owner=self.panel(person)
        with self.db() as c:
            rate=self.pricing(c,cfg['scope'],owner)
            rows=c.execute("""SELECT id,name,days,gb,total,status,image IS NOT NULL AS receipt,reason,review_reason,plan
                FROM ava_mmd_invoices WHERE scope=? AND owner=? AND status IN
                ('pending','applying','review','approved','rejected')
                ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'review' THEN 1 ELSE 2 END,seq DESC LIMIT 30""",
                (cfg['scope'],owner)).fetchall()
        return {**self.card(rate['card'] if rate else None),'day':rate['day'] if rate else None,
                'gb':rate['gb'] if rate else None,
                'requests':[dict(id=r['id'],username=r['name'],days=r['days'],gb=r['gb'],total_toman=r['total'],
                    status=r['status'],receipt=bool(r['receipt']),rejection_reason=r['reason'],review_reason=r['review_reason'],
                    manual_plan=self.manual_plan(r))
                    for r in rows]}

    @staticmethod
    def manual_plan(row):
        if row['status'] not in ('review','applying') or not row['plan']:
            return None
        plan=RenewalTerms(**json.loads(row['plan']))
        return dict(expiry_after_ms=plan.expiry_after_ms,quota_after_bytes=plan.quota_after_bytes)

    def settings(self,cfg,owner,data):
        card,holder=data['card'],data['holder']
        if not isinstance(card,str) or not isinstance(holder,str):
            raise MmdError(400,'شمارهٔ کارت و نام صاحب کارت معتبر نیست.')
        holder=holder.strip()
        if card or holder:
            if (not re.fullmatch(r'[0-9]{16}',card) or card=='0'*16 or not 1<=len(holder)<=120
                    or any(not x.isprintable() and x not in '\u200c\u200d' for x in holder)):
                raise MmdError(400,'شمارهٔ کارت ۱۶ رقمی و نام صاحب کارت را وارد کن.')
        for key in ('day','gb'):
            if type(data[key]) is not int or not 0<=data[key]<=MAX_TOMAN:
                raise MmdError(400,'تعرفهٔ تمدید باید عدد صحیح صفر یا بیشتر باشد.')
        card_blob=self.cipher(create=True).encrypt(json.dumps(dict(card=card,holder=holder)).encode()) if card else None
        with self.provider.lock, self.db() as c:
            self.check_scope(cfg['scope'])
            c.execute("""INSERT INTO ava_mmd_billing_settings VALUES(?,?,?,?,?)
                ON CONFLICT(scope,owner) DO UPDATE SET day=excluded.day,gb=excluded.gb,card=excluded.card""",
                (cfg['scope'],owner,data['day'],data['gb'],card_blob))
        return {'ok':True}

    def manage(self,person,data):
        cfg,owner=self.panel(person)
        action=data.get('action')
        if action=='settings' and set(data)=={'action','card','holder','day','gb'}:
            return self.settings(cfg,owner,data)
        if action not in ('receipt','approve','reject','confirm_manual') or set(data)!=({'action','id','reason'} if action=='reject' else {'action','id'}):
            raise MmdError(400,'عملیات نامعتبر است.')
        ident=self.identifier(data['id'])
        with self.approve_lock:
            with self.db() as c:
                found=c.execute('SELECT * FROM ava_mmd_invoices WHERE scope=? AND owner=? AND id=?',
                                (cfg['scope'],owner,ident)).fetchone()
            if found is None:
                raise MmdError(404,'فاکتور پیدا نشد.')
            subject=self.provider.billing_subject_by_id(found['scope'],found['local_id'])
            if not self.same(found,subject):
                raise MmdError(404,'این فاکتور دیگر متعلق به این حساب نیست.')
            if action=='receipt':
                if found['image'] is None:
                    raise MmdError(404,'رسید در دسترس نیست.')
                return {'image':b64encode(self.cipher().decrypt(found['image'])).decode('ascii')}
            if action=='reject':
                reason=data['reason']
                if (not isinstance(reason,str) or not 1<=len(reason.strip())<=500
                        or any(not x.isprintable() and x not in '\n\u200c\u200d' for x in reason)):
                    raise MmdError(400,'دلیل رد معتبر لازم است.')
                with self.provider.lock, self.db() as c:
                    self.check_scope(subject.panel_scope)
                    c.execute('BEGIN IMMEDIATE')
                    self.provider.check_billing_subject(c,subject)
                    if not c.execute("""UPDATE ava_mmd_invoices SET status='rejected',reason=?
                        WHERE id=? AND status='pending'""",(reason.strip(),ident)).rowcount:
                        raise MmdError(409,'فاکتور در انتظار بررسی نیست.')
                return {'status':'rejected'}
            if action=='confirm_manual':
                if found['status']=='approved':
                    return {'status':'approved'}
                if found['status'] not in ('review','applying') or not found['plan']:
                    raise MmdError(409,'این فاکتور آمادهٔ تأیید دستی نیست.')
                plan=RenewalTerms(**json.loads(found['plan']))
                if not self.matches(subject,plan):
                    raise MmdError(409,'مقادیر و وضعیت فعال حساب هنوز در MMD تأیید نشده.')
                return self.finish(ident,'approved',subject)
            return self.approve(cfg,person,found,subject)

    def approve(self,cfg,person,found,subject):
        ident=found['id']
        status=found['status']
        if status=='approved':return {'status':'approved'}
        if status in ('applying','review'):
            return {'status':'review'}
        if status!='pending':
            raise MmdError(409,'فاکتور در انتظار بررسی نیست.')
        plan=terms(found['days'],found['gb'],expiry_ms=subject.expiry_ms,quota_bytes=subject.quota_bytes,
                   now_ms=int(self.clock()*1000))
        with self.provider.lock, self.db() as c:
            self.check_scope(subject.panel_scope)
            c.execute('BEGIN IMMEDIATE')
            self.provider.check_billing_subject(c,subject)
            if not c.execute("""UPDATE ava_mmd_invoices SET status='applying',plan=?
                WHERE id=? AND status='pending'""",(json.dumps(asdict(plan)),ident)).rowcount:
                raise MmdError(409,'فاکتور در انتظار بررسی نیست.')
        # No upstream mutation. An operator applies the values and explicitly
        # confirms them; matching numbers alone do not prove fulfillment.
        try:
            result=self.apply(cfg,person,subject,plan)
            note=result.reason if result is not None else None
        except MmdError:
            note=None
        return self.finish(ident,'review',subject,note=note)

    def apply(self,cfg,person,subject,plan):
        if self.applier is None:
            return None
        cookie=person.upstream_session if person is not None else cfg['session']
        data=dict(account_id=subject.upstream_account_id,owner_id=subject.upstream_owner_id,
                  name=subject.name,source=subject.source,traffic_id=subject.traffic_id)
        return self.applier(cfg,cookie,data,plan)

    @staticmethod
    def matches(subject,plan):
        expected=plan.expiry_after_ms
        observed=subject.expiry_ms
        # A browser date picker may round an absolute date up to the next minute.
        expiry_ok=(expected is None or observed==expected or (expected>0 and observed is not None
                   and expected<observed<=expected+59_999))
        return (subject.enabled and expiry_ok
                and (plan.quota_after_bytes is None or subject.quota_bytes==plan.quota_after_bytes))

    def finish(self,ident,state,subject,note=None):
        if state=='review' and not note:
            note='مقادیر را در MMD دستی اعمال کن، بعد تأیید بزن.'
        with self.provider.lock, self.db() as c:
            self.check_scope(subject.panel_scope)
            c.execute('BEGIN IMMEDIATE')
            self.provider.check_billing_subject(c,subject)
            if not c.execute("""UPDATE ava_mmd_invoices SET status=?,review_reason=? WHERE id=?
                AND status IN ('applying','review')""",(state,note,ident)).rowcount:
                raise MmdError(409,'فاکتور تغییر کرده است.')
        return {'status':state}

    def cleanup(self):
        now=int(self.clock())
        with self.db() as c:
            c.execute("""UPDATE ava_mmd_invoices SET card=NULL,status='expired'
                WHERE status='awaiting_receipt' AND expires<=?""",(now,))
            c.execute("""UPDATE ava_mmd_invoices SET image=NULL WHERE image_at<=?
                AND status IN ('approved','rejected') AND image IS NOT NULL""",(now-RETENTION,))
