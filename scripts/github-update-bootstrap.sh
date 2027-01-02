#!/bin/sh
# Continue a delta.19 updater handoff in its own systemd service and deadline.
set -u
# Never carry a service-user Python environment into root-owned update steps.
HOME=/root
case "${XDG_CACHE_HOME-}" in
 /run/tunnelmgr-github-update|/run/tunnelmgr-github-update-bootstrap) ;;
 *) unset XDG_CACHE_HOME ;;
esac
export HOME PYTHONNOUSERSITE=1
unset PYTHONHOME PYTHONPATH PYTHONUSERBASE PYTHONSTARTUP
stage=${1:?bootstrap stage required}
child=
result=0

finish() {
 status=$?
 trap - EXIT INT TERM
 finish_result=$result
 [ "$status" -eq 0 ] || finish_result=$status
 if [ -n "$child" ]; then
   kill -TERM "$child" 2>/dev/null || :
   wait "$child" 2>/dev/null || finish_result=1
   child=
 fi
 unit=/etc/systemd/system/tunnelmgr-github-update.service
 install_unit() {
   source=$1
   temp=$(mktemp /etc/systemd/system/.tunnelmgr-github-update.XXXXXX) || return 1
   if ! install -o root -g root -m 0644 "$source" "$temp" || ! mv -f "$temp" "$unit"; then
     rm -f -- "$temp" || :
     return 1
   fi
   systemctl daemon-reload
 }
 recovery_ok=1
 if [ "$finish_result" -eq 0 ] && ! install_unit "$stage/tunnelmgr-github-update.service"; then
   finish_result=1
 fi
 systemctl stop tunnelmgr-github-update.service || finish_result=1
 if [ "$finish_result" -ne 0 ]; then
   install_unit "$stage/recovery-update.service" || recovery_ok=0
 fi
 if [ "$recovery_ok" -eq 1 ]; then
   rm -rf -- "$stage" || printf 'Could not remove protected updater stage %s.\n' "$stage" >&2
 else
   printf 'Updater unit recovery failed; protected recovery files remain in %s.\n' "$stage" >&2
 fi
 if [ "$finish_result" -ne 0 ]; then
   /usr/bin/python3 -I - /var/lib/tunnelmgr/github-update.json <<'PY' || finish_result=1
import json, os, pathlib, pwd, sys, tempfile, time
path=pathlib.Path(sys.argv[1])
try:
    status=json.loads(path.read_text())
except (OSError,ValueError):
    status={}
if status.get('state') != 'error':
    status.update(state='error', update_available=True,
                  error='Bootstrap update did not finish cleanly.',
                  failed_at=int(time.time()))
fd, name=tempfile.mkstemp(prefix=path.name+'.', dir=path.parent)
try:
    os.fchmod(fd, 0o640)
    try:
        os.fchown(fd, os.geteuid(), pwd.getpwnam('tunnelmgr').pw_gid)
    except (PermissionError, KeyError):
        pass
    with os.fdopen(fd,'w') as stream:
        fd=-1
        json.dump(status, stream, ensure_ascii=False, separators=(',',':'))
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(name, path)
finally:
    if fd >= 0:
        os.close(fd)
    try:
        os.unlink(name)
    except FileNotFoundError:
        pass
PY
 fi
 exit "$finish_result"
}
trap finish EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

# Serialize the new updater with any existing install and keep the lock across
# its child release installer, which is marked as already locked below.
exec 9>>/run/lock/tunnelmgr-update.lock
flock 9
export AVATUN_UPDATE_LOCK_HELD=1
export AVATUN_UPDATER_BOOTSTRAP=1

# The old updater records the queued child as an error before its systemd unit
# exits. Once this runner has started after that unit, restore a live status
# before doing network work so the panel can continue following the handoff.
if ! /usr/bin/python3 -I "$stage/github-update.py" handoff-started; then
 result=1
 exit "$result"
fi

set +e
/usr/bin/python3 -I "$stage/github-update.py" install &
child=$!
wait "$child"
result=$?
child=
set -e
exit "$result"
