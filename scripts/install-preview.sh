#!/bin/sh
set -eu
# Keep generated Python bytecode out of the system-owned install tree.
export PYTHONDONTWRITEBYTECODE=1
[ "$(id -u)" -eq 0 ] || { echo 'Run as root' >&2; exit 1; }
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
# The Core can call this installer directly on a managed server. The
# top-level and signed update launchers already hold the same lock.
if [ "${AVATUN_UPDATE_LOCK_HELD:-0}" != 1 ]; then
    exec 9>>/run/lock/tunnelmgr-update.lock
    flock -n 9 || { echo 'Another AvaMesh install or update is already running.' >&2; exit 75; }
    export AVATUN_UPDATE_LOCK_HELD=1
fi
command -v sha256sum >/dev/null 2>&1 || { echo 'sha256sum is required to verify the Backhaul bundle.' >&2; exit 1; }
(cd "$ROOT/vendor/backhaul" && sha256sum --strict --check SHA256SUMS) || {
    echo 'Backhaul bundle checksum verification failed; installation was not started.' >&2
    exit 1
}

[ "${1:-}" = --commit-backhaul ] || sh "$ROOT/scripts/install-backpack.sh" verify
[ "${1:-}" = --commit-backhaul ] || sh "$ROOT/scripts/install-go-readonly.sh" verify

install_backhaul() {
    notice=/opt/tunnelmgr-backhaul-upgrade-skipped
    if [ "${AVATUN_KEEP_ACTIVE_BACKHAUL:-0}" = 1 ]; then
        touch "$notice"
        printf '%s\n' 'Backhaul upgrade skipped: operator requested preservation of the running Backhaul service.'
        return 0
    fi
    if [ "$(uname -m)" != x86_64 ]; then
        printf 'Backhaul TUN core is bundled for amd64; skipped on %s.\n' "$(uname -m)"
        return 0
    fi
    status=$(python3 "$ROOT/vendor/backhaul/scripts/backhaul-manager.py" install \
        --binary "$ROOT/vendor/backhaul/bin/backhaul" \
        --manifest "$ROOT/vendor/backhaul/SHA256SUMS" \
        --manifest-entry bin/backhaul --preserve-legacy) || return 1
    case "$status" in
        'Backhaul upgrade skipped:'*) touch "$notice" || return 1 ;;
        *) rm -f -- "$notice" || printf 'Could not clear the previous Backhaul upgrade notice.\n' >&2 || : ;;
    esac
    printf '%s\n' "$status" || :
}

# On a release update, the caller commits Backhaul after panel health passes.
if [ "${1:-}" = --commit-backhaul ]; then
    install_backhaul
    exit
fi

# Inspect the actual target again. Never let a flag or central response
# override this host's strict preflight.
ipsec_report=$(sh "$ROOT/scripts/check-strongswan-preflight.sh")
ipsec_mode=system
if printf '%s\n' "$ipsec_report" | grep -Fxq 'AVATUN_IPSEC_MODE=isolated-mmd'; then
    ipsec_mode=isolated-mmd
    printf 'AvaMesh panel-only update: preserving MMD, packages and existing VPN services.\n'
fi
if [ "${AVATUN_INSTALL_EXPECT_ISOLATED:-0}" = "1" ] && [ "$ipsec_mode" != isolated-mmd ]; then
    echo 'IPsec layout changed after the panel-only update was selected; no system packages or VPN services were changed.' >&2
    exit 78
fi
if [ "$ipsec_mode" = system ]; then
command -v apt-get >/dev/null 2>&1 || { echo 'apt-get is required to prepare this server.' >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
# Report processes using old libraries without restarting unrelated services.
export NEEDRESTART_MODE=l
apt_with_lock_retry() {
    APT_RETRY_WAITED=0
    APT_RETRY_LIMIT=${AVATUN_APT_LOCK_WAIT_SECONDS:-480}
    case "$APT_RETRY_LIMIT" in ''|*[!0-9]*) APT_RETRY_LIMIT=480 ;; esac
    while :; do
        APT_RETRY_OUTPUT=$(mktemp)
        if apt-get "$@" >"$APT_RETRY_OUTPUT" 2>&1; then
            cat "$APT_RETRY_OUTPUT"
            rm -f "$APT_RETRY_OUTPUT"
            return 0
        else
            APT_RETRY_STATUS=$?
        fi
        if ! grep -Eiq 'could not get lock|unable to (acquire|lock)|another process.*(using|held)|is held by process' "$APT_RETRY_OUTPUT"; then
            cat "$APT_RETRY_OUTPUT" >&2
            rm -f "$APT_RETRY_OUTPUT"
            return "$APT_RETRY_STATUS"
        fi
        cat "$APT_RETRY_OUTPUT" >&2
        rm -f "$APT_RETRY_OUTPUT"
        if [ "$APT_RETRY_WAITED" -ge "$APT_RETRY_LIMIT" ]; then
            echo "Timed out after ${APT_RETRY_LIMIT}s waiting for another apt/dpkg operation; no package process was stopped." >&2
            return "$APT_RETRY_STATUS"
        fi
        echo "Another apt/dpkg operation owns a package lock; retrying in 5s (${APT_RETRY_WAITED}/${APT_RETRY_LIMIT}s waited)." >&2
        sleep 5
        APT_RETRY_WAITED=$((APT_RETRY_WAITED + 5))
    done
}
# Offline packages use only their isolated signed local APT repository.
if [ "${AVAMESH_OFFLINE:-0}" = 1 ]; then
    [ -n "${APT_CONFIG:-}" ] && [ -f "$APT_CONFIG" ] || {
        echo 'Offline APT configuration missing; use the offline package launcher.' >&2; exit 1;
    }
    apt_with_lock_retry update
    if ! python3 -c 'import sys; sys.exit(sys.version_info < (3,11))' 2>/dev/null; then
        apt_with_lock_retry install -y python3
    fi
    python3 -c 'import sys; sys.version_info >= (3,11) or sys.exit("Python 3.11 or newer is required")'
