#!/bin/sh
# Read-only. Never start, stop, disable, install, or edit an existing IPsec stack.
set -eu
blocked() { printf 'AVATUN_IPSEC_CONFLICT: %s\n' "$1" >&2; exit 78; }

guard_ipsec_layout() {
    # Root is nonempty only in the isolated test fixture below this project's tests.
    prefix=$1
    base=$prefix/usr/lib/ipsec
    for p in "$base" "$base/plugins" "$base"/lib*.so* "$base"/plugins/*.so*; do
        [ -L "$p" ] || continue
        target=$(readlink -f -- "$p" 2>/dev/null) || blocked "$p is a broken library link; inspect the existing strongSwan installation."
        [ -e "$target" ] || blocked "$p points to missing IPsec libraries ($target)."
        case "$target" in
            "$base"|"$base"/*) ;;
            *) blocked "$p points outside the system IPsec directory ($target). Keep the existing VPN files unchanged and separate the two installations first." ;;
        esac
    done
}

guard_ipsec_services() {
    if systemctl is-active --quiet strongswan-starter.service ||
       systemctl is-enabled --quiet strongswan-starter.service; then
        blocked "strongswan-starter is active or enabled. Leave that VPN running and migrate it explicitly before using the managed charon-systemd service."
    fi
    if ! command -v ss >/dev/null 2>&1; then
        # A fresh minimal host may not have iproute2 yet. The installer repeats
        # the check after dependencies are installed and before enabling IPsec.
        return 0
    fi
    listeners=$(ss -H -lunp '( sport = :500 or sport = :4500 )') ||
        blocked "Unable to verify ownership of IKE UDP ports 500 and 4500."
    if [ -n "$listeners" ]; then
        # Do not rely on the process name alone (it can be truncated).
        pids=$(printf '%s\n' "$listeners" | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u)
        [ -n "$pids" ] || blocked "IKE UDP ports 500/4500 are occupied by an unknown service."
        native=$(systemctl show strongswan.service -p MainPID --value 2>/dev/null) ||
            blocked "Unable to verify the running strongSwan unit."
        # Require each listener to expose ownership, including shared-port cases.
        if printf '%s\n' "$listeners" | grep -qvE 'pid=[0-9]+'; then
            blocked "An IKE UDP socket has no verifiable service owner."
        fi
        for pid in $pids; do
            [ "$pid" = "$native" ] || blocked "Another process is using IKE UDP port 500 or 4500; its service was not stopped."
            exe=$(readlink -f "/proc/$pid/exe" 2>/dev/null) ||
                blocked "Unable to verify the executable using IKE UDP ports."
            case "$exe" in /usr/sbin/charon-systemd|/usr/lib/ipsec/charon-systemd) ;; *)
                blocked "IKE ports belong to a non-standard strongSwan executable ($exe)."
            esac
        done
    fi
}

guard_ipsec_layout ''
guard_ipsec_services
printf 'AVATUN_IPSEC_PREFLIGHT_OK\n'
