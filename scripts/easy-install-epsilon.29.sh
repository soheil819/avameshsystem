#!/usr/bin/env bash
# Bootstrap for the immutable epsilon.29 Stable release. No GitHub account or
# preinstalled signer file needed; the project's established public key is pinned.
set -euo pipefail
umask 077
tag=epsilon.29
archive="avameshsystem-$tag.tar.gz"
url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
as_root() {
  if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi
}
if ! command -v ssh-keygen >/dev/null || ! command -v tar >/dev/null || ! command -v curl >/dev/null; then
  as_root apt-get update
  as_root apt-get install -y openssh-client tar curl ca-certificates
fi
signers="$work/allowed-signers"
printf '%s\n' 'release@avameshsystem ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINozjFsul9xmeh7IFwyXHUkaEGyjsJOFsAlDDCIsmQuR release@avameshsystem' > "$signers"
if [ -n "${AVAMESH_ALLOWED_SIGNERS:-}" ]; then
  test -r "$AVAMESH_ALLOWED_SIGNERS"
  signers="$AVAMESH_ALLOWED_SIGNERS"
fi
curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"
curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"
ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"
# Also pin the audited archive's SHA-256; fail if the release asset is replaced.
printf '%s  %s\n' 'c43b2804c65ed2d0cc12ff0ea39fcd22c6625b2cf60f0bb7d6791754be6caf19' "$work/$archive" | sha256sum -c -
tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"
test -f "$work/avameshsystem-$tag/install.sh"
if [ "${AVAMESH_INSTALL_VERIFY_ONLY:-0}" = 1 ]; then
  printf 'Verified %s; no installation performed.\n' "$tag"
  exit 0
fi
# Optional bridge for epsilon.28's legacy token requirement. This uses
# only the updater from the already verified archive, not the application.
if [ "${AVAMESH_BOOTSTRAP_UPDATER_ONLY:-0}" = 1 ]; then
  as_root bash -c '
    set -eu
    test -f /opt/tunnelmgr/tunnelmgr/tunnelctl.py
    grep -Fxq '"'"'APP_VERSION="epsilon.28"'"'"' /opt/tunnelmgr/tunnelmgr/tunnelctl.py || {
      echo "Updater bridge is for epsilon.28 only." >&2; exit 1;
    }
    test ! -L /opt/tunnelmgr/scripts
    test ! -L /opt/tunnelmgr/scripts/github-update.py
    if systemctl is-active --quiet tunnelmgr-github-update.service; then
      echo "An update is running. Wait for it to finish." >&2; exit 1
    fi
    tmp=$(mktemp /opt/tunnelmgr/scripts/.github-update.XXXXXXXX)
    trap '"'"'rm -f -- "$tmp"'"'"' EXIT
    install -o root -g root -m 0755 "$1" "$tmp"
    mv -fT -- "$tmp" /opt/tunnelmgr/scripts/github-update.py
  ' _ "$work/avameshsystem-$tag/scripts/github-update.py"
  printf '%s\n' 'Updater bridge installed. Panel is still epsilon.28; open Settings and check for updates.'
  exit 0
fi
as_root bash -c 'umask 022; exec bash "$1"' _ "$work/avameshsystem-$tag/install.sh"