else
# Fetch the GitHub CLI key before changing package state. On an existing panel,
# Python can fetch the key even when curl has been removed.
keyring=$(mktemp)
trap 'rm -f -- "$keyring"' EXIT
keyring_url=https://cli.github.com/packages/githubcli-archive-keyring.gpg
if command -v curl >/dev/null 2>&1; then
    curl --fail --location --silent --show-error "$keyring_url" -o "$keyring"
elif command -v python3 >/dev/null 2>&1; then
    python3 - "$keyring_url" "$keyring" <<'PY'
import shutil
import sys
import urllib.request

with urllib.request.urlopen(sys.argv[1], timeout=30) as source, open(sys.argv[2], 'wb') as target:
    shutil.copyfileobj(source, target)
PY
else
    echo 'curl or Python 3 is required to download the GitHub CLI signing key before preparing packages.' >&2
    exit 1
fi
apt_with_lock_retry update
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3,11))' 2>/dev/null; then
    apt_with_lock_retry install -y python3
fi
python3 -c 'import sys; sys.version_info >= (3,11) or sys.exit("avameshsystem requires Python 3.11 or newer; the configured apt repositories still provide Python %s.%s" % sys.version_info[:2])'
install -d -m 0755 /etc/apt/keyrings
install -m 0644 "$keyring" /etc/apt/keyrings/githubcli-archive-keyring.gpg
rm -f -- "$keyring"
trap - EXIT
printf 'deb [arch=%s signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main\n' "$(dpkg --print-architecture)" > /etc/apt/sources.list.d/github-cli.list

fi

mkdir -p /usr/local/bin
install -o root -g root -m 0755 "$ROOT/scripts/tunnelmgr" /usr/local/bin/tunnelmgr

# Keep small-memory servers installable. Do not resize, replace, or disable
# existing swap; only add this managed 512 MiB file when no swap is active.
if ! awk 'NR > 1 { found=1 } END { exit !found }' /proc/swaps; then
    SWAP_FILE=/swapfile.avatun
    if [ -e "$SWAP_FILE" ]; then
        if swapon "$SWAP_FILE" 2>/dev/null; then
            :
        else
            echo "Swap is inactive and $SWAP_FILE already exists; refusing to overwrite it." >&2
            exit 1
        fi
    else
        ROOT_FS=$(findmnt -n -o FSTYPE --target / 2>/dev/null || true)
        if [ "$ROOT_FS" = btrfs ]; then
            : > "$SWAP_FILE"
            chattr +C "$SWAP_FILE"
            if ! dd if=/dev/zero of="$SWAP_FILE" bs=1M count=512 conv=fsync status=none; then
                rm -f "$SWAP_FILE"
                echo 'Could not allocate the 512 MiB swap file.' >&2
                exit 1
            fi
        elif command -v fallocate >/dev/null 2>&1 && fallocate -l 512M "$SWAP_FILE"; then
            :
        else
            rm -f "$SWAP_FILE"
            if ! dd if=/dev/zero of="$SWAP_FILE" bs=1M count=512 conv=fsync status=none; then
                rm -f "$SWAP_FILE"
                echo 'Could not allocate the 512 MiB swap file.' >&2
                exit 1
            fi
        fi
        chmod 0600 "$SWAP_FILE"
        if ! mkswap "$SWAP_FILE" >/dev/null; then
            rm -f "$SWAP_FILE"
            echo 'Could not format the 512 MiB swap file.' >&2
            exit 1
        fi
        if ! swapon "$SWAP_FILE"; then
            rm -f "$SWAP_FILE"
            echo 'Could not activate the 512 MiB swap file.' >&2
            exit 1
        fi
    fi
    if ! awk '$1 == "/swapfile.avatun" && $3 == "swap" { found=1 } END { exit !found }' /etc/fstab; then
        printf '%s\n' '/swapfile.avatun none swap sw 0 0' >> /etc/fstab
    fi
    echo 'Activated persistent 512 MiB swap at /swapfile.avatun.'
else
    echo 'Active swap detected; leaving the existing swap configuration unchanged.'
fi

