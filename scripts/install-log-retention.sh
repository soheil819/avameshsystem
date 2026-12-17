#!/bin/sh
# Only invoked for ordinary AvaMesh installs, not external-MMD coexistence.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
dir=/etc/systemd/journald.conf.d
config=$dir/80-avamesh-retention.conf
install -d -m 0755 "$dir"
tmp=$(mktemp "$dir/.avamesh-retention.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
cat >"$tmp" <<'CONF'
[Journal]
SystemMaxUse=768M
RuntimeMaxUse=768M
CONF
if ! cmp -s "$tmp" "$config"; then
 chmod 0644 "$tmp"
 mv -f -- "$tmp" "$config"
 # Restart, rather than separate stop/start, preserves journal streams.
 systemctl try-restart systemd-journald.service
fi
install -m 0644 "$root/packaging/systemd/tunnelmgr-log-retention.service" "$root/packaging/systemd/tunnelmgr-log-retention.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now tunnelmgr-log-retention.timer
