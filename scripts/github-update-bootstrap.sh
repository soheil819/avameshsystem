#!/bin/sh
# Continue a delta.19 updater handoff in its own systemd service and deadline.
set -u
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
 unit_temp=$(mktemp /etc/systemd/system/.tunnelmgr-github-update.XXXXXX) || finish_result=1
 if [ "$finish_result" -eq 0 ]; then
   if ! install -o root -g root -m 0644 "$stage/tunnelmgr-github-update.service" "$unit_temp" ||
      ! mv -f "$unit_temp" "$unit"; then
     finish_result=1
   elif ! systemctl daemon-reload; then
     finish_result=1
     recovery_temp=$(mktemp /etc/systemd/system/.tunnelmgr-github-update-restore.XXXXXX) || finish_result=1
     if [ -n "${recovery_temp:-}" ]; then
       if install -o root -g root -m 0644 "$stage/previous-update.service" "$recovery_temp" &&
          mv -f "$recovery_temp" "$unit" && systemctl daemon-reload; then
         :
       else
         finish_result=1
       fi
       rm -f -- "$recovery_temp" || finish_result=1
     fi
   fi
 fi
 [ -z "${unit_temp:-}" ] || rm -f -- "$unit_temp" || finish_result=1
 systemctl stop tunnelmgr-github-update.service || finish_result=1
 rm -rf -- "$stage" || finish_result=1
 if [ "$finish_result" -ne 0 ]; then
   python3 - /var/lib/tunnelmgr/github-update.json <<'PY' || finish_result=1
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
exec 9>/run/lock/tunnelmgr-update.lock
flock 9
export AVATUN_UPDATE_LOCK_HELD=1
export AVATUN_UPDATER_BOOTSTRAP=1

set +e
python3 "$stage/github-update.py" install &
child=$!
wait "$child"
result=$?
child=
set -e
exit "$result"
