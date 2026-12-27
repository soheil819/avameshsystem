#!/usr/bin/env bash
# CI-only: verify and install a test-signed checkout inside a disposable VM,
# never on the runner. Run as a non-root user on an ephemeral GitHub runner.
set -euo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && $EUID -ne 0 ]]
lease=${1:-borrowed}
[[ "$lease" == borrowed || "$lease" == fresh ]]
ROOT=$(git rev-parse --show-toplevel)
work=$(mktemp -d)
qemu=
cleanup() {
    code=$?
    if [[ -n "$qemu" ]]; then kill "$qemu" 2>/dev/null || true; wait "$qemu" 2>/dev/null || true; fi
    if [[ "$code" -ne 0 && -f "$work/serial.log" ]]; then
        tail -n 55 "$work/serial.log" | sed -E '/([Pp]assword|PRIVATE KEY)/d'
    fi
    rm -rf -- "$work"
}
trap cleanup EXIT

cd "$work"
BASE=https://cloud-images.ubuntu.com/noble/current
IMG=noble-server-cloudimg-amd64.img
for asset in SHA256SUMS SHA256SUMS.gpg "$IMG"; do
    curl -fsSL --connect-timeout 15 --max-time 240 --retry 3 --retry-max-time 360 --proto '=https' --proto-redir '=https' "$BASE/$asset" -o "$asset"
done
test -s /usr/share/keyrings/ubuntu-cloudimage-keyring.gpg
gpgv --keyring /usr/share/keyrings/ubuntu-cloudimage-keyring.gpg SHA256SUMS.gpg SHA256SUMS
awk -v img="$IMG" '$2==img||$2=="*"img {print}' SHA256SUMS > image.sum
test "$(wc -l <image.sum)" -eq 1
sha256sum --strict -c image.sum
qemu-img create -f qcow2 -F qcow2 -b "$work/$IMG" guest.qcow2 16G

ssh-keygen -q -t ed25519 -N '' -f connection-key
ssh-keygen -q -t ed25519 -N '' -f vm-host-key
ssh-keygen -q -t ed25519 -N '' -f staging-key
tag=$(sed -n 's/^APP_VERSION="\([^"]*\)"$/\1/p' "$ROOT/tunnelmgr/tunnelctl.py")
[[ "$tag" =~ ^[a-z]+\.[0-9]{2}$ ]]
archive=avameshsystem-$tag.tar.gz
git -C "$ROOT" archive --format=tar.gz --prefix="avameshsystem-$tag/" HEAD > "$archive"
ssh-keygen -Y sign -f staging-key -n avaTUN-release@avameshsystem "$archive"
printf 'release@avameshsystem %s\n' "$(cat staging-key.pub)" > allowed-signers
rm -f -- staging-key

{
    printf '#cloud-config\nssh_pwauth: false\nssh_deletekeys: true\n'
    printf 'ssh_authorized_keys:\n  - %s\n' "$(cat connection-key.pub)"
    printf 'ssh_keys:\n  ed25519_public: %s\n  ed25519_private: |\n' "$(cat vm-host-key.pub)"
    sed 's/^/    /' vm-host-key
    printf 'package_upgrade: false\n'
} > user-data
printf 'instance-id: ava-mesh-staged-vm\nlocal-hostname: ava-mesh-staged-vm\n' > meta-data
cloud-localds seed.img user-data meta-data
rm -f -- vm-host-key user-data
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
printf '[127.0.0.1]:%s %s\n' "$port" "$(cat vm-host-key.pub)" > known-hosts
opts=(-F /dev/null -i "$work/connection-key" -o BatchMode=yes -o IdentitiesOnly=yes
      -o ConnectTimeout=5 -o ServerAliveInterval=4 -o ServerAliveCountMax=3
      -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$work/known-hosts")
peer=ubuntu@127.0.0.1
remote_limit() {
    local duration=$1; shift
    timeout --kill-after=3 "$duration" ssh "${opts[@]}" -p "$port" "$peer" "$@"
}
remote() { remote_limit 120 "$@"; }
request_reboot() {
    local stage=$1
    printf '%s\n' "Requesting $stage reboot via a delayed guest systemd job."
    remote_limit 18 "sudo systemd-run --quiet --unit=ava-ci-reboot-$stage --on-active=4s /usr/bin/systemctl reboot"
}

qemu-system-x86_64 -machine accel=kvm:tcg -m 2560 -smp 2 \
    -drive file=guest.qcow2,if=virtio,format=qcow2 \
    -drive file=seed.img,if=virtio,format=raw,readonly=on \
    -netdev "user,id=guestnet,hostfwd=tcp:127.0.0.1:$port-:22" \
    -device virtio-net-pci,netdev=guestnet \
    -display none -serial file:serial.log -monitor none &
qemu=$!
wait_ssh() {
    local deadline=$((SECONDS+240))
    until result=$(remote_limit 15 cat /proc/sys/kernel/random/boot_id 2>/dev/null) &&
        [[ "$result" =~ ^[[:xdigit:]-]{36}$ && "$result" != "${1:-}" ]]; do
        kill -0 "$qemu" || return 1
        if [[ $SECONDS -ge "$deadline" ]]; then
            printf '%s\n' "No confirmed guest boot ID after four minutes (previous: ${1:-none})." >&2
            return 1
        fi
        sleep 3
    done
    printf '%s\n' "$result"
}
first_boot=$(wait_ssh)
remote 'cloud-init status --wait >/dev/null'
scp "${opts[@]}" -P "$port" "$archive" "$archive.sig" allowed-signers "$peer:"
remote_limit 540 bash -s -- "$tag" "$lease" <<'GUEST_INSTALL'
set -eu
umask 077
tag=$1
lease=$2
archive=avameshsystem-$tag.tar.gz
ssh-keygen -Y verify -f allowed-signers -I release@avameshsystem \
    -n avaTUN-release@avameshsystem -s "$archive.sig" < "$archive"
mkdir verified
tar -xzf "$archive" -C verified --no-same-owner --no-same-permissions
cd "verified/avameshsystem-$tag"
case "$lease" in borrowed) access=http ;; fresh) access=https ;; *) exit 2 ;; esac
if ! sudo env AVATUN_APT_LOCK_WAIT_SECONDS=60 AVAMESH_PANEL_ACCESS="$access" bash -c 'umask 077; exec bash ./install.sh' > "$HOME/install.log" 2>&1; then
    tail -n 45 "$HOME/install.log" | sed -E '/([Pp]assword|PRIVATE KEY)/d' >&2
    exit 1
