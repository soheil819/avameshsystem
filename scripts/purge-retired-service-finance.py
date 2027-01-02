#!/usr/bin/env python3
"""Preview or delete only legacy Ava payment and renewal records in a local Core DB."""
import argparse
import json
from pathlib import Path
import sqlite3

# The child invoice table must be removed before its referenced renewals.
FINANCIAL_TABLES = (
    'ava_billing_invoices', 'ava_billing_cards',
    'ava_mmd_invoices', 'ava_mmd_billing_settings',
    'ava_wallet_topups', 'ava_renewal_purchase_plans', 'ava_wallet_holds',
    'ava_entitlement_purchases', 'ava_adjustments', 'ava_external_requests',
    'ava_representative_modes', 'ava_renewals',
    'ava_wallet_entries', 'ava_wallet_admin_edits', 'ava_wallet_admin_rates',
    'ava_wallet_sale_rates', 'ava_wallet_rates', 'ava_direct_customer_rates',
)


def purge(database, apply=False):
    mode = 'rw' if apply else 'ro'
    path = Path(database).resolve(strict=True)
    db = sqlite3.connect(f'{path.as_uri()}?mode={mode}', uri=True, timeout=5, isolation_level=None)
    try:
        db.execute('PRAGMA foreign_keys=ON')
        if apply:
            db.execute('PRAGMA secure_delete=ON')
        db.execute('BEGIN IMMEDIATE' if apply else 'BEGIN')
        tables = dict(db.execute('SELECT name,type FROM sqlite_schema'))
        if tables.get('accounts') != 'table':
            raise ValueError('Not an AvaMesh state database')
        counts = {
            table: db.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
            for table in FINANCIAL_TABLES if tables.get(table) == 'table'
        }
        if apply:
            # An unexpected trigger could touch records outside the deletion scope.
            targets = set(counts)
            if any(table in targets for table, in db.execute(
                    "SELECT tbl_name FROM sqlite_schema WHERE type='trigger'")):
                raise ValueError('Unexpected trigger on a legacy financial table')
            for name, kind in tables.items():
                if kind != 'table' or name in targets:
                    continue
                if any(fk[2] in targets for fk in db.execute('SELECT * FROM pragma_foreign_key_list(?)', (name,))):
                    raise ValueError('Unexpected reference from a non-financial table')
            for table in counts:
                db.execute(f'DELETE FROM "{table}"')
            if any(db.execute(f'SELECT 1 FROM "{table}" LIMIT 1').fetchone() for table in counts):
                raise ValueError('Verification failed; no changes committed')
        db.commit()
        result = {'applied': apply, 'rows': counts}
        if apply:
            result['wal_checkpoint_busy'] = bool(db.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()[0])
        return result
    finally:
        db.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', required=True, type=Path, help='Explicit path to the local Core state.sqlite3')
    parser.add_argument('--apply', action='store_true',
                        help='Permanently delete rows. Disable the old service before using.')
    args = parser.parse_args()
    print(json.dumps(purge(args.db, args.apply), indent=2))
