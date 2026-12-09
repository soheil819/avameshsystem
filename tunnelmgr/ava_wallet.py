"""Transactional Toman balances for PasarGuard renewal managers."""
MAX_TOMAN = 10**12
GIB = 1024**3


class WalletError(ValueError):
    pass


def number(value, lower=0, upper=MAX_TOMAN):
    if type(value) is not int or not lower <= value <= upper:
        raise WalletError("Invalid amount")
    return value


def migrate(conn):
    statements = (
        """CREATE TABLE IF NOT EXISTS ava_wallet_rates(
          provider TEXT PRIMARY KEY, gb INTEGER NOT NULL, day INTEGER NOT NULL)""",
        """CREATE TABLE IF NOT EXISTS ava_wallet_admin_rates(
          provider TEXT NOT NULL, admin INTEGER NOT NULL, gb INTEGER NOT NULL, day INTEGER NOT NULL,
          PRIMARY KEY(provider,admin))""",
        """CREATE TABLE IF NOT EXISTS ava_wallet_admin_edits(
          provider TEXT NOT NULL, reference TEXT NOT NULL, admin INTEGER NOT NULL,
          operation TEXT NOT NULL, actor TEXT NOT NULL,
          created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY(provider,reference))""",
        """CREATE TABLE IF NOT EXISTS ava_wallet_sale_rates(
          provider TEXT NOT NULL, admin INTEGER NOT NULL,
          retail_gb INTEGER NOT NULL, retail_day INTEGER NOT NULL,
          reseller_gb INTEGER NOT NULL, reseller_day INTEGER NOT NULL,
          PRIMARY KEY(provider,admin))""",
        """CREATE TABLE IF NOT EXISTS ava_wallet_entries(
          id INTEGER PRIMARY KEY, provider TEXT NOT NULL, admin INTEGER NOT NULL,
          amount INTEGER NOT NULL, kind TEXT NOT NULL,
          reference TEXT NOT NULL, actor TEXT NOT NULL,
          created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(provider,admin,kind,reference))""",
        """CREATE INDEX IF NOT EXISTS ava_wallet_owner ON ava_wallet_entries(provider,admin,id DESC)""",
        """CREATE UNIQUE INDEX IF NOT EXISTS ava_wallet_credit_receipt ON ava_wallet_entries(provider,reference)
          WHERE kind='credit'""",
        """CREATE TABLE IF NOT EXISTS ava_wallet_holds(
          renewal INTEGER PRIMARY KEY, provider TEXT NOT NULL, admin INTEGER NOT NULL,
          charge INTEGER NOT NULL, days INTEGER NOT NULL, gb INTEGER NOT NULL,
          market TEXT NOT NULL, quote INTEGER,
          original TEXT NOT NULL, target TEXT NOT NULL,
          state TEXT NOT NULL CHECK(state IN ('held','captured','refunded')))""",
        """CREATE INDEX IF NOT EXISTS ava_wallet_holds_state ON ava_wallet_holds(provider,state,renewal)""",
    )
    for stmt in statements:
        conn.execute(stmt)


def balance(conn, provider, admin):
    return conn.execute(
        'SELECT COALESCE(SUM(amount),0) FROM ava_wallet_entries WHERE provider=? AND admin=?',
        (provider, admin)).fetchone()[0]


def rates(conn, provider):
    row=conn.execute('SELECT gb,day FROM ava_wallet_rates WHERE provider=?',(provider,)).fetchone()
    return dict(row) if row is not None else None


SALES=('retail_gb','retail_day')


def sales(conn, provider, admin):
    row=conn.execute('SELECT '+','.join(SALES)+' FROM ava_wallet_sale_rates WHERE provider=? AND admin=?',
                     (provider,admin)).fetchone()
    return dict(row) if row is not None else None


def admin_rates(conn,provider,admin):
    row=conn.execute('SELECT gb,day FROM ava_wallet_admin_rates WHERE provider=? AND admin=?',
                     (provider,admin)).fetchone()
    return dict(row) if row is not None else None


def pricing_enabled(conn,provider):
    return rates(conn,provider) is not None or conn.execute(
        'SELECT 1 FROM ava_wallet_admin_rates WHERE provider=? LIMIT 1',(provider,)).fetchone() is not None


def held_amount(conn,provider,admin):
    return conn.execute("""SELECT COALESCE(SUM(charge),0) FROM ava_wallet_holds
        WHERE provider=? AND admin=? AND state='held'""",(provider,admin)).fetchone()[0]+conn.execute(
        """SELECT COALESCE(SUM(amount),0) FROM ava_adjustments
             WHERE provider=? AND admin=? AND amount>0 AND state IN ('applying','review')""",
        (provider,admin)).fetchone()[0]


def pending_refunds(conn,provider,admin):
    return conn.execute("""SELECT COALESCE(SUM(-amount),0) FROM ava_adjustments
        WHERE provider=? AND admin=? AND amount<0 AND state IN ('applying','review')""",(provider,admin)).fetchone()[0]


def _admin_rate_pair(value):
    if value is None:
        return None
    if not isinstance(value,dict) or set(value)!={'gb','day'}:
        raise WalletError("Invalid amount")
    return {k:number(v) for k,v in value.items()}


