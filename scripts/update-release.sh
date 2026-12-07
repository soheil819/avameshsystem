#!/bin/sh
# Keep a rollback copy of the managed application and unit files.
set -eu
[ "$(id -u)" -eq 0 ]
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
exec 9>/run/lock/tunnelmgr-update.lock
flock -n 9
data_dir=/var/lib/tunnelmgr
snapshot_mfa_state(){
 snapshot=$1
 install -d -m 0700 "$snapshot"
 python3 - "$data_dir/state.sqlite3" "$snapshot/accounts.json" <<'PY'
import json,os,sqlite3,sys
database,output=sys.argv[1:]
fields=('name','totp_secret','totp_pending','totp_pending_at','totp_enabled','totp_last_step','recovery_codes')
rows=[]
if os.path.isfile(database):
    connection=sqlite3.connect('file:'+database+'?mode=ro',uri=True)
    tables={row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if 'accounts' in tables:
        columns={row[1] for row in connection.execute('PRAGMA table_info(accounts)')}
        selected=[field for field in fields if field in columns]
        if 'name' in selected:
            rows=[dict(zip(selected,row)) for row in connection.execute('SELECT '+','.join(selected)+' FROM accounts')]
    connection.close()
fd=os.open(output,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
with os.fdopen(fd,'w') as stream:json.dump(rows,stream,separators=(',',':'))
PY
 if [ -f "$data_dir/mfa.key" ]; then cp -a "$data_dir/mfa.key" "$snapshot/mfa.key"; fi
requires_key=$(python3 - "$snapshot/accounts.json" <<'PY'
import json,sys
rows=json.load(open(sys.argv[1]))
print(sum(bool(row.get('totp_enabled') or row.get('totp_secret') or row.get('totp_pending')) for row in rows))
PY
)
 if [ "$requires_key" -gt 0 ] && [ ! -f "$snapshot/mfa.key" ]; then
   echo 'MFA credentials exist but /var/lib/tunnelmgr/mfa.key is missing; refusing to update without the key.' >&2
   return 1
 fi
}
restore_mfa_state(){
 snapshot=$1
 [ -f "$snapshot/accounts.json" ] || return 0
 if [ -f "$snapshot/mfa.key" ]; then
   install -o tunnelmgr -g tunnelmgr -m 0600 "$snapshot/mfa.key" "$data_dir/mfa.key" || return 1
 fi
 python3 - "$data_dir/state.sqlite3" "$snapshot/accounts.json" <<'PY' || return 1
import json,os,sqlite3,sys
database,snapshot=sys.argv[1:]
if not os.path.isfile(database):
    raise SystemExit('account database disappeared during update; MFA state was not restored')
rows=json.load(open(snapshot))
connection=sqlite3.connect(database)
columns={row[1] for row in connection.execute('PRAGMA table_info(accounts)')}
fields=('totp_secret','totp_pending','totp_pending_at','totp_enabled','totp_last_step','recovery_codes')
selected=[field for field in fields if field in columns]
if selected:
    sql='UPDATE accounts SET '+','.join(field+'=?' for field in selected)+' WHERE name=?'
    enabled_names={row['name'] for row in rows if row.get('totp_enabled')}
    restored=set()
    for row in rows:
        if all(field in row for field in selected):
            cursor=connection.execute(sql,tuple(row[field] for field in selected)+(row['name'],))
            if cursor.rowcount:
                restored.add(row['name'])
    missing=enabled_names-restored
    if missing:
        connection.rollback();connection.close()
        raise SystemExit('enabled MFA accounts are missing after update: '+', '.join(sorted(missing)))
connection.commit();connection.close()
PY
 chown tunnelmgr:tunnelmgr "$data_dir/state.sqlite3" || return 1
 chmod 0600 "$data_dir/state.sqlite3"
}
publish_rollback_backhaul_notice(){
 # Older handlers serve this file unchanged, even after their next version check.
 python3 - /opt/tunnelmgr/web/index.html /opt/tunnelmgr-backhaul-upgrade-skipped <<'PY'
import os
import pathlib
import sys
import tempfile

index, marker = map(pathlib.Path, sys.argv[1:])
notice = b'<!-- tunnelmgr:backhaul-upgrade-skipped -->\n'
original = index.read_bytes()
content = original.removeprefix(notice)
if marker.is_file():
    content = notice + content
if content != original:
    fd, filename = tempfile.mkstemp(dir=index.parent, prefix='.index.')
    temp = pathlib.Path(filename)
    try:
        with os.fdopen(fd, 'wb') as stream:
            os.fchmod(stream.fileno(), index.stat().st_mode & 0o777)
            stream.write(content)
        temp.replace(index)
    finally:
        temp.unlink(missing_ok=True)
PY
}
restore(){
 backup=$1
 [ -f "$backup/ready" ]
 cp -a "$backup/app/." /opt/tunnelmgr/
 publish_rollback_backhaul_notice || printf 'Could not publish the Backhaul notice after rollback.\n' >&2
 for src in "$root"/packaging/systemd/*.service "$root"/packaging/systemd/*.timer; do
   name=$(basename "$src")
   if [ -f "$backup/$name" ]; then cp -a "$backup/$name" "/etc/systemd/system/$name"; else rm -f "/etc/systemd/system/$name"; fi
 done
 restore_mfa_state "$backup/panel-data"
 systemctl daemon-reload
 systemctl restart tunnelmgr-privd tunnelmgr
 if [ -f /etc/avatun/telegram.json ] && systemctl is-enabled --quiet avatun-telegram.service; then
   systemctl restart avatun-telegram.service
 fi
}
case "${1:-update}" in
 rollback) restore "${2:?provide snapshot path}"; exit;;
 update) ;;
 *) exit 2;;
esac
[ -d /opt/tunnelmgr ]
# A delta.19 updater has already loaded its 1100s subprocess timeout before it
# downloads this installer. Replacing the on-disk updater cannot extend that
# in-flight deadline; refuse before taking the panel offline or changing files.
if [ -r /opt/tunnelmgr/scripts/github-update.py ] &&
   grep -Eq 'timeout[[:space:]]*=[[:space:]]*1100([^0-9]|$)' /opt/tunnelmgr/scripts/github-update.py; then
 echo 'The installed updater has a 1100-second hard limit; refusing to start this release because rollback may outlast that limit. Upgrade the updater through a compatible bootstrap first.' >&2
 exit 1
fi
install -d -m 0700 /var/backups/tunnelmgr
backup=$(mktemp -d /var/backups/tunnelmgr/release.XXXXXX)
cp -a /opt/tunnelmgr "$backup/app"
# The installer no longer writes this bundle. A standalone Backhaul service
# can execute files there, so exclude it from the application restore.
if [ -d "$backup/app/vendor" ] && [ ! -L "$backup/app/vendor" ]; then
 rm -rf -- "$backup/app/vendor/backhaul"
fi
for src in "$root"/packaging/systemd/*.service "$root"/packaging/systemd/*.timer; do
 name=$(basename "$src"); if [ -f "/etc/systemd/system/$name" ]; then cp -a "/etc/systemd/system/$name" "$backup/"; fi
done
touch "$backup/ready"
snapshot_mfa_state "$backup/panel-data"
diagnostics=$(mktemp)
trap 'rm -f -- "$diagnostics"' EXIT

report_update_failure(){
 if [ -f /opt/tunnelmgr-backhaul-upgrade-skipped ]; then
   # The delta.18 updater keeps only a bounded part of the installer error.
   # Put the marker-derived notice first, followed by the last diagnostic.
   printf 'Backhaul upgrade skipped: existing runtime preserved.\n' >&2
   python3 - "$diagnostics" <<'PY' >&2
import pathlib,sys
with pathlib.Path(sys.argv[1]).open(encoding='utf-8',errors='replace') as stream:
    detail=stream.read().rstrip()[-220:].lstrip()
print(detail or 'Release installer returned an error.')
PY
 else
   cat "$diagnostics" >&2
 fi
}

# Keep the Backhaul runtime at its old version until every panel check passes.
# The manager handles rollback if its own transaction fails.
systemctl stop avatun-telegram.service tunnelmgr.service tunnelmgr-privd.service 2>/dev/null || true
if { AVATUN_INSTALL_DEFER_START=1 AVATUN_INSTALL_DEFER_BACKHAUL=1 sh "$root/scripts/install-preview.sh" &&
   restore_mfa_state "$backup/panel-data" &&
   systemctl enable --now tunnelmgr-privd.service tunnelmgr.service tunnelmgr-github-update-check.timer &&
   systemctl restart tunnelmgr-privd.service tunnelmgr.service &&
   { [ ! -f /etc/avatun/telegram.json ] || ! systemctl is-enabled --quiet avatun-telegram.service || systemctl restart avatun-telegram.service; } &&
   health_attempt=0 && health_ok=0 &&
   while :; do
     health_attempt=$((health_attempt + 1))
     if health_error=$(curl -fsS --connect-timeout 2 --max-time 5 http://127.0.0.1:8765/health 2>&1); then
       health_ok=1
       break
     fi
     if [ "$health_attempt" -ge 30 ]; then
       printf '%s\n' "$health_error" >&2
       printf 'Panel health check failed after %s attempts.\n' "$health_attempt" >&2
       break
     fi
     sleep 2
   done && [ "$health_ok" -eq 1 ] &&
   systemctl is-active --quiet tunnelmgr-privd &&
   sh "$root/scripts/install-preview.sh" --commit-backhaul; } 2>"$diagnostics"; then
 cat "$diagnostics" >&2 || :
 printf 'Rollback snapshot: %s\n' "$backup" || :
else
 trap 'report_update_failure; rm -f -- "$diagnostics"' EXIT
 restore "$backup" 2>>"$diagnostics"
 exit 1
fi
