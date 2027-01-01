#!/usr/bin/env bash
# Real disposable Ubuntu VM, no guest egress: only explicit loopback SSH host forwarding.
set -euo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && $EUID -ne 0 ]]
version=${1:?version}; package=$(realpath "${2:?ZIP path}")
case "$version" in 24.04) suite=noble ;; 26.04) suite=resolute ;; *) exit 2 ;; esac
work=$(mktemp -d); qemu=
cleanup() {
  code=$?
  if [[ -n "$qemu" ]]; then kill "$qemu" 2>/dev/null || true; wait "$qemu" 2>/dev/null || true; fi
  if [[ "$code" -ne 0 && -f "$work/serial.log" ]]; then tail -n 30 "$work/serial.log" | sed -E '/([Pp]assword|PRIVATE KEY)/d'; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
cd "$work"
base="https://cloud-images.ubuntu.com/$suite/current"
img="$suite-server-cloudimg-amd64.img"
for asset in SHA256SUMS SHA256SUMS.gpg "$img"; do
  curl -fsSL --retry 3 --connect-timeout 15 --max-time 300 --proto '=https' --proto-redir '=https' "$base/$asset" -o "$asset"
done
test -s /usr/share/keyrings/ubuntu-cloudimage-keyring.gpg
gpgv --keyring /usr/share/keyrings/ubuntu-cloudimage-keyring.gpg SHA256SUMS.gpg SHA256SUMS
awk -v img="$img" '$2==img||$2=="*"img {print}' SHA256SUMS > image.sum
test "$(wc -l <image.sum)" -eq 1
sha256sum --strict -c image.sum
qemu-img create -f qcow2 -F qcow2 -b "$work/$img" guest.qcow2 16G
ssh-keygen -q -t ed25519 -N '' -f connection-key
ssh-keygen -q -t ed25519 -N '' -f vm-host-key
{
  printf '#cloud-config\nssh_pwauth: false\nssh_deletekeys: true\n'
  printf 'ssh_authorized_keys:\n  - %s\n' "$(cat connection-key.pub)"
  printf 'ssh_keys:\n  ed25519_public: %s\n  ed25519_private: |\n' "$(cat vm-host-key.pub)"
  sed 's/^/    /' vm-host-key
  printf 'package_upgrade: false\npackage_update: false\n'
} > user-data
printf 'instance-id: avamesh-offline-ci\nlocal-hostname: avamesh-offline-ci\n' > meta-data
cloud-localds seed.img user-data meta-data
rm -f -- vm-host-key user-data
port=$(python3 -c 'import socket; s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
printf '[127.0.0.1]:%s %s\n' "$port" "$(cat vm-host-key.pub)" > known-hosts
opts=(-F /dev/null -i "$work/connection-key" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=5 -o ServerAliveInterval=4 -o ServerAliveCountMax=3 -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$work/known-hosts")
peer=ubuntu@127.0.0.1
remote() { timeout --kill-after=3 "$1" ssh "${opts[@]}" -p "$port" "$peer" "${@:2}"; }
qemu-system-x86_64 -machine accel=kvm:tcg -m 2560 -smp 2 \
  -drive file=guest.qcow2,if=virtio,format=qcow2 \
  -drive file=seed.img,if=virtio,format=raw,readonly=on \
  -netdev "user,id=guestnet,restrict=on,hostfwd=tcp:127.0.0.1:$port-:22" \
  -device virtio-net-pci,netdev=guestnet -display none -serial file:serial.log -monitor none &
qemu=$!
deadline=$((SECONDS+240))
until remote 12 true >/dev/null 2>&1; do kill -0 "$qemu"; [[ "$SECONDS" -lt "$deadline" ]]; sleep 3; done
remote 180 'cloud-init status --wait >/dev/null'
scp "${opts[@]}" -P "$port" "$package" "$peer:offline.zip"
digest=$(sha256sum "$package" | awk '{print $1}')
remote 120 "printf '%s  offline.zip\n' '$digest' | sha256sum -c -; mkdir bundle; python3 -m zipfile -e offline.zip bundle"
remote 600 bash -s <<'GUEST'
set -eu
cd "$HOME/bundle"
# Guest is offline by QEMU restrict=on, not a proxy or fake network fixture.
sudo sh run.sh check > "$HOME/check.log" 2>&1 || { tail -n 30 "$HOME/check.log"; exit 1; }
if ! sudo env AVAMESH_PANEL_ACCESS=https sh run.sh install > "$HOME/install.log" 2>&1; then
  tail -n 45 "$HOME/install.log" | sed -E '/([Pp]assword|PRIVATE KEY)/d'; exit 1
fi
sudo systemctl is-active --quiet tunnelmgr.service
sudo systemctl is-active --quiet tunnelmgr-privd.service
curl --noproxy '*' -fsS http://127.0.0.1:8765/health | python3 -c 'import json,sys; assert json.load(sys.stdin)["ok"] is True'
sudo test -x /opt/tunnelmgr/libexec/avamesh-readonly
sudo test -x /opt/tunnelmgr/bin/xray
sudo python3 -c 'import sqlite3; c=sqlite3.connect("/var/lib/tunnelmgr/state.sqlite3"); assert c.execute("SELECT COUNT(*) FROM accounts").fetchone()[0]==1'
echo "Offline fresh install passed."
GUEST
remote 600 bash -s <<'GUEST'
set -eu
cd "$HOME/bundle"
if ! sudo sh run.sh update > "$HOME/update.log" 2>&1; then
   tail -n 45 "$HOME/update.log" | sed -E '/([Pp]assword|PRIVATE KEY)/d'; exit 1
fi
sudo systemctl is-active --quiet tunnelmgr.service
sudo systemctl is-active --quiet tunnelmgr-privd.service
curl --noproxy '*' -fsS http://127.0.0.1:8765/health | python3 -c 'import json,sys; assert json.load(sys.stdin)["ok"] is True'
sudo python3 -c 'import sqlite3; c=sqlite3.connect("/var/lib/tunnelmgr/state.sqlite3"); assert c.execute("SELECT COUNT(*) FROM accounts").fetchone()[0]==1'
echo "Offline update passed with existing account retained."
GUEST
