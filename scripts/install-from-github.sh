#!/usr/bin/env bash
# Run only from a separately trusted checkout. This helper never installs.
set -euo pipefail
umask 077

REPOSITORY=soheil819/avameshsystem
SIGNER_IDENTITY=release@avameshsystem
SIGNATURE_NAMESPACE=avaTUN-release@avameshsystem
ALLOWED_SIGNER='release@avameshsystem ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINozjFsul9xmeh7IFwyXHUkaEGyjsJOFsAlDDCIsmQuR release@avameshsystem'

if [[ "$(id -u)" -eq 0 ]]; then
    echo 'Download and verify the release as a regular user, without sudo.' >&2
    exit 1
fi
if [[ $# -ne 1 || ! "$1" =~ ^((beta|gamma|delta|epsilon)\.[0-9]{2}|[0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?)$ ]]; then
    echo "Usage: $0 RELEASE_TAG" >&2
    exit 1
fi
tag=$1
for tool in curl python3 ssh-keygen; do
    command -v "$tool" >/dev/null 2>&1 || { printf 'Missing prerequisite: %s\n' "$tool" >&2; exit 1; }
done

WORK=$(mktemp -d "${TMPDIR:-/tmp}/avameshsystem-install.XXXXXX")
keep=0
cleanup() { if [[ "$keep" == 0 ]]; then rm -rf -- "$WORK"; fi; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM
ARCHIVE="$WORK/avameshsystem-$tag.tar.gz"
SIGNATURE="$ARCHIVE.sig"
url="https://github.com/$REPOSITORY/releases/download/$tag/avameshsystem-$tag.tar.gz"
download() {
    curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
        --connect-timeout 15 --max-time "$4" --max-filesize "$3" --output "$2" "$1"
}
download "$url" "$ARCHIVE" 536870912 900
download "$url.sig" "$SIGNATURE" 65536 60
printf '%s\n' "$ALLOWED_SIGNER" > "$WORK/allowed-signers"
ssh-keygen -Y verify -f "$WORK/allowed-signers" -I "$SIGNER_IDENTITY" -n "$SIGNATURE_NAMESPACE" -s "$SIGNATURE" < "$ARCHIVE"

# Use the verified tag's archive without importing or executing code from it.
python3 -I - "$ARCHIVE" "$WORK/source" "$tag" <<'PY'
import pathlib
import re
import shutil
import sys
import tarfile

archive, output, tag = sys.argv[1:]
destination = pathlib.Path(output)
destination.mkdir(mode=0o700)
prefix = f"avameshsystem-{tag}"
seen = set()
with tarfile.open(archive, "r:gz") as bundle:
    members = bundle.getmembers()
    for member in members:
        path = pathlib.PurePosixPath(member.name)
        parts = path.parts
        if not parts or parts[0] != prefix or ".." in parts or parts in seen:
            raise SystemExit("Unexpected path in the signed archive.")
        if not (member.isdir() or member.isfile()):
            raise SystemExit("Unsupported file type in the signed archive.")
        seen.add(parts)
    for member in members:
        relative = pathlib.PurePosixPath(member.name).parts[1:]
        path = destination.joinpath(*relative)
        if member.isdir():
            path.mkdir(mode=0o700, parents=True, exist_ok=True)
        else:
            path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with bundle.extractfile(member) as source, path.open("xb") as target:
                shutil.copyfileobj(source, target)
            path.chmod(0o700 if member.mode & 0o111 else 0o600)
    app = destination / "tunnelmgr" / "tunnelctl.py"
    if not app.is_file() or not (destination / "install.sh").is_file():
        raise SystemExit("Verified archive is missing installer files.")
    version = re.findall(r'^APP_VERSION="([^"]+)"$', app.read_text(encoding="utf-8"), re.MULTILINE)
    if version != [tag]:
        raise SystemExit("Archive runtime version does not match the requested tag.")
PY
keep=1
printf 'Verified %s and extracted into: %s\n' "$tag" "$WORK/source"
printf 'Only after reviewing the verified files, install explicitly with:\n  sudo bash %q\n' "$WORK/source/install.sh"
