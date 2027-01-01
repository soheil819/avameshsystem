#!/usr/bin/env bash
# Bootstrap for the immutable epsilon.34 Stable release. Pins public signer
# and audited archive; never downloads a private key or requires a GitHub token.
set -euo pipefail
umask 077
tag=epsilon.34
archive="avameshsystem-$tag.tar.gz"
url="https://github.com/soheil819/avameshsystem/releases/download/$tag/$archive"
mode=${1:-install}
case "$mode" in install|--update) ;; *) echo 'Usage: easy-install-epsilon.34.sh [--update]' >&2; exit 2 ;; esac
# The unpacked archive is larger than many small /run tmpfs mounts. Use the
# invoking user's home directory, or /root when already running as root.
stage=${HOME:?HOME is required}
if [ "$(id -u)" -eq 0 ]; then stage=/root; fi
work=$(mktemp -d "$stage/.avamesh-install.XXXXXXXX")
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
# Compare the exact audited artifact and signature before extraction.
curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive" "$url"
curl -q -fsSL --proto '=https' --proto-redir '=https' -o "$work/$archive.sig" "$url.sig"
printf '%s  %s\n%s  %s\n' 'd0d5967cd2a0f80c39449b8f8c34af71c30586286dab6d53d329566e0fa5cf7e' "$work/$archive" '854a9f2fed215148a1f138c7ba2cca655e7edcfe62d2918ea42bed540d670ef6' "$work/$archive.sig" | sha256sum -c -
ssh-keygen -Y verify -f "$signers" -I release@avameshsystem -n avaTUN-release@avameshsystem -s "$work/$archive.sig" < "$work/$archive"
tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"
test -f "$work/avameshsystem-$tag/install.sh"
test -f "$work/avameshsystem-$tag/scripts/update-release.sh"
if [ "${AVAMESH_INSTALL_VERIFY_ONLY:-0}" = 1 ]; then
  printf 'Verified %s; no installation performed.\n' "$tag"
  exit 0
fi
if [ "$mode" = --update ]; then
  as_root test -f /opt/tunnelmgr/tunnelmgr/tunnelctl.py || { echo 'No existing AvaMesh installation found; use the fresh-install command.' >&2; exit 1; }
  # The release's rollback-capable updater retains the existing panel state.
  as_root bash -c 'umask 022; exec bash "$1"' _ "$work/avameshsystem-$tag/scripts/update-release.sh"
else
  if as_root test -e /opt/tunnelmgr/tunnelmgr/tunnelctl.py || as_root test -e /var/lib/tunnelmgr/state.sqlite3; then
    echo 'Existing AvaMesh installation or data detected. Back up state and use the explicit --update guide.' >&2
    exit 1
  fi
  as_root bash -c 'umask 022; exec bash "$1"' _ "$work/avameshsystem-$tag/install.sh"
fi