PACKAGES=""
if [ "$(uname -m)" = x86_64 ] && ! ldconfig -p | grep -Fq 'libpcap.so.0.8'; then
    # Debian 12 uses libpcap0.8; Debian 13/Ubuntu 24.04 may use the t64 name.
    if apt-cache show libpcap0.8t64 2>/dev/null | grep -q '^Package: libpcap0.8t64$'; then
        PACKAGES="$PACKAGES libpcap0.8t64"
    else
        PACKAGES="$PACKAGES libpcap0.8"
    fi
fi
BIRD_WAS_PRESENT=0
if command -v bird >/dev/null 2>&1; then BIRD_WAS_PRESENT=1; fi
command -v curl >/dev/null 2>&1 || PACKAGES="$PACKAGES curl"
command -v ip >/dev/null 2>&1 || PACKAGES="$PACKAGES iproute2"
command -v ping >/dev/null 2>&1 || PACKAGES="$PACKAGES iputils-ping"
command -v haproxy >/dev/null 2>&1 || PACKAGES="$PACKAGES haproxy"
command -v wg >/dev/null 2>&1 || PACKAGES="$PACKAGES wireguard-tools"
command -v nft >/dev/null 2>&1 || PACKAGES="$PACKAGES nftables"
command -v openvpn >/dev/null 2>&1 || PACKAGES="$PACKAGES openvpn"
command -v iperf3 >/dev/null 2>&1 || PACKAGES="$PACKAGES iperf3"
command -v swanctl >/dev/null 2>&1 || PACKAGES="$PACKAGES strongswan-swanctl"
command -v bird >/dev/null 2>&1 || PACKAGES="$PACKAGES bird2"
CHARON_SYSTEMD_STATUS=$(dpkg-query -W -f='${Status}' charon-systemd 2>/dev/null || true)
case "$CHARON_SYSTEMD_STATUS" in 'install ok installed') ;; *) PACKAGES="$PACKAGES charon-systemd" ;; esac
# IKEv2 operations use swanctl's plugin loader as well as charon-systemd.
# Minimal images otherwise emit missing ctr/ccm/curl plugin warnings on every
# initiate; these bundles also make the same algorithms available to charon.
for package in libstrongswan-extra-plugins libcharon-extra-plugins; do
    PACKAGE_STATUS=$(dpkg-query -W -f='${Status}' "$package" 2>/dev/null || true)
    case "$PACKAGE_STATUS" in 'install ok installed') ;; *) PACKAGES="$PACKAGES $package" ;; esac
done
command -v openssl >/dev/null 2>&1 || PACKAGES="$PACKAGES openssl"
command -v modprobe >/dev/null 2>&1 || PACKAGES="$PACKAGES kmod"
command -v qrencode >/dev/null 2>&1 || PACKAGES="$PACKAGES qrencode"
command -v ssh-keygen >/dev/null 2>&1 || PACKAGES="$PACKAGES openssh-client"
PYTHON_CRYPTO_STATUS=$(dpkg-query -W -f='${Status}' python3-cryptography 2>/dev/null || true)
case "$PYTHON_CRYPTO_STATUS" in 'install ok installed') ;; *) PACKAGES="$PACKAGES python3-cryptography" ;; esac
if [ -n "$PACKAGES" ] || [ -s "$ROOT/runtime/slave-package-lock.json" ]; then
    command -v apt-get >/dev/null 2>&1 || { echo 'HAProxy, WireGuard, OpenVPN and OpenConnect require a Debian/Ubuntu package manager' >&2; exit 1; }
    apt_with_lock_retry update
    if [ -s "$ROOT/runtime/slave-package-lock.json" ]; then
        python3 "$ROOT/scripts/sync-dependencies.py" "$ROOT/runtime/slave-package-lock.json"
    fi
    if [ -n "$PACKAGES" ]; then apt_with_lock_retry install -y $PACKAGES; fi
fi
sh "$ROOT/scripts/install-backpack.sh" probe
# Verify actual executable readiness before enabling managed services.
# Do not call these checks or install their packages for panel-only MMD updates.
if ! /usr/bin/python3 -c 'import cryptography.fernet' ||
   ! /usr/bin/wg --version >/dev/null 2>&1 ||
   ! /usr/bin/ping -V >/dev/null 2>&1 ||
   ! [ -x /usr/sbin/birdc ]; then
    echo 'Core prerequisites missing or unusable: check python3-cryptography, wireguard-tools, iputils-ping and bird2.' >&2
    exit 1
fi
if ! /usr/sbin/bird -p -c /dev/stdin <<'BIRD_CONFIG'
router id 127.0.0.1;
protocol device core_dependency_check { scan time 5; }
BIRD_CONFIG
then
    echo 'BIRD 2 could not parse a minimal configuration; check its package and runtime libraries.' >&2
    exit 1
