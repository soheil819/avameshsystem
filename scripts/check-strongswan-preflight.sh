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

# Panel updates and new IKEv2 tunnels are separate decisions. The exact
# known external layout is eligible for panel-only updates on existing nodes,
# even when there is no separate AvaMesh engine yet.
known_mmd_panel() {
    prefix=${1:-}
    base=$prefix/usr/lib/ipsec
    target=$prefix/usr/libexec/vpn-ui-strongswan/lib/ipsec
    panel=$prefix/opt/tunnelmgr/tunnelmgr/tunnelctl.py
    [ -f "$panel" ] && [ -s "$panel" ] && [ -L "$base" ] && [ -d "$target" ] || return 1
    for owned in "$prefix/opt/tunnelmgr" "$prefix/opt/tunnelmgr/tunnelmgr" "$panel"; do
        [ ! -L "$owned" ] || return 1
        [ "$(stat -c %u -- "$owned")" = 0 ] || return 1
    done
    [ "$(readlink -f -- "$base")" = "$target" ]
}

isolated_mmd_ready() {
    prefix=${1:-}
    target=$prefix/usr/libexec/vpn-ui-strongswan/lib/ipsec
    bundle=$prefix/opt/avamesh-ipsec-isolated
    known_mmd_panel "$prefix" || return 1
    # Paths and executables must be real and writable only by root.
    python3 - "$bundle" <<'PYTHON' || return 1
import os, stat, sys
from pathlib import Path
root = Path(sys.argv[1])
for path, directory in [(Path('/opt') if root.parent==Path('/opt') else root.parent, True),
    *[(root / name, True) for name in ('', 'image', 'image/usr', 'image/usr/sbin',
                                            'image/usr/lib', 'image/usr/lib/ipsec', 'image/usr/lib/ipsec/plugins')],
    *[(root / 'image/usr/sbin' / name, False) for name in ('charon-systemd', 'swanctl')]]:
    try: mode = path.lstat()
    except OSError: raise SystemExit(1)
    if mode.st_uid != 0 or mode.st_mode & 0o022 or not (
            stat.S_ISDIR(mode.st_mode) if directory else stat.S_ISREG(mode.st_mode)):
        raise SystemExit(1)
lib = root / 'image/usr/lib/ipsec'
for file in lib.rglob('*.so*'):
    try:
        # A relative distro symlink is fine; it must stay in the private tree.
        actual = file.resolve(strict=True)
        mode = actual.stat()
        if not actual.is_relative_to(lib) or mode.st_uid != 0 or mode.st_mode & 0o022:
            raise SystemExit(1)
    except OSError:
        raise SystemExit(1)
if not all((lib / 'plugins' / f'libstrongswan-{plugin}.so').is_file()
           for plugin in ('socket-default', 'kernel-netlink', 'vici')):
    raise SystemExit(1)
PYTHON
    # Offline swanctl startup in a private mount namespace: no daemon
    # start, VICI access, package operation, or public socket binding.
    result=$(timeout 8 unshare --mount --propagation private /bin/sh -eu -c '
        mount --bind "$1" "$2"
        mount -o remount,bind,ro "$2"
        config=$(mktemp)
        cleanup() { rm -f -- "$config"; }; trap cleanup EXIT
        printf "swanctl { load = }\n" >"$config"
        STRONGSWAN_CONF="$config" "$3" --help
    ' sh "$bundle/image/usr/lib/ipsec" "$target" "$bundle/image/usr/sbin/swanctl" 2>/dev/null) || return 1
    case "$result" in *strongSwan*) return 0 ;; *) return 1 ;; esac
}

if [ "${1:-}" = --runtime-check ]; then
    if isolated_mmd_ready ''; then
        printf 'AVATUN_IPSEC_RUNTIME=ready\n'
    else
        printf 'AVATUN_IPSEC_RUNTIME=unavailable\n' >&2
        exit 78
    fi
elif [ "$#" -ne 0 ]; then
    exit 2
elif reason=$( ( guard_ipsec_layout ''; guard_ipsec_services ) 2>&1 ); then
    printf 'AVATUN_IPSEC_PREFLIGHT_OK\n'
elif known_mmd_panel ''; then
    printf 'AVATUN_IPSEC_PREFLIGHT_OK\nAVATUN_IPSEC_MODE=isolated-mmd\n'
    if isolated_mmd_ready ''; then
        printf 'AVATUN_IPSEC_RUNTIME=ready\n'
    else
        printf 'AVATUN_IPSEC_RUNTIME=unavailable\n'
    fi
else
    printf '%s\n' "$reason" >&2
    exit 78
fi
