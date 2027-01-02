#!/bin/sh
set -eu

if [ "$(id -u)" -ne 0 ]; then
    echo 'Run as root: sudo ./uninstall.sh' >&2
    exit 1
fi

cat <<'NOTICE'
This removes the avameshsystem panel, its Telegram bot, local tunnel
and Mesh interfaces, routing daemon, and application-owned configuration and
state from this host.
It does not remove system packages, FRR, HAProxy, Certbot, firewall rules,
kernel modules, swap, remote-server installations, or unrelated services.
NOTICE
printf 'Type REMOVE AVAMESHSYSTEM to continue: '
IFS= read -r answer
case "$answer" in
    'REMOVE AVATUN'|'REMOVE AVAMESHSYSTEM') ;;
    *) echo 'Cancelled.'; exit 1 ;;
esac

command -v systemctl >/dev/null 2>&1 || { echo 'systemd is required.' >&2; exit 1; }

# Stop only instances of avameshsystem-owned systemd templates. These units own the
# virtual interfaces created by the panel; unrelated network devices remain.
# Withdraw Mesh routes before stopping their XFRM links. This dedicated BIRD
# instance is separate from the tunnelmgr-network@ profile units.
# Disable the route guard and cold recovery before removing any Mesh profiles.
systemctl disable --now tunnelmgr-mesh-wireguard-guard.timer tunnelmgr-mesh-wireguard-guard.service tunnelmgr-mesh-wireguard-recovery.service >/dev/null 2>&1 || true
systemctl disable --now tunnelmgr-mesh-routing.service >/dev/null 2>&1 || true

for pattern in \
    'tunnelmgr-network@*.service' \
    'tunnelmgr-openvpn@*.service' \
    'tunnelmgr-openconnect@*.service' \
    'tunnelmgr-ocserv@*.service' \
    'tunnelmgr-mesh@*.service'; do
    systemctl list-units --all --plain --no-legend "$pattern" 2>/dev/null |
        awk '{print $1}' |
        while IFS= read -r unit; do
            case "$unit" in tunnelmgr-*@*.service) systemctl disable --now "$unit" >/dev/null 2>&1 || true ;; esac
        done
done

for unit in \
    avatun-telegram.service avatun-panel-tls.service \
    tunnelmgr.service tunnelmgr-privd.service tunnelmgr-xray.service \
    tunnelmgr-github-update.service tunnelmgr-github-update-check.service \
    tunnelmgr-github-update-check.timer tunnelmgr-log-retention.timer tunnelmgr-log-retention.service; do
    systemctl disable --now "$unit" >/dev/null 2>&1 || true
done

systemctl daemon-reload

# Remove only unit files installed under the reserved avatun- unit-name prefix.
find /etc/systemd/system -maxdepth 1 -type f \
    \( -name 'tunnelmgr*.service' -o -name 'tunnelmgr*.timer' \
       -o -name 'avatun-*.service' \) -delete
systemctl daemon-reload

rm -rf -- \
    /opt/tunnelmgr \
    /etc/tunnelmgr \
    /etc/avatun \
    /var/lib/tunnelmgr \
    /var/backups/tunnelmgr

if [ -f /etc/systemd/journald.conf.d/80-avamesh-retention.conf ]; then
    rm -f -- /etc/systemd/journald.conf.d/80-avamesh-retention.conf
    systemctl try-restart systemd-journald.service || :
fi

echo 'avameshsystem files and owned services have been removed.'
echo 'Shared packages, system networking, firewall rules, swap, and the tunnelmgr system account were preserved.'
