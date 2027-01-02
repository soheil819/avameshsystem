#!/bin/sh
# Keep a rollback copy of the managed application and unit files.
set -eu
[ "$(id -u)" -eq 0 ]
# Never carry a service-user Python environment into root-owned update steps.
HOME=/root
case "${XDG_CACHE_HOME-}" in
 /run/tunnelmgr-github-update|/run/tunnelmgr-github-update-bootstrap) ;;
 *) unset XDG_CACHE_HOME ;;
esac
export HOME PYTHONNOUSERSITE=1
unset PYTHONHOME PYTHONPATH PYTHONUSERBASE PYTHONSTARTUP
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if [ "${AVATUN_UPDATE_LOCK_HELD:-0}" != 1 ]; then
 exec 9>>/run/lock/tunnelmgr-update.lock
 flock -n 9 || { echo 'Another AvaMesh install or update is already running.' >&2; exit 75; }
fi
export AVATUN_UPDATE_LOCK_HELD=1
if [ "${1:-update}" = backups ]; then
 exec /usr/bin/python3 -I "$root/scripts/retention.py" list
fi
# Check before snapshots, stopping the panel, or committing changes.
ipsec_report=$(sh "$root/scripts/check-strongswan-preflight.sh")
ipsec_mode=system
if printf '%s\n' "$ipsec_report" | grep -Fxq 'AVATUN_IPSEC_MODE=isolated-mmd'; then ipsec_mode=isolated-mmd; fi
expect_isolated=${AVATUN_INSTALL_EXPECT_ISOLATED:-0}
if [ "$expect_isolated" = 1 ] && [ "$ipsec_mode" != isolated-mmd ]; then
    echo 'IPsec layout changed before the panel-only update; existing VPN services were not changed.' >&2
    exit 78
