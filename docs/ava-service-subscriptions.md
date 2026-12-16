# Retired Ava document and subscription service

AvaMeshSystem no longer connects to PasarGuard or Sir-MmD/vpn-ui. Provider logins, user directories, Ava subscription wrappers, delegated quota changes, renewal requests, pricing, wallets, invoices and payment receipts were removed from the API, main panel and Telegram Mini App.

## Before upgrading an installation that used the service

- Distribute replacement subscriber URLs directly from the provider over a private channel. Old Ava subscription URLs and their status endpoints return 404 after upgrading; the original provider accounts and URLs are not modified.
- Settle outstanding invoices, refunds and wallet holds through the original provider or your own financial records before upgrading. The installer does not delete historical transactions, credentials or receipt data, or attempt to apply, refund or retry any transaction. Keep the database and related private storage protected under your retention policy.
- Native AvaMesh logins, tunnel and Mesh administration, network monitoring, and the panel HTTPS certificate renewer remain independent of the retired integration.

## Optional administrative purge

After replacing the old panel code and confirming that no old billing process can write to the database, run `python3 scripts/purge-retired-service-finance.py --db <Core state.sqlite3>` on Core to see counts only. If deletion is intended, use the same command with `--apply`. The operation clears only the listed financial tables in one transaction; it cannot reverse any upstream provider operation. It does not remove backups, archive copies, logs, native accounts, tunnel records, or upstream accounts. Review any retention obligations before applying it.