fi
if [ "$BIRD_WAS_PRESENT" -eq 0 ] && systemctl list-unit-files --no-legend 2>/dev/null | awk '$1 == "bird.service" { found=1 } END { exit !found }'; then
    # BIRD was just installed for the isolated avameshsystem instance. Its package
    # unit must stay off so it cannot bind TCP/179 beside our own service.
    systemctl disable --now bird.service >/dev/null 2>&1 || {
        echo 'Could not disable the newly installed default BIRD unit; refusing to leave two routing daemons competing.' >&2
        exit 1
    }
fi

# Re-check after dependencies: their installation (or a simultaneous external
# administrator) may have changed the IKE socket/service layout meanwhile.
ipsec_report=$(sh "$ROOT/scripts/check-strongswan-preflight.sh")
if printf '%s\n' "$ipsec_report" | grep -Fxq 'AVATUN_IPSEC_MODE=isolated-mmd'; then
    echo 'IPsec mode changed during installation; the system strongSwan service was not touched.' >&2
    exit 78
fi
if systemctl list-unit-files --no-legend 2>/dev/null | awk '$1 == "strongswan.service" { found=1 } END { exit !found }'; then
    # enable --now starts an inactive unit without restarting a running one.
    systemctl enable --now strongswan.service
    swanctl_ready=0
    for attempt in $(seq 1 20); do
        if /usr/sbin/swanctl --version --daemon >/dev/null 2>&1; then swanctl_ready=1; break; fi
        sleep 0.5
    done
    [ "$swanctl_ready" -eq 1 ] || { echo 'StrongSwan VICI socket is unavailable; the service was not restarted automatically.' >&2; exit 1; }
else
    echo 'charon-systemd did not provide strongswan.service; swanctl/VICI IPsec cannot be enabled.' >&2
    exit 1
fi

# Preload and persist kernel modules used by the tunnel types exposed in the
# panel. Only record modules supported by the running kernel; kernels may build
# features in or ship them as loadable modules.
install -d -o root -g root -m 0755 /etc/modules-load.d
modules_file=/etc/modules-load.d/avatun-tunnels.conf
: > "$modules_file"
for module in tun wireguard ip_gre ipip geneve vxlan sit fou l2tp_core l2tp_eth l2tp_ip xfrm_interface xfrm_user esp4 esp6 xfrm4_tunnel xfrm6_tunnel; do
    if modprobe --dry-run "$module" >/dev/null 2>&1; then
        printf '%s\n' "$module" >> "$modules_file"
        if ! modprobe "$module" >/dev/null 2>&1; then
            echo "Warning: kernel module $module could not be loaded now; it will be retried when its tunnel starts." >&2
        fi
    else
        echo "Warning: kernel module $module is unavailable for $(uname -r); related tunnel types may not start." >&2
    fi
done
chmod 0644 "$modules_file"
fi # end of system dependency and service provisioning
getent passwd tunnelmgr >/dev/null 2>&1 || useradd --system --home-dir /var/lib/tunnelmgr --create-home --shell /usr/sbin/nologin tunnelmgr
# Explicit ancestors must remain traversable even if the verified launcher inherited umask 077.
install -d -o root -g root -m 0755 /opt/tunnelmgr /opt/tunnelmgr/vendor /opt/tunnelmgr/tunnelmgr /opt/tunnelmgr/web /etc/systemd/system
install -d -o root -g root -m 0755 /opt/tunnelmgr/web/assets
install -d -o root -g root -m 0755 /opt/tunnelmgr/packaging/systemd /opt/tunnelmgr/packaging /opt/tunnelmgr/packaging/tmpfiles.d
install -o root -g root -m 0644 "$ROOT/packaging/avaTUN-release-allowed-signers" /opt/tunnelmgr/packaging/avaTUN-release-allowed-signers
install -o root -g root -m 0644 "$ROOT/tunnelmgr/tunnelctl.py" /opt/tunnelmgr/tunnelmgr/tunnelctl.py
install -o root -g root -m 0644 \
    "$ROOT/tunnelmgr/ai_access.py" "$ROOT/tunnelmgr/panel_assistant.py" \
    "$ROOT/tunnelmgr/panel_assistant_outbound.py" "$ROOT/tunnelmgr/panel_assistant_tunnels.py" /opt/tunnelmgr/tunnelmgr/
install -o root -g root -m 0644 \
    "$ROOT/tunnelmgr/credential_store.py" /opt/tunnelmgr/tunnelmgr/
# Remove retired code left by in-place upgrades; do not touch stored state.
for retired in ava_adjustments ava_billing ava_external ava_mmd ava_mmd_billing     ava_mmd_provider ava_mmd_renewal_apply ava_mmd_renewal_terms     ava_mmd_representative ava_service ava_subscriptions ava_topups ava_wallet; do
    rm -f "/opt/tunnelmgr/tunnelmgr/$retired.py"
