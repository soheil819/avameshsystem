#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if [ ! -f "$ROOT/tunnelmgr/tunnelctl.py" ] || [ ! -f "$ROOT/scripts/install-preview.sh" ] ||    [ ! -f "$ROOT/vendor/backhaul/bin/backhaul" ] || [ ! -f "$ROOT/vendor/backhaul/SHA256SUMS" ]; then
    echo 'Incomplete install tree. Download and verify the signed release archive before running the installer.' >&2
    echo 'See https://github.com/soheil819/avameshsystem#quick-install' >&2
    exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
    echo "Run the verified installer as root: sudo $ROOT/install.sh" >&2
    exit 1
fi

# Hold the same host-wide lock as the updater through account setup and start.
exec 9>>/run/lock/tunnelmgr-update.lock
flock -n 9 || { echo 'Another AvaMesh install or update is already running.' >&2; exit 75; }
export AVATUN_UPDATE_LOCK_HELD=1

# Private download workspaces may carry umask 077. Runtime code must be
# traversable by the dedicated service account; sensitive paths still receive
# explicit restrictive modes in the installer.
umask 022

if [ ! -r /etc/os-release ]; then
    echo 'Could not identify this Linux distribution.' >&2
    exit 1
fi
sh "$ROOT/scripts/install-backpack.sh" verify

# Choose the panel access policy before provisioning; never silently change
# an existing installation. Noninteractive installs keep the secure default.
panel_access="${AVAMESH_PANEL_ACCESS:-}"
if [ -z "$panel_access" ] && [ ! -f /etc/systemd/system/tunnelmgr.service ] && [ -t 0 ]; then
    printf '%s\n' 'Panel access: 1) HTTP (test/trusted network only, no TLS)  2) HTTPS (secure; SSH bootstrap until certificate configured)'
    printf '%s' 'Choose 1 or 2 [2]: '
    read -r choice
    case "$choice" in 1) panel_access=http ;; ''|2) panel_access=https ;; *) echo 'Invalid choice; no installation performed.' >&2; exit 2 ;; esac
fi
case "$panel_access" in ''|http|https) ;; *) echo 'AVAMESH_PANEL_ACCESS must be http or https.' >&2; exit 2 ;; esac
. /etc/os-release
case "${ID:-}" in
    debian|ubuntu|linuxmint|pop) ;;
    *) echo 'Supported systems: Debian and Ubuntu (including compatible derivatives).' >&2; exit 1 ;;
esac
ipsec_report=$(sh "$ROOT/scripts/check-strongswan-preflight.sh")
ipsec_mode=system
if printf '%s\n' "$ipsec_report" | grep -Fxq 'AVATUN_IPSEC_MODE=isolated-mmd'; then
    ipsec_mode=isolated-mmd
    # The installer must not upgrade packages or restart the external VPN.
    export AVATUN_INSTALL_EXPECT_ISOLATED=1
elif [ "${AVATUN_INSTALL_EXPECT_ISOLATED:-0}" = "1" ]; then
    echo 'IPsec layout changed; refusing to run package installation.' >&2
    exit 78
else
    command -v apt-get >/dev/null 2>&1 || { echo 'apt-get is required.' >&2; exit 1; }
    export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
    if [ "${AVAMESH_OFFLINE:-0}" = 1 ]; then
        [ -n "${APT_CONFIG:-}" ] && [ -f "$APT_CONFIG" ] || {
            echo 'Offline APT configuration missing; use the offline package launcher.' >&2; exit 1;
        }
    fi
    apt-get update
    apt-get install -y --no-upgrade ca-certificates curl iproute2 openssl python3
fi
python3 -c 'import sys; sys.version_info >= (3,11) or sys.exit("avameshsystem requires Python 3.11 or newer; the configured apt repositories still provide Python %s.%s" % sys.version_info[:2])'
command -v systemctl >/dev/null 2>&1 || { echo 'systemd is required.' >&2; exit 1; }

# Install files and dependencies, but keep the public API stopped until its
# first administrator account has been created.
AVATUN_INSTALL_DEFER_START=1 sh "$ROOT/scripts/install-preview.sh"

runuser -u tunnelmgr -- env TUNNELMGR_HOME=/var/lib/tunnelmgr \
    /usr/bin/python3 /opt/tunnelmgr/tunnelmgr/tunnelctl.py init >/dev/null

ACCOUNT_COUNT=$(runuser -u tunnelmgr -- env TUNNELMGR_HOME=/var/lib/tunnelmgr \
    /usr/bin/python3 -c 'import sqlite3; c=sqlite3.connect("/var/lib/tunnelmgr/state.sqlite3"); print(c.execute("SELECT count(*) FROM accounts").fetchone()[0])')
