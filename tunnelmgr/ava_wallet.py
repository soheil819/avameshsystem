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


SALES=('retail_gb','retail_day','reseller_gb','reseller_day')


def sales(conn, provider, admin):
    row=conn.execute('SELECT '+','.join(SALES)+' FROM ava_wallet_sale_rates WHERE provider=? AND admin=?',
                     (provider,admin)).fetchone()
    return dict(row) if row is not None else None


def pricing(conn, provider, admin, days, gb, market):
    number(days,0,366);number(gb,0,10000)
    if not days and not gb:
        raise WalletError("Choose days or data")
    if market not in ('retail','reseller'):
        raise WalletError("Invalid sales category")
    base=rates(conn,provider)
    if base is None:
        raise WalletError("Base rates not configured")
    sale=sales(conn,provider,admin)
    charge=number(days*base['day']+gb*base['gb'])
    quote=number(days*sale[market+'_day']+gb*sale[market+'_gb']) if sale else None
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
    held=conn.execute("SELECT COALESCE(SUM(charge),0) FROM ava_wallet_holds WHERE provider=? AND admin=? AND state='held'",
                      (provider,admin)).fetchone()[0]
    number(balance(conn,provider,admin)+held+amount)
    entry(conn,provider,admin,amount,'credit',reference,actor)
    return balance(conn,provider,admin)


def reserve(conn, renewal, provider, admin, days, gb, market, original, target, actor, expected=None):
    charge,quote=pricing(conn,provider,admin,days,gb,market)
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
    held=conn.execute("""SELECT COALESCE(SUM(charge),0) FROM ava_wallet_holds
        WHERE provider=? AND admin=? AND state='held'""",(provider,admin)).fetchone()[0]
    return {'balance':balance(conn,provider,admin),'held':held,
            'rates':rates(conn,provider),'sale':sales(conn,provider,admin),
            'activity':[dict(row) for row in rows]}