done
install -o root -g root -m 0644 "$ROOT/tunnelmgr/mesh_self_route.py" /opt/tunnelmgr/tunnelmgr/mesh_self_route.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/server_cleanup.py" /opt/tunnelmgr/tunnelmgr/server_cleanup.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/ssh_fallback.py" /opt/tunnelmgr/tunnelmgr/ssh_fallback.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/telegram_bot.py" /opt/tunnelmgr/tunnelmgr/telegram_bot.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/telegram_miniapp.py" /opt/tunnelmgr/tunnelmgr/telegram_miniapp.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/telegram_console.py" /opt/tunnelmgr/tunnelmgr/telegram_console.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/telegram_ui.py" /opt/tunnelmgr/tunnelmgr/telegram_ui.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/telegram_resources.py" /opt/tunnelmgr/tunnelmgr/telegram_resources.py
install -o root -g root -m 0644 "$ROOT/packaging/systemd/avatun-telegram.service" /etc/systemd/system/avatun-telegram.service
install -d -o root -g tunnelmgr -m 0750 /etc/avatun
install -o root -g root -m 0644 "$ROOT/tunnelmgr/openconnect_runner.py" /opt/tunnelmgr/tunnelmgr/openconnect_runner.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/topology.py" /opt/tunnelmgr/tunnelmgr/topology.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/mesh_routing.py" "$ROOT/tunnelmgr/mesh_underlay.py" /opt/tunnelmgr/tunnelmgr/
install -o root -g root -m 0644 \
    "$ROOT/tunnelmgr/mesh_identity.py" "$ROOT/tunnelmgr/mesh_removal.py" "$ROOT/tunnelmgr/mesh_panel.py" \
    "$ROOT/tunnelmgr/mesh_wg_consent.py" "$ROOT/tunnelmgr/mesh_wg_enrollment.py" \
    "$ROOT/tunnelmgr/mesh_wg_address_state.py" "$ROOT/tunnelmgr/mesh_wg_addresses.py" \
    "$ROOT/tunnelmgr/mesh_wg_apply.py" "$ROOT/tunnelmgr/mesh_wg_cold_boot.py" \
    "$ROOT/tunnelmgr/mesh_wg_legacy_switch.py" "$ROOT/tunnelmgr/mesh_wg_link.py" \
    "$ROOT/tunnelmgr/mesh_wg_migration.py" "$ROOT/tunnelmgr/mesh_wg_plan.py" \
    "$ROOT/tunnelmgr/mesh_wg_profile.py" "$ROOT/tunnelmgr/mesh_wg_reconcile.py" \
    "$ROOT/tunnelmgr/mesh_wg_retirement.py" "$ROOT/tunnelmgr/mesh_wg_route_host.py" \
    "$ROOT/tunnelmgr/mesh_wg_route_manager.py" "$ROOT/tunnelmgr/mesh_wg_route_profile.py" "$ROOT/tunnelmgr/mesh_wg_route_guard.py" \
    "$ROOT/tunnelmgr/mesh_wg_route_stage.py" "$ROOT/tunnelmgr/mesh_wg_routes.py" \
    "$ROOT/tunnelmgr/mesh_wg_static_apply.py" "$ROOT/tunnelmgr/mesh_wg_underlay.py" \
    /opt/tunnelmgr/tunnelmgr/
install -o root -g root -m 0644 "$ROOT/tunnelmgr/backpack_catalog.py" "$ROOT/tunnelmgr/backpack_pair.py" "$ROOT/tunnelmgr/backpack_manager.py" /opt/tunnelmgr/tunnelmgr/
sh "$ROOT/scripts/install-backpack.sh" install
install -o root -g root -m 0644 "$ROOT/tunnelmgr/pango_engine.py" "$ROOT/tunnelmgr/pango_manager.py" /opt/tunnelmgr/tunnelmgr/
install -o root -g root -m 0644 "$ROOT/tunnelmgr/mesh_ipsec.py" "$ROOT/tunnelmgr/mesh_bgp.py" "$ROOT/tunnelmgr/mesh_backend.py" "$ROOT/tunnelmgr/mesh_failover.py" "$ROOT/tunnelmgr/mesh_runtime.py" "$ROOT/tunnelmgr/mesh_inventory.py" "$ROOT/tunnelmgr/mesh_cleanup.py" "$ROOT/tunnelmgr/mesh_status.py" "$ROOT/tunnelmgr/mesh_operation.py" "$ROOT/tunnelmgr/mesh_apply_job.py" "$ROOT/tunnelmgr/mesh_diagnostics.py" "$ROOT/tunnelmgr/mesh_version.py" "$ROOT/tunnelmgr/mesh_systemd.py" "$ROOT/tunnelmgr/forward_mesh.py" /opt/tunnelmgr/tunnelmgr/
install -o root -g root -m 0644 "$ROOT/tunnelmgr/tunnel_lifecycle.py" /opt/tunnelmgr/tunnelmgr/tunnel_lifecycle.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/privd.py" /opt/tunnelmgr/tunnelmgr/privd.py
install -o root -g root -m 0644 "$ROOT/tunnelmgr/haproxy_stats.py" /opt/tunnelmgr/tunnelmgr/haproxy_stats.py
if [ "$ipsec_mode" = system ] && [ -f "$ROOT/runtime/haproxy-stats.json" ]; then
    install -d -o root -g root -m 0755 /etc/avatun
    install -o root -g root -m 0600 "$ROOT/runtime/haproxy-stats.json" /etc/avatun/haproxy-stats.json
