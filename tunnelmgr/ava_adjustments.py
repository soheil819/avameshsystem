"""Wallet-backed changes to the quota/expiry of an owned PasarGuard user."""
from datetime import datetime, timezone
import hashlib
import hmac
import json
import re
import secrets
import time

import ava_wallet as wallet

DAY=86400
UNITS={"expire":DAY,"data_limit":wallet.GIB}
# Older or external grants do not have a verified purchase price and cannot mint credit.
ACCOUNT_STATUSES=("active","expired","limited")


def migrate(c):
    c.execute("""CREATE TABLE IF NOT EXISTS ava_adjustments(
        id INTEGER PRIMARY KEY, provider TEXT NOT NULL, admin INTEGER NOT NULL,
        user_id INTEGER NOT NULL, user_created TEXT NOT NULL, username TEXT NOT NULL,
        nonce TEXT NOT NULL, request TEXT NOT NULL, state TEXT NOT NULL,
        amount INTEGER NOT NULL, plan TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(provider,admin,nonce))""")
    c.execute("""CREATE UNIQUE INDEX IF NOT EXISTS ava_adjustments_pending ON ava_adjustments(provider,user_id)
        WHERE state IN ('applying','review')""")
    c.execute("""CREATE TABLE IF NOT EXISTS ava_entitlement_purchases(
        id INTEGER PRIMARY KEY, provider TEXT NOT NULL, admin INTEGER NOT NULL,
        user_id INTEGER NOT NULL, user_created TEXT NOT NULL, unit TEXT NOT NULL,
        floor INTEGER NOT NULL, ceiling INTEGER NOT NULL, rate INTEGER NOT NULL,
        used_at_purchase INTEGER, lifetime_at_purchase INTEGER)""")
    c.execute("""CREATE INDEX IF NOT EXISTS ava_entitlement_user
        ON ava_entitlement_purchases(provider,admin,user_id,user_created,unit,ceiling)""")

    c.execute("""CREATE TABLE IF NOT EXISTS ava_renewal_purchase_plans(
        renewal INTEGER PRIMARY KEY, provider TEXT NOT NULL, admin INTEGER NOT NULL,
        user_id INTEGER NOT NULL, user_created TEXT NOT NULL, grants TEXT NOT NULL)""")


def validate_request(data):
    ident=wallet.number(data.get("id"),1,2**53-1)
    days=wallet.number(data.get("days"),0,366)
    gb=wallet.number(data.get("gb"),0,10000)
    direction=data.get("direction")
    if direction not in ("add","remove") or not (days or gb):
        raise wallet.WalletError("Choose direction and days or data")
    return ident,days,gb,direction


def epoch(value):
    if not isinstance(value,str):
        return None
    try:
        dt=datetime.fromisoformat(value.replace("Z","+00:00"))
        if dt.tzinfo is not None:
            return int(dt.timestamp())
    except (ValueError,OverflowError,OSError):
        pass
    return None


def stamp(value):
    return datetime.fromtimestamp(value,timezone.utc).isoformat()


def amount_valid(value):
    return type(value) is int and 0<=value<2**53


def usage(user):
    used=user.get("used_traffic")
    life=user.get("lifetime_used_traffic")
    return [used if amount_valid(used) else None,life if amount_valid(life) else None]


def expired(user, now):
    expiration=epoch(user.get("expire"))
    limit=user.get("data_limit")
    used,_=usage(user)
    return (user.get("status") in ("limited","expired")
        or user.get("expire") is not None and (expiration is None or expiration<=now)
        or type(limit) is int and limit>0 and (used is None or used>=limit))


