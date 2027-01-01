#!/bin/sh
# Verify the externally supplied ZIP checksum/signature before executing this launcher.
set -eu
[ "$(id -u)" -eq 0 ] || { echo 'Run as root, after verifying the ZIP.' >&2; exit 1; }
mode=${1:-auto}
case "$mode" in auto|install|update|check) ;; *) echo 'Usage: sudo sh run.sh [auto|install|update|check]' >&2; exit 2;; esac
bundle=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$bundle"
sha256sum --strict -c SHA256SUMS
[ -r /etc/os-release ] || exit 1
. /etc/os-release
expected_os=$(cat target-os)
expected_arch=$(cat target-arch)
if [ "${ID:-}:${VERSION_ID:-}" != "$expected_os" ] || [ "$(dpkg --print-architecture)" != "$expected_arch" ]; then
    printf 'Wrong package. This bundle requires %s %s.\n' "$expected_os" "$expected_arch" >&2
    exit 2
fi
stage=$(mktemp -d /var/tmp/avamesh-offline.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
chmod 0755 "$stage"
mkdir -m 0755 "$stage/app" "$stage/repo" "$stage/lists" "$stage/archives" "$stage/empty"
tar --no-same-owner --no-same-permissions -xzf app.tar.gz -C "$stage/app"
tar --no-same-owner --no-same-permissions -xzf repo.tar.gz -C "$stage/repo"
if find "$stage/app" "$stage/repo" -type l -print -quit | grep -q .; then
    echo 'Unexpected symlink in offline bundle.' >&2; exit 1
fi
case "$expected_os" in ubuntu:24.04) suite=noble ;; ubuntu:26.04) suite=resolute ;; *) exit 2 ;; esac
for pocket in "$suite" "$suite-updates" "$suite-security"; do
    printf 'deb [arch=amd64 signed-by=%s/repo/ubuntu-archive.gpg] file:%s/repo %s main universe\n' "$stage" "$stage" "$pocket"
done > "$stage/sources.list"
cat > "$stage/apt.conf" <<APT
Dir::Etc::parts "$stage/empty";
Dir::Etc::main "$stage/empty/apt.conf";
Dir::Etc::sourcelist "$stage/sources.list";
Dir::Etc::sourceparts "$stage/empty";
Dir::State::lists "$stage/lists";
Dir::Cache::archives "$stage/archives";
Dir::Cache::pkgcache "$stage/pkgcache.bin";
Dir::Cache::srcpkgcache "$stage/srcpkgcache.bin";
Acquire::Languages "none";
Acquire::Retries "0";
Acquire::By-Hash "false";
Acquire::CompressionTypes::Order { "xz"; "uncompressed"; };
APT::Install-Recommends "false";
APT::Install-Suggests "false";
APT
export APT_CONFIG="$stage/apt.conf" AVAMESH_OFFLINE=1 DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
cd "$stage/app"
[ -f install.sh ] && [ -f scripts/update-release.sh ] && [ -f runtime/xray-core-linux-amd64 ]
sh scripts/install-backpack.sh verify
sh scripts/install-go-readonly.sh verify
(cd vendor/backhaul && sha256sum --strict -c SHA256SUMS)
printf '%s  %s\n' e87bce586acdb9136aa5b1f1d9c8db9f1ea1d145b6d86368c7f6f662f9f6a66d runtime/xray-core-linux-amd64 | sha256sum --strict -c -

apt-get update
packages=$(cat scripts/offline-packages-amd64.txt)
# Check dependency resolution without changing installed packages.
apt-get --download-only --yes install --no-upgrade --no-install-recommends $packages >/dev/null
if [ "$mode" = check ]; then
    echo 'Offline package verification and dependency resolution complete.'
    exit 0
fi
existing=0
[ ! -f /opt/tunnelmgr/tunnelmgr/tunnelctl.py ] || existing=1
if [ "$mode" = auto ]; then
    if [ "$existing" -eq 1 ]; then mode=update; else mode=install; fi
fi
if [ "$existing" -eq 1 ] && [ "$mode" = install ]; then
    echo 'Existing AvaMesh detected. Use update (not fresh install).' >&2; exit 2
fi
if [ "$existing" -eq 0 ] && [ "$mode" = update ]; then
    echo 'No existing AvaMesh installation found.' >&2; exit 2
fi
if [ "$mode" = update ]; then
    old=$(sed -n 's/^APP_VERSION="\([^"]*\)"/\1/p' /opt/tunnelmgr/tunnelmgr/tunnelctl.py | head -n 1)
    new=$(sed -n 's/^APP_VERSION="\([^"]*\)"/\1/p' tunnelmgr/tunnelctl.py | head -n 1)
    [ -n "$old" ] && [ -n "$new" ] || { echo 'Version could not be verified.' >&2; exit 1; }
    dpkg --compare-versions "$old" le "$new" || { echo "Refusing downgrade from $old to $new." >&2; exit 1; }
    sh scripts/update-release.sh
else
    sh install.sh
fi
