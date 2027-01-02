#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
bundle="$ROOT/vendor/avamesh-readonly"
(cd "$bundle" && sha256sum --check --strict SHA256SUMS)
case "${1:-}" in
 verify) exit 0 ;;
 install) ;;
 *) echo 'Usage: install-go-readonly.sh verify|install' >&2;exit 2 ;;
esac
[ "$(id -u)" -eq 0 ] || { echo 'Root required' >&2;exit 1; }
case "$(uname -m)" in
 x86_64) arch=amd64 ;;
 aarch64|arm64) arch=arm64 ;;
 *) printf 'Go read-only helper unavailable for this architecture; Python fallback retained.\n';exit 0 ;;
esac
dest=/opt/tunnelmgr/libexec
install -d -o root -g root -m 0755 "$dest"
temp=$(mktemp "$dest/.avamesh-readonly.XXXXXX")
trap 'rm -f -- "$temp"' EXIT HUP INT TERM
install -o root -g root -m 0755 "$bundle/avamesh-readonly-linux-$arch" "$temp"
mv -f -- "$temp" "$dest/avamesh-readonly"
test -x "$dest/avamesh-readonly"
# Native helper is preferred on supported architectures, with bounded Python fallback.