fi
sudo -u tunnelmgr test -r /opt/tunnelmgr/tunnelmgr/tunnelctl.py
guest_ip=$(hostname -I | awk '{print $1}')
code=$(curl --noproxy '*' -sS -o /dev/null -w '%{http_code}' "http://$guest_ip:8765/health")
case "$access" in http) test "$code" = 200 ;; https) test "$code" = 308 ;; esac
for src in tunnelmgr/mesh_wg_*.py; do
    cmp "$src" "/opt/tunnelmgr/$src"
done
cmp packaging/systemd/tunnelmgr-mesh-wireguard-recovery.service /etc/systemd/system/tunnelmgr-mesh-wireguard-recovery.service
GUEST_INSTALL
assert_healthy() {
    remote bash -s <<'GUEST_CHECK'
set -eu
systemctl is-active --quiet tunnelmgr.service
systemctl is-active --quiet tunnelmgr-privd.service
unit=tunnelmgr-mesh-wireguard-recovery.service
test "$(systemctl show "$unit" -p UnitFileState --value)" = disabled
test "$(systemctl show "$unit" -p ActiveState --value)" = inactive
sudo test -S /run/tunnelmgr/privd.sock
# Verify the installed bundle can be read by a controller and started on
# the guest; the isolated fixture never starts a BackPack connection.
sudo -u tunnelmgr sh /opt/tunnelmgr/scripts/install-backpack.sh probe
sudo -u tunnelmgr sh /opt/tunnelmgr/scripts/install-go-readonly.sh verify
sudo -u tunnelmgr env PYTHONPATH=/opt/tunnelmgr/tunnelmgr PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3 -c 'import pathlib,tunnelctl; assert len(tunnelctl.verified_backhaul_distribution(pathlib.Path("/opt/tunnelmgr/vendor/backhaul-release"))) == 6'

sudo -u tunnelmgr test -r /opt/tunnelmgr/vendor/avamesh-readonly/avamesh-readonly-linux-arm64
sudo test -x /opt/tunnelmgr/libexec/avamesh-readonly
sudo env PYTHONPATH=/opt/tunnelmgr/tunnelmgr PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3 -c   'import backpack_manager, privd; backpack_manager.core_check()'
sudo test -d /run/tunnelmgr-netstate/mesh-ipsec-locks
curl --fail --silent --show-error --retry 8 --retry-connrefused --retry-delay 2 \
    --noproxy '*' http://127.0.0.1:8765/health |
    python3 -c 'import json,sys; assert json.load(sys.stdin)["ok"] is True'
GUEST_CHECK
}
assert_healthy
printf '%s\n' "Test-signed bundle installed on fresh Ubuntu 24.04; panel and privd healthy, recovery disabled."
request_reboot clean
second_boot=$(wait_ssh "$first_boot")
[[ "$second_boot" != "$first_boot" ]]
assert_healthy
printf '%s\n' "Full guest reboot confirmed by changed boot ID; panel and privd recovered and Mesh stayed opt-in."
remote "sudo install -o root -g root -m 0755 verified/avameshsystem-$tag/scripts/mesh-staged-vm-fixture.py /usr/local/sbin/ava-mesh-ci-fixture"
remote "sudo /usr/bin/python3 -B /usr/local/sbin/ava-mesh-ci-fixture arm-$lease"
request_reboot populated
third_boot=$(wait_ssh "$second_boot")
[[ "$third_boot" != "$second_boot" ]]
remote 'sudo /usr/bin/python3 -B /usr/local/sbin/ava-mesh-ci-fixture verify'
printf '%s\n' "Full populated guest reboot restored the same $lease Mesh IP and bidirectional traffic."