fi
install -D -o root -g root -m 0644 "$ROOT/packaging/tmpfiles.d/avamesh-ike.conf" /usr/lib/tmpfiles.d/avamesh-ike.conf
install -D -o root -g root -m 0644 "$ROOT/packaging/tmpfiles.d/avamesh-ike.conf" /opt/tunnelmgr/packaging/tmpfiles.d/avamesh-ike.conf
systemd-tmpfiles --create /usr/lib/tmpfiles.d/avamesh-ike.conf
install -o root -g root -m 0644 "$ROOT/packaging/systemd/tunnelmgr-privd.service" /etc/systemd/system/tunnelmgr-privd.service
if [ "${AVATUN_UPDATER_BOOTSTRAP:-0}" = "1" ]; then
    install -o root -g root -m 0644 "$ROOT/packaging/systemd/tunnelmgr-github-update-check.service" /etc/systemd/system/
else
    install -o root -g root -m 0644 "$ROOT/packaging/systemd/tunnelmgr-github-update.service" /etc/systemd/system/
    install -o root -g root -m 0644 "$ROOT/packaging/systemd/tunnelmgr-github-update-check.service" /etc/systemd/system/
fi
install -o root -g root -m 0644 "$ROOT/packaging/systemd/tunnelmgr-github-update-check.timer" /etc/systemd/system/
install -o root -g root -m 0644 "$ROOT"/packaging/systemd/*.service /opt/tunnelmgr/packaging/systemd/
install -o root -g root -m 0644 "$ROOT"/packaging/systemd/*.timer /opt/tunnelmgr/packaging/systemd/
install -o root -g root -m 0644 "$ROOT/web/index.html" /opt/tunnelmgr/web/index.html
install -o root -g root -m 0644 "$ROOT/web/telegram-miniapp.html" /opt/tunnelmgr/web/telegram-miniapp.html
install -o root -g root -m 0644 "$ROOT/web/assets/"* /opt/tunnelmgr/web/assets/
install -o root -g root -m 0644 "$ROOT/packaging/systemd/tunnelmgr.service" /etc/systemd/system/tunnelmgr.service
install -o root -g root -m 0644 "$ROOT/packaging/systemd/avatun-panel-tls.service" /etc/systemd/system/avatun-panel-tls.service
install -d -o tunnelmgr -g tunnelmgr -m 0700 /var/lib/tunnelmgr
install -d -o root -g tunnelmgr -m 0750 /etc/tunnelmgr/panel-tls
if [ ! -s /etc/tunnelmgr/panel-tls/fullchain.pem ] || [ ! -s /etc/tunnelmgr/panel-tls/privkey.pem ]; then
    openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
        -keyout /etc/tunnelmgr/panel-tls/privkey.pem \
        -out /etc/tunnelmgr/panel-tls/fullchain.pem \
        -subj '/CN=avameshsystem panel' \
        -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' >/dev/null 2>&1
    chown root:tunnelmgr /etc/tunnelmgr/panel-tls/privkey.pem /etc/tunnelmgr/panel-tls/fullchain.pem
    chmod 0640 /etc/tunnelmgr/panel-tls/privkey.pem /etc/tunnelmgr/panel-tls/fullchain.pem
fi
# The API process reads only the TLS redirect metadata from this private state
# directory. Keep the file group-readable by tunnelmgr so HTTP redirects work.
if [ -f /var/lib/tunnelmgr/panel-tls-status.json ]; then
    chown root:tunnelmgr /var/lib/tunnelmgr/panel-tls-status.json
    chmod 0640 /var/lib/tunnelmgr/panel-tls-status.json
fi
install -d -o root -g root -m 0700 /etc/tunnelmgr/network
# Paths listed in tunnelmgr-privd.service ReadWritePaths must exist before systemd starts it.
if [ ! -L /etc/backhaul ]; then
    mkdir -p /etc/backhaul
fi
mkdir -p /var/lib/backhaul-manager
install -d -o root -g root -m 0755 /etc/pengutunnel/avatun /var/lib/tunnelmgr/pango
if [ "$ipsec_mode" = system ]; then install -d -o root -g root -m 0755 /etc/swanctl/conf.d; fi
install -d -o root -g root -m 0755 /var/lib/letsencrypt /var/log/letsencrypt /var/cache/letsencrypt /etc/tunnelmgr/mesh
install -m 0644 "$ROOT/tunnelmgr/network.py" /opt/tunnelmgr/tunnelmgr/
install -o root -g root -m 0644 "$ROOT/tunnelmgr/native_readonly.py" /opt/tunnelmgr/tunnelmgr/
sh "$ROOT/scripts/install-go-readonly.sh" install
install -o root -g root -m 0644 "$ROOT/tunnelmgr/ike_runtime.py" "$ROOT/tunnelmgr/ike_port_allocation.py" /opt/tunnelmgr/tunnelmgr/
install -m 0644 "$ROOT/tunnelmgr/xray_profiles.py" "$ROOT/tunnelmgr/xray_runtime.py" /opt/tunnelmgr/tunnelmgr/
install -m 0755 "$ROOT/tunnelmgr/socks5_connect.py" /opt/tunnelmgr/tunnelmgr/socks5_connect.py
install -d -o root -g root -m 0755 /opt/tunnelmgr/scripts
install -m 0755 "$ROOT/scripts/install-xray-core.py" /opt/tunnelmgr/scripts/install-xray-core.py
install -d -o root -g root -m 0755 /opt/tunnelmgr/bin
if [ "$ipsec_mode" = system ]; then python3 /opt/tunnelmgr/scripts/install-xray-core.py "$ROOT/runtime"; fi
install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-xray.service" /etc/systemd/system/tunnelmgr-xray.service
install -d -o tunnelmgr -g tunnelmgr -m 0700 /var/lib/tunnelmgr/xray /var/lib/tunnelmgr/proxy-lines
install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-network@.service" /etc/systemd/system/
install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-mesh-routing.service" /etc/systemd/system/
# Make cold recovery available to future explicitly consented, fresh Mesh
# builds. This marker alone neither enables Mesh nor arms a boot lease.
python3 - <<'PYBOOT'
import os,stat
from pathlib import Path
parent=Path('/etc/tunnelmgr')
info=parent.lstat()
if not stat.S_ISDIR(info.st_mode) or info.st_uid!=0 or info.st_mode&0o022:
    raise SystemExit('Unsafe Mesh recovery marker directory')
gate=parent/'mesh-wireguard-cold-recovery-experimental'
try:
    fd=os.open(gate,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
except FileExistsError:
    info=gate.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid!=0 or info.st_mode&0o022:
        raise SystemExit('Unsafe existing Mesh recovery marker')
else:
    os.close(fd)
PYBOOT
install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-mesh-wireguard-recovery.service" /etc/systemd/system/
install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-mesh-wireguard-guard.service" "$ROOT/packaging/systemd/tunnelmgr-mesh-wireguard-guard.timer" /etc/systemd/system/
install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-openvpn@.service" /etc/systemd/system/
install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-ocserv@.service" "$ROOT/packaging/systemd/tunnelmgr-openconnect@.service" /etc/systemd/system/
install -d -o root -g root -m 0700 /etc/tunnelmgr/openvpn
install -d -o root -g root -m 0700 /etc/tunnelmgr/openconnect
install -d -m 0700 /etc/tunnelmgr/mesh
install -d -m 0755 /opt/tunnelmgr/scripts
install -m 0755 "$ROOT/scripts/mesh-worker.py" "$ROOT/scripts/mesh-deploy.py" "$ROOT/scripts/github-update.py" "$ROOT/scripts/sync-dependencies.py" "$ROOT/scripts/install-preview.sh" "$ROOT/scripts/install-backpack.sh" "$ROOT/scripts/install-go-readonly.sh" "$ROOT/scripts/update-release.sh" "$ROOT/scripts/github-update-bootstrap.sh" "$ROOT/scripts/check-strongswan-preflight.sh" "$ROOT/scripts/tunnelmgr" "$ROOT/scripts/retention.py" "$ROOT/scripts/install-log-retention.sh" /opt/tunnelmgr/scripts/
# Keep both native architectures available for the central-to-managed installer.
install -d -o root -g root -m 0755 /opt/tunnelmgr/vendor/avamesh-readonly
for go_file in SHA256SUMS avamesh-readonly-linux-amd64 avamesh-readonly-linux-arm64; do
    install -o root -g root -m 0644 "$ROOT/vendor/avamesh-readonly/$go_file" "/opt/tunnelmgr/vendor/avamesh-readonly/$go_file"
done
# Keep the distribution copy separate from the old bundle a service may execute.
install -d -o root -g root -m 0755 /opt/tunnelmgr/vendor/backhaul-release /opt/tunnelmgr/vendor/backhaul-release/bin /opt/tunnelmgr/vendor/backhaul-release/scripts
install -o root -g root -m 0644 "$ROOT/vendor/backhaul/bin/backhaul" /opt/tunnelmgr/vendor/backhaul-release/bin/backhaul
install -o root -g root -m 0755 "$ROOT/vendor/backhaul/scripts/backhaul-manager.py" /opt/tunnelmgr/vendor/backhaul-release/scripts/backhaul-manager.py
install -o root -g root -m 0644 "$ROOT/vendor/backhaul/SHA256SUMS" "$ROOT/vendor/backhaul/LICENSE" "$ROOT/vendor/backhaul/README.md" "$ROOT/vendor/backhaul/THIRD_PARTY.txt" /opt/tunnelmgr/vendor/backhaul-release/
if [ "$(uname -m)" = x86_64 ]; then
    install -d -o root -g root -m 0755 /opt/tunnelmgr/vendor/pango /opt/tunnelmgr/vendor/pango/bin
    pango_target=/opt/tunnelmgr/vendor/pango/bin/pangutunnel
    [ ! -L "$pango_target" ] || exit 1
    if ! cmp -s "$ROOT/vendor/pango/bin/pangutunnel" "$pango_target" || [ "$(stat -c '%u:%g:%a' "$pango_target" 2>/dev/null || :)" != "0:0:755" ]; then
        pango_temp=$(mktemp "$pango_target.XXXXXXXX")
        trap 'rm -f -- "$pango_temp"' EXIT
        install -o root -g root -m 0755 "$ROOT/vendor/pango/bin/pangutunnel" "$pango_temp"
        mv -fT -- "$pango_temp" "$pango_target"
        trap - EXIT
    fi
    install -o root -g root -m 0644 "$ROOT/vendor/pango/SHA256SUMS" "$ROOT/vendor/pango/README.md" /opt/tunnelmgr/vendor/pango/
else
    echo "PenguTunnel 6.2.1 is Linux amd64 only; Pango creation will be unavailable on $(uname -m)."
fi

install -m 0644 "$ROOT/tunnelmgr/apply_profile.py" /opt/tunnelmgr/tunnelmgr/
install -m 0644 "$ROOT/tunnelmgr/forward_algorithms.py" /opt/tunnelmgr/tunnelmgr/
install -m 0644 "$ROOT/packaging/systemd/tunnelmgr-mesh@.service" /etc/systemd/system/
install -m 0644 "$ROOT/tunnelmgr/profiles.py" /opt/tunnelmgr/tunnelmgr/
install -m 0644 "$ROOT/tunnelmgr/tls_manager.py" /opt/tunnelmgr/tunnelmgr/tls_manager.py
PYTHONPATH=/opt/tunnelmgr/tunnelmgr python3 -c 'import pango_manager, backpack_catalog, backpack_pair, backpack_manager, privd'
PYTHONPATH=/opt/tunnelmgr/tunnelmgr python3 - <<'PY'
from pathlib import Path
from mesh_systemd import migrate_routes_unit_dropin
migrate_routes_unit_dropin(
    Path('/etc/systemd/system/tunnelmgr-network@rmesh-routes.service.d/mesh.conf'))
PY
systemctl daemon-reload
# An armed lease is required by the guard itself; installing/enabling the
# timer never arms an unconfigured Mesh or alters a tunnel.
systemctl enable tunnelmgr-mesh-wireguard-guard.timer
if [ "${AVATUN_INSTALL_DEFER_START:-0}" = "1" ]; then
    systemctl enable tunnelmgr-privd.service tunnelmgr.service tunnelmgr-github-update-check.timer
    systemctl start tunnelmgr-github-update-check.timer
else
    systemctl enable --now tunnelmgr-privd.service tunnelmgr.service tunnelmgr-github-update-check.timer
    systemctl start tunnelmgr-mesh-wireguard-guard.timer
fi

# Never take over an existing HAProxy configuration blindly. Validate the
# complete primary config before starting/reloading the service. An invalid
# pre-existing HAProxy config must not block the panel update or be rewritten.
if [ "$ipsec_mode" = isolated-mmd ]; then
    : # Keep the existing HAProxy, firewall and compiled runtime untouched.
elif command -v haproxy >/dev/null 2>&1 && [ -r /etc/haproxy/haproxy.cfg ]; then
    python3 -c "import sys;sys.path.insert(0,'/opt/tunnelmgr/tunnelmgr');from privd import haproxy_apply;haproxy_apply({'action':'ensure-stats'})"
    if command -v ufw >/dev/null 2>&1 && ufw status | grep -q '^Status: active'; then
        ufw allow 18404/tcp
    fi
    if haproxy -c -f /etc/haproxy/haproxy.cfg; then
        systemctl enable haproxy.service
        if systemctl is-active --quiet haproxy.service; then
            systemctl reload haproxy.service
        else
            systemctl start haproxy.service
        fi
    else
        echo 'WARNING: Existing HAProxy configuration is invalid; leaving haproxy.service untouched. Fix its config and run: haproxy -c -f /etc/haproxy/haproxy.cfg' >&2
    fi
else
    echo 'WARNING: HAProxy config is missing; leaving haproxy.service untouched.' >&2
fi
if [ "${AVATUN_INSTALL_DEFER_START:-0}" != "1" ]; then
    systemctl restart tunnelmgr-privd.service tunnelmgr.service
    if [ -f /etc/avatun/telegram.json ] && systemctl is-enabled --quiet avatun-telegram.service; then
        systemctl restart avatun-telegram.service
    fi
    systemctl --no-pager status tunnelmgr.service
    if [ "$ipsec_mode" = system ]; then
        sh "$ROOT/scripts/install-log-retention.sh" || echo 'Warning: log retention could not be configured.' >&2
    fi
fi
if [ "$ipsec_mode" = system ] && [ "${AVATUN_INSTALL_DEFER_BACKHAUL:-0}" != "1" ]; then
    install_backhaul
fi

cat <<'MESH'
Optional WireGuard Mesh (experimental). Installation leaves consent unchanged.
Use Create Mesh in the HTTPS admin panel to verify independent fingerprints,
review permissions and check private tunnel paths before confirming Apply. Active legacy Mesh requires separate migration.
MESH