def purchases_for(c,scope,identity,unit,maximum,minimum,user):
    rows=c.execute("""SELECT * FROM ava_entitlement_purchases
      WHERE provider=? AND admin=? AND user_id=? AND user_created=? AND unit=?
        AND ceiling<=? AND ceiling>? AND floor<ceiling
      ORDER BY ceiling DESC,id DESC""",(scope.provider,scope.admin_id,identity[0],identity[2],unit,maximum,minimum)).fetchall()
    cursor=maximum
    payouts=[]
    for row in rows:
        if row["ceiling"]!=cursor:
            continue
        low=max(row["floor"],minimum)
        diff=cursor-low
        if unit=="data_limit":
            used,life=usage(user)
            initial_used,initial_life=row["used_at_purchase"],row["lifetime_at_purchase"]
            if (None in (used,life,initial_used,initial_life) or life<initial_life
                    or low<max(used,initial_used+life-initial_life)):
                raise wallet.WalletError("Used data cannot be refunded")
        if diff<=0 or diff%UNITS[unit]:
            raise wallet.WalletError("No matching refundable purchase")
        payouts.append([row["id"],cursor,low,diff//UNITS[unit]*row["rate"],unit,row["used_at_purchase"],row["lifetime_at_purchase"]])
        cursor=low
        if cursor==minimum:
            return payouts
    raise wallet.WalletError("No matching refundable purchase")


def plan(c,scope,identity,user,days,gb,direction,anchor):
    now=int(time.time())
    status=user.get("status")
    if status not in ACCOUNT_STATUSES:
        raise wallet.WalletError("User cannot be changed")
    if direction=="remove" and expired(user,now):
        raise wallet.WalletError("Exhausted quota or time cannot be reduced")
    orig,target,grants,payouts={}, {}, [], []
    actual_rates=wallet.admin_rates(c,scope.provider,scope.admin_id) or wallet.rates(c,scope.provider)
    if direction=="add" and actual_rates is None:
        raise wallet.WalletError("Base rates not configured")
    if direction=="add":
        charge,_=wallet.pricing(c,scope.provider,scope.admin_id,days,gb,"retail")
    else:
        charge=0
    for unit,quantity,key in (("expire",days,"day"),("data_limit",gb,"gb")):
        if not quantity:
            continue
        used,life=usage(user)
        is_time=unit=="expire"
        val=user.get(unit)
        d=epoch(val) if is_time else val
        if type(d) is not int or not 0<d<2**53:
            raise wallet.WalletError("Unlimited or unknown unit cannot be changed")
        orig[unit]=stamp(d) if is_time else d
        delta=quantity*UNITS[unit]
        if direction=="add":
            floor=max(d,anchor) if is_time else d
            end=floor+delta
            if end>=(253402300800 if is_time else 2**53):
                raise wallet.WalletError("Invalid amount")
            grants.append([unit,floor,end,actual_rates[key],used,life])
        else:
            end=d-delta
            # A zero data_limit means unlimited on PasarGuard.
            if (is_time and end<now) or (not is_time and (end<=0 or used is None or end<used)):
                raise wallet.WalletError("Cannot reduce beyond the remaining amount")
            payouts.extend(purchases_for(c,scope,identity,unit,d,end,user))
        target[unit]=stamp(end) if is_time else end
    amount=charge if direction=="add" else -sum(p[3] for p in payouts)
    wallet.number(abs(amount))
    return {"original":orig,"target":target,"grants":grants,"payouts":payouts,"amount":amount}


def json_text(x):
    return json.dumps(x,sort_keys=True,separators=(",",":"))


def mac(secret,*args):
    return hmac.new(secret,json_text(args).encode(),hashlib.sha256).hexdigest()


def matches(user, fields):
    for k,v in fields.items():
        if k=="expire":
            if epoch(user.get(k))!=epoch(v):
                return False
        elif k=="data_limit" and (type(user.get(k)) is not int or user[k]!=v):
            return False
    return True


def after_reduction_ok(user, plan):
    if not plan["payouts"] or "data_limit" not in plan["target"]:
        return True
    used,life=usage(user)
    ceiling=plan["target"]["data_limit"]
    if used is None or life is None or used>ceiling:
        return False
    return all(unit!="data_limit" or (initial_used is not None and initial_life is not None
           and life>=initial_life and low>=max(used,initial_used+life-initial_life))
           for _,_,low,_,unit,initial_used,initial_life in plan["payouts"])


def pending(c,provider,user_id):
    return c.execute("""SELECT 1 FROM ava_adjustments WHERE provider=? AND user_id=?
        AND state IN ('applying','review') LIMIT 1""",(provider,user_id)).fetchone() is not None


def record_purchase(c,provider,admin,ident,created,grants):
    c.executemany("""INSERT INTO ava_entitlement_purchases(provider,admin,user_id,user_created,unit,floor,ceiling,rate,
        used_at_purchase,lifetime_at_purchase) VALUES(?,?,?,?,?,?,?,?,?,?)""",
        [(provider,admin,ident,created,*item) for item in grants])


def finish_renewal_purchase(c,renewal,success):
    row=c.execute("SELECT * FROM ava_renewal_purchase_plans WHERE renewal=?",(renewal,)).fetchone()
    if row:
        if success:
            record_purchase(c,row['provider'],row['admin'],row['user_id'],row['user_created'],json.loads(row['grants']))
        c.execute("DELETE FROM ava_renewal_purchase_plans WHERE renewal=?",(renewal,))


def finish(c,row,actor,success):
    change=json.loads(row["plan"])
    state="applied" if success else "reverted"
    if not c.execute("""UPDATE ava_adjustments SET state=? WHERE id=? AND state IN ('applying','review')""",
                     (state,row["id"])).rowcount:
        raise wallet.WalletError("Operation already finalized")
    if success:
        record_purchase(c,row["provider"],row["admin"],row["user_id"],row["user_created"],change["grants"])
        for ident,before,after,*_ in change["payouts"]:
            if not c.execute("UPDATE ava_entitlement_purchases SET ceiling=? WHERE id=? AND ceiling=?",
                             (after,ident,before)).rowcount:
                raise wallet.WalletError("Refund unavailable")
        if row["amount"]<0:
            wallet.entry(c,row["provider"],row["admin"],-row["amount"],"entitlement_refund",row["id"],actor)
    elif row["amount"]>0:
        wallet.entry(c,row["provider"],row["admin"],row["amount"],"entitlement_reversal",row["id"],actor)
    return {"status":state,"amount":row["amount"]}


def new_nonce(value):
    return isinstance(value,str) and re.fullmatch(r"[a-zA-Z0-9_-]{20,64}",value) is not None
