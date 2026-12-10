#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
tmp=$(CDPATH= cd -- "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
mkdir -p "$tmp/root/usr/lib" "$tmp/root/foreign" "$tmp/tools"
touch "$tmp/root/foreign/libstrongswan.so.0"
sed '/^if \[ .*--runtime-check/,$d' scripts/check-strongswan-preflight.sh >"$tmp/functions"
. "$tmp/functions"
ln -s "$tmp/root/foreign" "$tmp/root/usr/lib/ipsec"
if (guard_ipsec_layout "$tmp/root") >"$tmp/out" 2>&1; then exit 1; else [ "$?" -eq 78 ]; fi
grep -q 'outside the system IPsec directory' "$tmp/out"
rm "$tmp/root/usr/lib/ipsec"
mkdir -p "$tmp/root/usr/lib/ipsec/plugins"
ln -s "$tmp/root/foreign/libstrongswan.so.0" "$tmp/root/usr/lib/ipsec/libstrongswan.so.0"
if (guard_ipsec_layout "$tmp/root") >"$tmp/out" 2>&1; then exit 1; else [ "$?" -eq 78 ]; fi
rm "$tmp/root/usr/lib/ipsec/libstrongswan.so.0"
touch "$tmp/root/usr/lib/ipsec/libstrongswan.so.0.0.0"
ln -s libstrongswan.so.0.0.0 "$tmp/root/usr/lib/ipsec/libstrongswan.so.0"
guard_ipsec_layout "$tmp/root"
rm "$tmp/root/usr/lib/ipsec/libstrongswan.so.0.0.0"
if (guard_ipsec_layout "$tmp/root") >"$tmp/out" 2>&1; then exit 1; else [ "$?" -eq 78 ]; fi
grep -Eq 'broken library link|missing IPsec' "$tmp/out"
cat >"$tmp/tools/systemctl" <<'STUB'
#!/bin/sh
case "$1" in
  is-active|is-enabled) [ "${CASE:-}" = legacy ] ;;
  show) echo 12345 ;;
  *) exit 99 ;;
esac
STUB
cat >"$tmp/tools/ss" <<'STUB'
#!/bin/sh
case "${CASE:-}" in
  foreign) printf '%s\n' 'UNCONN 0 0 0.0.0.0:500 0.0.0.0:* users:(("vpn-ui",pid=23456,fd=5))';;
  unknown) printf '%s\n' 'UNCONN 0 0 0.0.0.0:4500 0.0.0.0:*';;
  clean) exit 0 ;;
  *) exit 99 ;;
esac
STUB
chmod +x "$tmp/tools/"*
PATH="$tmp/tools:$PATH"
export PATH
for CASE in legacy foreign unknown; do
    export CASE
    if (guard_ipsec_services) >"$tmp/out" 2>&1; then exit 1; else [ "$?" -eq 78 ]; fi
    grep -q '^AVATUN_IPSEC_CONFLICT:' "$tmp/out"
done
CASE=clean guard_ipsec_services
grep -q 'check-strongswan-preflight.sh' scripts/update-release.sh
grep -q 'check-strongswan-preflight.sh' scripts/install-preview.sh
! grep -Eq 'systemctl (disable --now strongswan-starter|restart strongswan)\.service' scripts/install-preview.sh
echo 'IPsec preflight: custom layout, broken link, legacy unit, other IKE listener, unidentified owner, and clean host passed.'
