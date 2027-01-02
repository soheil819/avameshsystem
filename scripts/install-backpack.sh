#!/bin/sh
# Install only AvaMesh-owned BackPack files. Never start tunnels or touch other VPNs.
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
src="$ROOT/vendor/backpack"
destination=/opt/tunnelmgr/vendor/backpack
files='bin/backpack helpers/sing-box/v1.14.2-amd64/sing-box helpers/naive/v154.0.8037.49-5-amd64/naive helpers/xray/v26.3.27-amd64/xray licenses/BackPack.txt licenses/sing-box.txt licenses/NaiveProxy.txt licenses/Xray.txt'
action=${1:-install}
case "$action" in verify|install|probe) ;; *) exit 2 ;; esac
for module in backpack_catalog backpack_pair backpack_manager; do
    test -s "$ROOT/tunnelmgr/$module.py" || { echo "BackPack panel module missing: $module.py" >&2; exit 1; }
done
case "$(uname -m)" in x86_64) ;; *) echo 'BackPack runtime is bundled for Linux amd64 only.'; exit 0 ;; esac
for f in $files; do
    test -s "$src/$f" || { echo "BackPack runtime bundle is incomplete: $f" >&2; exit 1; }
done
(
    cd -- "$src"
    # Accept only the exact expected artifact list, in the order above.
    expected=$(printf '%s\n' $files)
    actual=$(awk 'NF!=2 || length($1)!=64 || $1 !~ /^[a-f0-9]+$/ {exit 1} {print $2}' SHA256SUMS)
    test "$actual" = "$expected"
    sha256sum --strict --check --quiet SHA256SUMS
) || { echo 'BackPack runtime checksum verification failed.' >&2; exit 1; }

if [ "$action" = probe ]; then
    version=$("$src/bin/backpack" -v) || { echo "BackPack runtime could not start; check libpcap." >&2; exit 1; }
    [ "$(printf '%s\n' "$version" | head -n 1)" = v2.1.0 ] || { echo "Unexpected BackPack runtime version." >&2; exit 1; }
    # Help may return nonzero; the flag is required to distinguish the patched build.
    h=$("$src/bin/backpack" tun-overlay -h 2>&1 || :)
    printf '%s\n' "$h" | grep -q -- '-peer-name'
    "$src/helpers/sing-box/v1.14.2-amd64/sing-box" version | grep -Fq 'version 1.14.2'
    "$src/helpers/naive/v154.0.8037.49-5-amd64/naive" --version | grep -Fq '154.0.8037.49'
    "$src/helpers/xray/v26.3.27-amd64/xray" version | grep -Fq '26.3.27'
fi
[ "$action" = install ] || exit 0
install -d -o root -g root -m 0700 /etc/avamesh-backpack
# Explicit ancestors: mkdir under the privileged updater's umask 077
# otherwise makes intermediate dirs unreadable to the central panel.
install -d -o root -g root -m 0755 "$destination" "$destination/helpers" \
    "$destination/helpers/sing-box" "$destination/helpers/naive" "$destination/helpers/xray"
for f in $files SHA256SUMS; do
    case "$f" in licenses/*|SHA256SUMS) mode=0644 ;; *) mode=0755 ;; esac
    install -d -o root -g root -m 0755 "$destination/$(dirname "$f")"
    target="$destination/$f"
    [ ! -L "$target" ] || exit 1
    if [ -f "$target" ] && cmp -s "$src/$f" "$target" && [ "$(stat -c '%u:%g:%a' "$target")" = "0:0:${mode#0}" ]; then
        continue
    fi
    temp=$(mktemp "$target.XXXXXXXX")
    trap 'rm -f -- "$temp"' EXIT
    install -o root -g root -m "$mode" "$src/$f" "$temp"
    mv -fT -- "$temp" "$target"
    trap - EXIT
done