def admin_config(conn,provider,admin,*,target,expected,custom,expected_custom,reference,actor):
    import json
    number(admin,1,2**53-1);number(target);number(expected)
    custom=_admin_rate_pair(custom)
    expected_custom=_admin_rate_pair(expected_custom)
    operation=json.dumps({'expected':expected,'target':target,'rates':custom,'previous_rates':expected_custom},
                         sort_keys=True,separators=(',',':'))
    prior=conn.execute('SELECT operation,admin FROM ava_wallet_admin_edits WHERE provider=? AND reference=?',
                       (provider,reference)).fetchone()
    if prior is not None:
        if prior['operation']!=operation or prior['admin']!=admin:
            raise WalletError("Wallet edit reference already used")
        return wallet_view(conn,provider,admin)
    if balance(conn,provider,admin)!=expected or admin_rates(conn,provider,admin)!=expected_custom:
        raise WalletError("Wallet configuration changed; refresh")
    number(target+held_amount(conn,provider,admin)+pending_refunds(conn,provider,admin))
    conn.execute("INSERT INTO ava_wallet_admin_edits(provider,reference,admin,operation,actor) VALUES(?,?,?,?,?)",
                 (provider,reference,admin,operation,actor))
    if target!=expected:
        entry(conn,provider,admin,target-expected,'adjustment',reference,actor)
    if custom is None:
        conn.execute('DELETE FROM ava_wallet_admin_rates WHERE provider=? AND admin=?',(provider,admin))
    else:
        conn.execute("""INSERT INTO ava_wallet_admin_rates VALUES(?,?,?,?) ON CONFLICT(provider,admin)
          DO UPDATE SET gb=excluded.gb,day=excluded.day""",(provider,admin,custom['gb'],custom['day']))
    return wallet_view(conn,provider,admin)


def wallet_view(conn,provider,admin):
    custom=admin_rates(conn,provider,admin)
    return {'balance':balance(conn,provider,admin),'held':held_amount(conn,provider,admin),
            'rates':custom if custom is not None else rates(conn,provider),'custom':custom}


def sale_prices(conn, provider, admin, gb, day):
    values=(number(gb),number(day))
    base=admin_rates(conn,provider,admin) or rates(conn,provider)
    if base is None:
        raise WalletError("Base rates not configured")
    if values[0]<base['gb'] or values[1]<base['day']:
        raise WalletError("Sale rate below purchase rate")
    return values


def pricing(conn, provider, admin, days, gb, market):
    number(days,0,366);number(gb,0,10000)
    if not days and not gb:
        raise WalletError("Choose days or data")
    if market!='retail':
        raise WalletError("Invalid sales category")
    base=admin_rates(conn,provider,admin) or rates(conn,provider)
    if base is None:
        raise WalletError("Base rates not configured")
    sale=sales(conn,provider,admin)
    charge=number(days*base['day']+gb*base['gb'])
    if sale and ((days and sale['retail_day']<base['day']) or (gb and sale['retail_gb']<base['gb'])):
        raise WalletError("Sale rate below purchase rate")
    quote=number(days*sale['retail_day']+gb*sale['retail_gb']) if sale else None
    return charge,quote


def entry(conn, provider, admin, amount, kind, reference, actor):
    conn.execute('INSERT INTO ava_wallet_entries(provider,admin,amount,kind,reference,actor) VALUES(?,?,?,?,?,?)',
                 (provider,admin,amount,kind,str(reference),actor))


def credit(conn, provider, admin, amount, reference, actor):
    number(amount,1)
    existing=conn.execute("SELECT amount,admin FROM ava_wallet_entries WHERE provider=? AND kind='credit' AND reference=?",
                          (provider,reference)).fetchone()
    if existing is not None:
        if existing[0]!=amount or existing[1]!=admin:
            raise WalletError("Credit reference already used")
        return balance(conn,provider,admin)
    number(balance(conn,provider,admin)+held_amount(conn,provider,admin)+pending_refunds(conn,provider,admin)+amount)
    entry(conn,provider,admin,amount,'credit',reference,actor)
    return balance(conn,provider,admin)


def reserve(conn, renewal, provider, admin, days, gb, market, original, target, actor, expected=None, *, frozen=None):
    charge,quote=pricing(conn,provider,admin,days,gb,market) if frozen is None else tuple(number(x) for x in frozen)
    if expected is not None and charge!=expected:
        raise WalletError("Base rate changed; request a fresh quote")
    if balance(conn,provider,admin)<charge:
        raise WalletError("Insufficient wallet balance")
    conn.execute('INSERT INTO ava_wallet_holds VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                 (renewal,provider,admin,charge,days,gb,market,quote,original,target,'held'))
    entry(conn,provider,admin,-charge,'reserve',renewal,actor)
    return charge,quote


def settle(conn, renewal, state, actor):
    assert state in ('captured','refunded')
    row=conn.execute('SELECT * FROM ava_wallet_holds WHERE renewal=? AND state=?',(renewal,'held')).fetchone()
    if not row:
        raise WalletError("Renewal has no open wallet hold")
    if state=='refunded':
        entry(conn,row['provider'],row['admin'],row['charge'],'refund',renewal,actor)
    conn.execute('UPDATE ava_wallet_holds SET state=? WHERE renewal=?',(state,renewal))


def summary(conn, provider, admin):
    rows=conn.execute("""SELECT amount,kind,reference,created FROM ava_wallet_entries
        WHERE provider=? AND admin=? ORDER BY id DESC LIMIT 20""",(provider,admin)).fetchall()
    value=wallet_view(conn,provider,admin)
    return {**value,'sale':sales(conn,provider,admin),'activity':[dict(row) for row in rows]}
