#!/usr/bin/env python3
"""Test deletion on a synthetic pre-upgrade database."""
from pathlib import Path
import runpy
import sqlite3
import tempfile

script = runpy.run_path(str(Path(__file__).with_name('purge-retired-service-finance.py')))
purge, financial = script['purge'], script['FINANCIAL_TABLES']
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / 'state.sqlite3'
    with sqlite3.connect(path) as db:
        for name in ('accounts', 'ava_subscriptions', 'ava_mmd_accounts', 'tunnels', 'mobile_admin_devices', *financial):
            db.execute(f'CREATE TABLE "{name}" (id INTEGER PRIMARY KEY, example BLOB)')
            db.execute(f'INSERT INTO "{name}" VALUES (1, ?)', (b'fixture',))
        db.execute("""CREATE TRIGGER unexpected AFTER DELETE ON ava_renewals
                      BEGIN DELETE FROM accounts; END""")
    assert purge(path) == {'applied': False, 'rows': dict.fromkeys(financial, 1)}
    try:
        purge(path, True)
    except ValueError:
        assert purge(path)['rows'] == dict.fromkeys(financial, 1)
    else:
        raise AssertionError('Deletion did not reject an unexpected trigger')
    with sqlite3.connect(path) as db:
        db.execute('DROP TRIGGER unexpected')
    assert purge(path, True)['rows'] == dict.fromkeys(financial, 1)
    assert purge(path, True)['rows'] == dict.fromkeys(financial, 0)
    with sqlite3.connect(path) as db:
        for name in ('accounts', 'ava_subscriptions', 'ava_mmd_accounts', 'tunnels', 'mobile_admin_devices'):
            assert db.execute(f'SELECT * FROM "{name}"').fetchall() == [(1, b'fixture')]
print('Dry-run and deletion verified; unrelated accounts, subscriptions and tunnels preserved.')
