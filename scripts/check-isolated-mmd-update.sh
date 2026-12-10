#!/bin/sh
# As root in an isolated Linux test container, or via unshare -Ur on a dev host.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT HUP INT TERM
host=$tmp/host
export MMD_FIXTURE="$host"
foreign=$host/usr/libexec/vpn-ui-strongswan/lib/ipsec
bundle=$host/opt/avamesh-ipsec-isolated/image/usr
mkdir -p "$host/usr/lib" "$foreign" "$bundle/sbin" "$bundle/lib/ipsec/plugins" \
    "$host/opt/tunnelmgr/tunnelmgr" "$tmp/bin"
printf 'existing AvaMesh\n' >"$host/opt/tunnelmgr/tunnelmgr/tunnelctl.py"
printf 'untouched-vpn\n' >"$foreign/identity"
printf 'Ava-private-runtime\n' >"$bundle/lib/ipsec/identity"
ln -s "$foreign" "$host/usr/lib/ipsec"
if [ -n "${AVA_TEST_IMAGE:-}" ]; then
    cp -R "$AVA_TEST_IMAGE/usr/lib/ipsec/." "$bundle/lib/ipsec/"
    cp "$AVA_TEST_IMAGE/usr/sbin/charon-systemd" "$AVA_TEST_IMAGE/usr/sbin/swanctl" "$bundle/sbin/"
    # The fixture relocates /usr/lib/ipsec under a temp root. Point the ELF
    # loader at that simulated path; the preflight bind supplies its contents.
    LD_LIBRARY_PATH="$host/usr/lib/ipsec"
    export LD_LIBRARY_PATH
else
for name in charon-systemd swanctl; do
    cat >"$bundle/sbin/$name" <<'STUB'
#!/bin/sh
set -eu
[ "$#" -eq 1 ] && [ "$1" = --help ]
test "$(cat "$STRONGSWAN_CONF")" = "swanctl { load = }"
test "$(cat "$MMD_FIXTURE/usr/lib/ipsec/identity")" = Ava-private-runtime
echo 'strongSwan isolated swanctl fixture'
STUB
    chmod 0755 "$bundle/sbin/$name"
done
for plugin in socket-default kernel-netlink vici; do
    touch "$bundle/lib/ipsec/plugins/libstrongswan-$plugin.so"
done
fi
cat >"$tmp/bin/systemctl" <<'STUB'
#!/bin/sh
echo unexpected-systemd-mutation >&2
exit 97
STUB
chmod 0755 "$tmp/bin/systemctl"
export PATH="$tmp/bin:$PATH"
sed \
  -e "s/guard_ipsec_layout ''/guard_ipsec_layout \"\$MMD_FIXTURE\"/" \
  -e "s/isolated_mmd_ready ''/isolated_mmd_ready \"\$MMD_FIXTURE\"/" \
  -e "s/known_mmd_panel ''/known_mmd_panel \"\$MMD_FIXTURE\"/" \
  scripts/check-strongswan-preflight.sh >"$tmp/preflight"
out=$(sh "$tmp/preflight")
printf '%s\n' "$out" | grep -Fx AVATUN_IPSEC_PREFLIGHT_OK
printf '%s\n' "$out" | grep -Fx AVATUN_IPSEC_MODE=isolated-mmd
test -L "$host/usr/lib/ipsec"
test "$(cat "$foreign/identity")" = untouched-vpn
printf '%s\n' "$out" | grep -Fx AVATUN_IPSEC_RUNTIME=ready
sh "$tmp/preflight" --runtime-check | grep -Fx AVATUN_IPSEC_RUNTIME=ready
# Missing runtime or a damaged plugin shouldn't block existing panel files.
# It must block IKEv2 readiness on precisely those same hosts.
for missing in swanctl plugin; do
    case "$missing" in
      swanctl) file=$bundle/sbin/swanctl ;;
      plugin) file=$bundle/lib/ipsec/plugins/libstrongswan-vici.so ;;
    esac
    mv "$file" "$file.missing"
    out=$(sh "$tmp/preflight")
    printf '%s\n' "$out" | grep -Fx AVATUN_IPSEC_MODE=isolated-mmd
    printf '%s\n' "$out" | grep -Fx AVATUN_IPSEC_RUNTIME=unavailable
    if sh "$tmp/preflight" --runtime-check >"$tmp/out" 2>&1; then
        echo "accepted incomplete IKEv2 runtime: $missing" >&2
        exit 1
    else
        test "$?" -eq 78
    fi
    mv "$file.missing" "$file"
done
assert_conflict() {
    if sh "$tmp/preflight" >"$tmp/out" 2>&1; then exit 1; else test "$?" -eq 78; fi
    grep -q '^AVATUN_IPSEC_CONFLICT:' "$tmp/out"
}
panel="$host/opt/tunnelmgr/tunnelmgr/tunnelctl.py"
mv "$panel" "$panel.missing"
assert_conflict
mv "$panel.missing" "$panel"
mkdir "$host/usr/libexec/unrecognised-ipsec"
ln -sfn "$host/usr/libexec/unrecognised-ipsec" "$host/usr/lib/ipsec"
assert_conflict
ln -sfn "$foreign" "$host/usr/lib/ipsec"
test "$(cat "$foreign/identity")" = untouched-vpn
echo 'Panel-only update works without an IKEv2 runtime; unknown layouts and uninstalled panels still block.'
# Execute the actual installer through the dependency/service stage, with
# operations that must never be reached in isolated mode wired to fail.
mkdir -p "$tmp/updater/scripts"
ln -s "$PWD/vendor" "$tmp/updater/vendor"
cp "$tmp/preflight" "$tmp/updater/scripts/check-strongswan-preflight.sh"
sed '/^getent passwd /,$d' scripts/install-preview.sh >"$tmp/updater/scripts/install-preview.sh"
printf '\necho REACHED_PANEL_FILES\n' >>"$tmp/updater/scripts/install-preview.sh"
for cmd in apt-get dpkg-query modprobe; do cp "$tmp/bin/systemctl" "$tmp/bin/$cmd"; done
mv "$bundle/sbin/swanctl" "$bundle/sbin/swanctl.off"
AVATUN_INSTALL_EXPECT_ISOLATED=1 sh "$tmp/updater/scripts/install-preview.sh" >"$tmp/install-output"
grep -Fx 'REACHED_PANEL_FILES' "$tmp/install-output"
# Guard against a concurrent mode change falling back to apt.
printf '#!/bin/sh\nprintf "AVATUN_IPSEC_PREFLIGHT_OK\\n"\n' >"$tmp/updater/scripts/check-strongswan-preflight.sh"
if AVATUN_INSTALL_EXPECT_ISOLATED=1 sh "$tmp/updater/scripts/install-preview.sh" >"$tmp/change-output" 2>&1; then exit 1; else test "$?" -eq 78; fi
grep -q 'layout changed' "$tmp/change-output"
test "$(cat "$foreign/identity")" = untouched-vpn
echo 'The installer reached the panel-file stage without touching MMD, systemd or package dependencies.'
