#!/usr/bin/env bash
# Bootstrap for the immutable epsilon.28 Stable release. No GitHub account or
# preinstalled signer file needed; the project's established public key is pinned.
set -euo pipefail
umask 077
tag=epsilon.28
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
printf '%s  %s\n' 'dca1a2124074c3eb62233891734fb5f630e36142d7266c3e02c59fb8cd295825' "$work/$archive" | sha256sum -c -
tar -xzf "$work/$archive" --no-same-owner --no-same-permissions -C "$work"
test -f "$work/avameshsystem-$tag/install.sh"
if [ "${AVAMESH_INSTALL_VERIFY_ONLY:-0}" = 1 ]; then
  printf 'Verified %s; no installation performed.\n' "$tag"
  exit 0
fi
# The release installer must not inherit the private download workspace umask.
# Repair the application-only parent dirs left by an interrupted fresh install.
# Do not modify state, credentials, configuration, or other services.
for path in /opt/tunnelmgr /opt/tunnelmgr/tunnelmgr /opt/tunnelmgr/vendor; do
  if [ -L "$path" ]; then printf 'Refusing symlink: %s\n' "$path" >&2; exit 1; fi
done
as_root install -d -o root -g root -m 0755 /opt/tunnelmgr /opt/tunnelmgr/tunnelmgr /opt/tunnelmgr/vendor
as_root bash -c 'umask 022; exec bash "$1"' _ "$work/avameshsystem-$tag/install.sh"