ADMIN_USER=admin
ADMIN_PASSWORD=
if [ "$ACCOUNT_COUNT" -eq 0 ]; then
    ADMIN_PASSWORD=$(openssl rand -hex 18)
    printf '%s\n' "$ADMIN_PASSWORD" | runuser -u tunnelmgr -- env TUNNELMGR_HOME=/var/lib/tunnelmgr \
        /usr/bin/python3 /opt/tunnelmgr/tunnelmgr/tunnelctl.py account create "$ADMIN_USER" --role admin --password-stdin >/dev/null
fi

# Only an explicitly chosen policy may override the current access mode.
# This drop-in is preserved by managed-node and signed release updates.
if [ -n "$panel_access" ]; then
    install -d -o root -g root -m 0755 /etc/systemd/system/tunnelmgr.service.d
    case "$panel_access" in http) require_https=0 ;; https) require_https=1 ;; esac
    access_tmp=$(mktemp)
    printf '[Service]\nEnvironment=TUNNELMGR_REQUIRE_HTTPS=%s\n' "$require_https" > "$access_tmp"
    install -o root -g root -m 0644 "$access_tmp" /etc/systemd/system/tunnelmgr.service.d/zz-avamesh-panel-access.conf
    rm -f -- "$access_tmp"
fi

systemctl daemon-reload
systemctl enable --now tunnelmgr-privd.service tunnelmgr.service
systemctl restart tunnelmgr-privd.service tunnelmgr.service
systemctl is-active --quiet tunnelmgr.service || {
    echo 'avameshsystem service did not start; inspect: journalctl -u tunnelmgr.service -n 100 --no-pager' >&2
    exit 1
}

if [ "$ipsec_mode" = system ]; then
    sh "$ROOT/scripts/install-log-retention.sh" || echo 'Warning: log retention could not be configured.' >&2
fi

PANEL_HOST=${PANEL_HOST:-}
if [ -z "$PANEL_HOST" ]; then
    PANEL_HOST=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1; i<=NF; i++) if ($i=="src") {print $(i+1); exit}}')
fi
if [ -z "$PANEL_HOST" ]; then
    PANEL_HOST=$(hostname -f 2>/dev/null || hostname)
fi

# A panel-only installation must leave the existing host firewall unchanged.
if [ "$ipsec_mode" = system ] && command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q '^Status: active'; then
    ufw allow 8765/tcp >/dev/null
fi

VERSION=$(sed -n 's/^APP_VERSION="\([^"]*\)"/\1/p' /opt/tunnelmgr/tunnelmgr/tunnelctl.py | head -n 1)
printf '\n%s\n' '============================================================'
printf 'avameshsystem %s installed and running.\n' "${VERSION:-}"
# Print a usable address for the effective systemd policy, rather than a
# public HTTP URL which the server would immediately redirect to missing TLS.
if systemctl show tunnelmgr.service -p Environment --value | grep -Eq '(^|[[:space:]])TUNNELMGR_REQUIRE_HTTPS=0([[:space:]]|$)'; then
    printf 'Panel:    http://%s:8765\n' "$PANEL_HOST"
    printf '%s\n' 'HTTP is unencrypted; use trusted networks only until a TLS certificate is configured.'
else
    TLS_URL=$(python3 - <<'PYTLS'
import json,re
from pathlib import Path
try:
    state=json.loads(Path('/var/lib/tunnelmgr/panel-tls-status.json').read_text())
    domain=state.get('domain','')
    port=int(state.get('port',0))
    if state.get('state')=='ready' and re.fullmatch(r'(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}',domain) and 1024<=port<=65535 and all(Path('/etc/tunnelmgr/panel-tls', name).is_file() for name in ('fullchain.pem','privkey.pem')):
        print(f'https://{domain}:{port}')
except (OSError,ValueError,TypeError,AttributeError):
    pass
PYTLS
)
    if [ -n "$TLS_URL" ]; then
        printf 'Panel:    %s\n' "$TLS_URL"
    else
        printf '%s\n' 'Panel:    http://127.0.0.1:8765 (via SSH; configure TLS in Settings for remote HTTPS)'
        printf 'SSH:      ssh -N -L 8765:127.0.0.1:8765 root@%s\n' "$PANEL_HOST"
    fi
fi
if [ -n "$ADMIN_PASSWORD" ]; then
    printf 'Username: %s\n' "$ADMIN_USER"
    printf 'Password: %s\n' "$ADMIN_PASSWORD"
else
    EXISTING_USERS=$(runuser -u tunnelmgr -- env TUNNELMGR_HOME=/var/lib/tunnelmgr \
        /usr/bin/python3 /opt/tunnelmgr/tunnelmgr/tunnelctl.py account list | \
        /usr/bin/python3 -c 'import json,sys; print(", ".join(x["name"] for x in json.load(sys.stdin)))')
    printf 'Existing accounts were preserved; username(s): %s (use current password).\n' "$EXISTING_USERS"
fi
printf '%s\n' '============================================================'
printf '%s\n' 'If your provider firewall is enabled, allow TCP port 8765 there as well.'