fi
if [ "$ipsec_mode" = isolated-mmd ]; then expect_isolated=1; fi
data_dir=/var/lib/tunnelmgr
snapshot_mfa_state(){
 snapshot=$1
 install -d -m 0700 "$snapshot"
 /usr/bin/python3 -I - "$data_dir/state.sqlite3" "$snapshot/accounts.json" <<'PY'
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
requires_key=$(/usr/bin/python3 -I - "$snapshot/accounts.json" <<'PY'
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
 /usr/bin/python3 -I - "$data_dir/state.sqlite3" "$snapshot/accounts.json" <<'PY' || return 1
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
 /usr/bin/python3 -I - /opt/tunnelmgr/web/index.html /opt/tunnelmgr-backhaul-upgrade-skipped <<'PY'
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
 restore_result=0
 restore_failed(){
   printf 'Rollback step failed: %s\n' "$*" >&2
   restore_result=1
 }
 if [ ! -f "$backup/ready" ]; then
   echo 'Rollback snapshot is incomplete.' >&2
   return 1
 fi
 # Keep running executables mapped during both automatic and manual rollback.
 /usr/bin/python3 -I "$root/scripts/retention.py" restore-app "$backup/app" /opt/tunnelmgr "${2:-automatic}" ||
   restore_failed 'restore application files'
 publish_rollback_backhaul_notice || restore_failed 'publish the Backhaul notice'
 for src in "$root"/packaging/systemd/*.service "$root"/packaging/systemd/*.timer; do
   name=$(basename "$src")
   if [ "${2:-automatic}" = manual ]; then
     case "$name" in tunnelmgr-log-retention.service|tunnelmgr-log-retention.timer) continue;; esac
   fi
   if [ -f "$backup/$name" ]; then
     cp -a "$backup/$name" "/etc/systemd/system/$name" || restore_failed "restore unit $name"
   else
     rm -f "/etc/systemd/system/$name" || restore_failed "remove new unit $name"
   fi
 done
 if [ "${2:-automatic}" != manual ]; then
   restore_mfa_state "$backup/panel-data" || restore_failed 'restore MFA state'
 fi
 systemctl daemon-reload || restore_failed 'reload systemd units'
 systemctl restart tunnelmgr-privd tunnelmgr || restore_failed 'restart panel services'
 if [ -f /etc/avatun/telegram.json ] && systemctl is-enabled --quiet avatun-telegram.service; then
   systemctl restart avatun-telegram.service || restore_failed 'restart Telegram service'
 fi
 return "$restore_result"
}
take_snapshot(){
 install -d -o root -g root -m 0700 /var/backups/tunnelmgr || return 1
 backup=$(mktemp -d /var/backups/tunnelmgr/release.XXXXXX) || return 1
 cp -a /opt/tunnelmgr "$backup/app" || return 1
 # The installer no longer writes this bundle. A standalone Backhaul service
 # can execute files there, so exclude it from the application restore.
 if [ -d "$backup/app/vendor" ] && [ ! -L "$backup/app/vendor" ]; then
  rm -rf -- "$backup/app/vendor/backhaul" || return 1
 fi
 for src in "$root"/packaging/systemd/*.service "$root"/packaging/systemd/*.timer; do
  name=$(basename "$src"); if [ -f "/etc/systemd/system/$name" ]; then cp -a "/etc/systemd/system/$name" "$backup/" || return 1; fi
 done
 if [ "${1:-automatic}" != manual ]; then snapshot_mfa_state "$backup/panel-data" || return 1; fi
 : >"$backup/ready"
}
prune_backups(){
 /usr/bin/python3 -I "$root/scripts/retention.py" prune ||
   echo 'Warning: rollback retention could not be fully enforced.' >&2
}
manual_health(){
 for delay in 1 2 3 4 5 6 7 8 9 10; do
   if systemctl is-active --quiet tunnelmgr-privd.service &&
      curl -fsS --connect-timeout 2 --max-time 4 http://127.0.0.1:8765/health >/dev/null; then
      return 0
   fi
   sleep 2
 done
 return 1
}
manual_rollback(){
 selection=$(/usr/bin/python3 -I "$root/scripts/retention.py" check "$1") || return 1
 target=$(printf '%s\n' "$selection" | sed -n '1p')
 version=$(printf '%s\n' "$selection" | sed -n '2p')
 name=$(basename -- "$target")
 printf 'Restore %s (%s), keeping current data and MFA? The panel will briefly restart. This requires a compatible database schema.\n' "$name" "$version"
 printf 'Type RESTORE %s to continue: ' "$name"
 IFS= read -r answer || return 1
 [ "$answer" = "RESTORE $name" ] || { echo 'Cancelled; nothing changed.'; return 1; }
 take_snapshot manual || return 1
 recovery=$backup
 manual_done=0
 manual_exit(){
   code=$?
   trap - EXIT INT TERM
   if [ "$manual_done" -eq 0 ]; then
     echo 'Restore failed; reapplying the previously running application.' >&2
     systemctl stop avatun-telegram.service tunnelmgr.service tunnelmgr-privd.service 2>/dev/null || :
     if restore "$recovery" manual && manual_health; then
       prune_backups
     else
       printf 'Recovery not verified; snapshot retained: %s\n' "$recovery" >&2
     fi
     [ "$code" -ne 0 ] || code=1
   fi
   exit "$code"
 }
 trap manual_exit EXIT
 trap 'exit 143' TERM
 trap 'exit 130' INT
 systemctl stop avatun-telegram.service tunnelmgr.service tunnelmgr-privd.service 2>/dev/null || :
 if ! restore "$target" manual || ! manual_health; then
   exit 1
 fi
 manual_done=1
 prune_backups
 printf 'Restored panel %s. Current data and MFA were not restored from the snapshot.\n' "$version"
}
case "${1:-update}" in
 rollback) manual_rollback "${2:?provide rollback ID from backups}"; exit;;
 update) ;;
 *) echo 'Usage: update-release.sh [update|backups|rollback BACKUP_ID]' >&2; exit 2;;
esac
[ -d /opt/tunnelmgr ]
# A delta.19 updater has already loaded its 1100s subprocess timeout before it
# downloads this installer. Hand off to a separate systemd service with a safe
# unit so the old service cannot remain active if the runner never starts.
queue_legacy_updater_bootstrap(){
 unit=/etc/systemd/system/tunnelmgr-github-update.service
 if [ ! -f "$unit" ] || ! command -v systemd-run >/dev/null 2>&1; then
   echo 'Cannot safely bootstrap the installed updater; its active systemd service is unavailable.' >&2
   return 1
 fi
 unit_state=$(systemctl show -p ActiveState --value tunnelmgr-github-update.service 2>/dev/null || :)
 case "$unit_state" in
   active|activating) ;;
   *)
     echo 'Cannot safely bootstrap the installed updater; its systemd service is not active.' >&2
     return 1;;
 esac
 # /run is root-owned; the verified executable is therefore not replaceable
 # by tunnelmgr between verification and systemd's root execution.
 stage=
 if ! stage=$(mktemp -d /run/tunnelmgr-update-bootstrap.XXXXXX) || [ -z "$stage" ]; then
   echo 'Could not create the protected updater staging directory.' >&2
   return 1
 fi
 if ! chmod 0700 "$stage"; then
   rm -rf -- "$stage" || :
   echo 'Could not secure the updater staging directory.' >&2
   return 1
 fi
 bootstrap_handoff=0
 bootstrap_unit_replaced=0
 bootstrap_restore(){
   bootstrap_restore_result=0
   rm -f -- "$unit.new" || bootstrap_restore_result=1
   if [ "$bootstrap_unit_replaced" -eq 1 ]; then
     restore_temp=$(mktemp /etc/systemd/system/.tunnelmgr-github-update-restore.XXXXXX) || restore_temp=
     if [ -n "$restore_temp" ]; then
       if install -o root -g root -m 0644 "$stage/recovery-update.service" "$restore_temp" &&
          mv -f "$restore_temp" "$unit"; then
         if systemctl daemon-reload; then
           bootstrap_unit_replaced=0
         else
           bootstrap_restore_result=1
         fi
       else
         rm -f -- "$restore_temp" || bootstrap_restore_result=1
         bootstrap_restore_result=1
       fi
     else
       bootstrap_restore_result=1
     fi
   fi
   if [ "$bootstrap_restore_result" -eq 0 ]; then
     rm -rf -- "$stage" || bootstrap_restore_result=1
   else
     printf 'Updater unit recovery failed; protected recovery files remain in %s.\n' "$stage" >&2
   fi
   return "$bootstrap_restore_result"
 }
 bootstrap_exit(){
   bootstrap_result=$?
   trap - EXIT
   if [ "$bootstrap_handoff" -ne 1 ]; then
     bootstrap_restore || bootstrap_result=1
   fi
   exit "$bootstrap_result"
 }
 bootstrap_signal(){
   bootstrap_restore || echo 'Could not restore the updater service after an interrupted bootstrap.' >&2
   trap - EXIT
   exit 143
 }
 trap bootstrap_exit EXIT
 trap bootstrap_signal TERM HUP INT
 if ! cp "$root/scripts/github-update.py" "$stage/github-update.py" ||
    ! cp "$root/scripts/github-update-bootstrap.sh" "$stage/run.sh" ||
    ! cp "$root/packaging/systemd/tunnelmgr-github-update.service" "$stage/tunnelmgr-github-update.service" ||
    ! cp -p "$unit" "$stage/previous-update.service" ||
    ! cp -p "$unit" "$stage/recovery-update.service"; then
   bootstrap_restore || :
   trap - EXIT TERM HUP INT
   echo 'Could not stage the verified updater bootstrap.' >&2
   return 1
 fi
 if ! /usr/bin/python3 -I - "$stage/recovery-update.service" <<'PY'
import pathlib, re, sys
path=pathlib.Path(sys.argv[1])
lines=path.read_text().splitlines()
path.write_text('\n'.join(line for line in lines if not re.match(
    r'^\s*RemainAfterExit\s*=\s*(yes|true|1)\s*$', line, re.I))+'\n')
PY
 then
   bootstrap_restore || echo 'Could not restore the updater unit after preparing its backup.' >&2
   trap - EXIT TERM HUP INT
   echo 'Could not prepare the previous updater unit for safe recovery.' >&2
   return 1
 fi
 if ! chmod 0700 "$stage/github-update.py" "$stage/run.sh"; then
   bootstrap_restore || echo 'Could not restore the updater unit after chmod failed.' >&2
   trap - EXIT TERM HUP INT
   echo 'Could not protect the staged updater files.' >&2
   return 1
 fi
 # Replace the legacy unit atomically before the old oneshot exits. This also
 # clears a RemainAfterExit left by an earlier interrupted handoff.
 unit_temp=$(mktemp /etc/systemd/system/.tunnelmgr-github-update.XXXXXX) || unit_temp=
 if [ -z "$unit_temp" ] ||
    ! install -o root -g root -m 0644 "$stage/tunnelmgr-github-update.service" "$unit_temp" ||
    { bootstrap_unit_replaced=1; ! mv -f "$unit_temp" "$unit"; }; then
   # A failed same-filesystem rename leaves the original unit entry intact.
   bootstrap_unit_replaced=0
   [ -z "$unit_temp" ] || rm -f -- "$unit_temp" || :
   bootstrap_restore || echo 'Could not restore the updater unit after replacement failed.' >&2
   trap - EXIT TERM HUP INT
   echo 'Could not atomically replace the updater unit.' >&2
   return 1
 fi
 if ! systemctl daemon-reload; then
   bootstrap_restore || echo 'Could not restore the updater unit after daemon-reload failed.' >&2
   trap - EXIT TERM HUP INT
   echo 'Could not load the replacement updater unit.' >&2
   return 1
 fi
 bootstrap_unit="tunnelmgr-github-update-bootstrap-$$"
 if systemd-run --unit="$bootstrap_unit" --no-block --collect \
      --property=Type=oneshot --property=TimeoutStartSec=2700 \
      --property=TimeoutStopSec=900 --property=PrivateTmp=true \
      --property=ProtectHome=true --property=Environment=HOME=/root \
      --property=After=tunnelmgr-github-update.service \
      --property=RuntimeDirectory=tunnelmgr-github-update-bootstrap \
      --property=RuntimeDirectoryMode=0700 \
      --property=Environment=XDG_CACHE_HOME=/run/tunnelmgr-github-update-bootstrap \
      --property=Environment=PYTHONNOUSERSITE=1 \
      --property='RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK AF_PACKET' \
      /bin/sh "$stage/run.sh" "$stage"; then
   bootstrap_handoff=1
   trap - EXIT TERM HUP INT
   printf 'Updater bootstrap queued.\n'
   # delta.19 treats a zero child status as a completed release. Report a
   # deliberate handoff error so it cannot record the old version as updated
   # if the queued runner never starts. The bootstrap process later writes the
   # actual result.
   return 75
 fi
 bootstrap_restore || :
 trap - EXIT TERM HUP INT
 echo 'Could not schedule the updater bootstrap; the panel and installed files remain unchanged.' >&2
 return 1
}
if [ -r /opt/tunnelmgr/scripts/github-update.py ] &&
   grep -Eq 'timeout[[:space:]]*=[[:space:]]*1100([^0-9]|$)' /opt/tunnelmgr/scripts/github-update.py &&
   [ "${AVATUN_UPDATER_BOOTSTRAP:-0}" != 1 ]; then
 if [ "${AVAMESH_OFFLINE:-0}" = 1 ]; then
   echo 'Legacy updater requires a separate bootstrap upgrade. Offline update stopped before modifying services.' >&2; exit 78
 fi
 if queue_legacy_updater_bootstrap; then
   exit 0
 else
   bootstrap_status=$?
   exit "$bootstrap_status"
 fi
fi
# Verify the staged feature before stopping running panel services.
sh "$root/scripts/install-backpack.sh" verify
sh "$root/scripts/install-go-readonly.sh" verify
take_snapshot
diagnostics=$(mktemp)
transaction_active=0
transaction_success=0

report_update_failure(){
 if [ -f /opt/tunnelmgr-backhaul-upgrade-skipped ]; then
   # The delta.18 updater keeps only a bounded part of the installer error.
   # Put the marker-derived notice first, followed by the last diagnostic.
   printf 'Backhaul upgrade skipped: existing runtime preserved.\n' >&2
   /usr/bin/python3 -I - "$diagnostics" <<'PY' >&2
import pathlib,sys
with pathlib.Path(sys.argv[1]).open(encoding='utf-8',errors='replace') as stream:
    detail=stream.read().rstrip()[-220:].lstrip()
print(detail or 'Release installer returned an error.')
PY
 else
   cat "$diagnostics" >&2
 fi
}

finish_release(){
 result=$?
 trap - EXIT INT TERM
 rollback_completed=0
 if [ "$transaction_active" -eq 1 ] && [ "$transaction_success" -ne 1 ]; then
   if ! restore "$backup" 2>>"$diagnostics"; then
     printf 'Rollback could not fully restore the previous panel state.\n' >>"$diagnostics"
     result=1
   else
     rollback_completed=1
   fi
 fi
 if [ "$result" -ne 0 ]; then
   report_update_failure
 fi
 rm -f -- "$diagnostics"
 if [ "$rollback_completed" -eq 1 ]; then
   prune_backups
   printf 'AVATUN_ROLLBACK_COMPLETED\n'
 fi
 exit "$result"
}
trap finish_release EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

# Keep the Backhaul runtime at its old version until every panel check passes.
# The manager handles rollback if its own transaction fails.
transaction_active=1
systemctl stop avatun-telegram.service tunnelmgr.service tunnelmgr-privd.service 2>/dev/null || true
if { AVATUN_INSTALL_DEFER_START=1 AVATUN_INSTALL_DEFER_BACKHAUL=1 AVATUN_INSTALL_EXPECT_ISOLATED="$expect_isolated" sh "$root/scripts/install-preview.sh" &&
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
   { [ "$ipsec_mode" = isolated-mmd ] || sh "$root/scripts/install-preview.sh" --commit-backhaul; }; } 2>"$diagnostics"; then
 transaction_success=1
 prune_backups
 if [ "$ipsec_mode" = system ]; then
   sh "$root/scripts/install-log-retention.sh" || echo 'Warning: log retention could not be configured.' >&2
 fi
 cat "$diagnostics" >&2 || :
 printf 'Rollback snapshot: %s\n' "$backup" || :
else
 exit 1
fi
