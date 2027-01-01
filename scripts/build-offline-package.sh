#!/usr/bin/env bash
# Build only on disposable CI infrastructure. The target server is never contacted.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && $EUID -ne 0 ]]
version=${1:?Ubuntu version}
case "$version" in 24.04) suite=noble ;; 26.04) suite=resolute ;; *) exit 2 ;; esac
ROOT=$(git rev-parse --show-toplevel)
out=${2:?output path}; mkdir -p "$out"; out=$(cd "$out" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$ROOT"
mkdir -p "$work/debs/partial" "$work/lists/partial" "$work/empty" "$work/mirror" "$work/app/runtime" "$work/bundle"
fingerprint=F6ECB3762474EDA9D21B7022871920D1991BC93C
curl -fsSL --retry 3 "https://keyserver.ubuntu.com/pks/lookup?op=get&search=0x$fingerprint" -o "$work/ubuntu.asc"
mkdir -m 0700 "$work/gnupg"
GNUPGHOME="$work/gnupg" gpg --batch --with-colons --show-keys "$work/ubuntu.asc" | awk -F: '$1=="fpr"{print $10}' | grep -Fx "$fingerprint"
GNUPGHOME="$work/gnupg" gpg --batch --dearmor --output "$work/mirror/ubuntu-archive.gpg" "$work/ubuntu.asc"
for pocket in "$suite" "$suite-updates" "$suite-security"; do
  printf 'deb [arch=amd64 signed-by=%s/mirror/ubuntu-archive.gpg] https://archive.ubuntu.com/ubuntu %s main universe\n' "$work" "$pocket"
done > "$work/sources"
touch "$work/status"
cat > "$work/apt.conf" <<APT
Dir::Etc::parts "$work/empty";
Dir::Etc::main "$work/empty/apt.conf";
Dir::Etc::sourcelist "$work/sources";
Dir::Etc::sourceparts "$work/empty";
Dir::State::lists "$work/lists";
Dir::State::status "$work/status";
Dir::State::extended_states "$work/extended";
Dir::Cache::archives "$work/debs";
Dir::Cache::pkgcache "$work/cache.bin";
Dir::Cache::srcpkgcache "$work/src.bin";
Acquire::GzipIndexes "false";
Acquire::Languages "none";
Acquire::Retries "3";
APT::Architecture "amd64";
APT::Install-Recommends "false";
APT::Install-Suggests "false";
APT
APT_CONFIG="$work/apt.conf" apt-get update
APT_CONFIG="$work/apt.conf" apt-get --download-only --yes --no-install-recommends install $(cat scripts/offline-packages-amd64.txt)
# Keep the original signed upstream metadata rather than weakening APT signature checks.
python3 - "$work" "$suite" <<'PY'
import hashlib, pathlib, re, shutil, sys, subprocess, urllib.request, time
root=pathlib.Path(sys.argv[1]); suite=sys.argv[2]; mirror=root/'mirror'
selected={hashlib.sha256(p.read_bytes()).hexdigest():p for p in (root/'debs').glob('*.deb')}
assert len(selected)>20
found=set()
for pocket in (suite,suite+'-updates',suite+'-security'):
    prefix='archive.ubuntu.com_ubuntu_dists_'+pocket
    release=root/'lists'/(prefix+'_InRelease')
    dest=mirror/'dists'/pocket; dest.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(release,dest/'InRelease')
    manifest={}; section=False
    for line in release.read_text().splitlines():
        if line=='SHA256:': section=True; continue
        if section:
            if not line.startswith(' '): break
            parts=line.split()
            if len(parts)==3: manifest[parts[2]]=(parts[0],int(parts[1]))
    for component in ('main','universe'):
        path=component+'/binary-amd64/Packages'
        matches=list((root/'lists').glob(prefix+'_'+component+'_binary-amd64_Packages*'))
        assert len(matches)==1
        raw=subprocess.check_output(['/usr/lib/apt/apt-helper','cat-file',str(matches[0])])
        assert manifest[path] == (hashlib.sha256(raw).hexdigest(),len(raw)),path
        target=dest/path; target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(raw)
        # APT 2.x prefers Packages.xz even when the uncompressed index exists.
        # Mirror the exact compressed artifact from the original signed snapshot,
        # never recompress it (which would alter the signed digest).
        compressed=path+'.xz'
        if compressed in manifest:
            expected_sha,expected_size=manifest[compressed]
            base=f'https://archive.ubuntu.com/ubuntu/dists/{pocket}/'
            urls=[base+str(pathlib.PurePosixPath(compressed).parent)+'/by-hash/SHA256/'+expected_sha,base+compressed]
            payload=None
            for attempt in range(3):
                for url in urls:
                    try:
                        with urllib.request.urlopen(url,timeout=60) as response:
                            body=response.read(expected_size+1)
                        if len(body)==expected_size and hashlib.sha256(body).hexdigest()==expected_sha:
                            payload=body;break
                    except OSError:
                        pass
                if payload is not None: break
                time.sleep(2)
            assert payload is not None, f'Unable to retrieve exact signed compressed index {pocket}/{compressed}'
            (dest/compressed).write_bytes(payload)
        for paragraph in raw.decode().split('\n\n'):
            digest=re.search(r'^SHA256: ([a-f0-9]{64})$',paragraph,re.M)
            if not digest or digest.group(1) not in selected: continue
            sha=digest.group(1); f=re.search(r'^Filename: (pool/[^\n]+)$',paragraph,re.M)
            assert f
            rel=pathlib.PurePosixPath(f.group(1)); assert not rel.is_absolute() and '..' not in rel.parts
            output=mirror/rel; output.parent.mkdir(parents=True,exist_ok=True)
            if output.exists(): assert hashlib.sha256(output.read_bytes()).hexdigest()==sha
            else: shutil.copyfile(selected[sha],output)
            found.add(sha)
assert found==set(selected),(len(found),len(selected))
print('Verified',len(found),'packages against authenticated metadata')
PY
git archive HEAD | tar -xf - -C "$work/app"
python3 - "$work/app/runtime/xray-core-linux-amd64" <<'PY'
import hashlib, io, pathlib, runpy, sys, urllib.request, zipfile
mod=runpy.run_path('scripts/install-xray-core.py'); arch=mod['ARCHES']['x86_64']
with urllib.request.urlopen(urllib.request.Request(mod['RELEASE']+'/'+arch['asset'], headers={'User-Agent':'AvaMesh-offline-package-build'}),timeout=120) as req:
    data=req.read(64*1024*1024+1)
assert len(data)<=64*1024*1024 and hashlib.sha256(data).hexdigest()==arch['archive_sha256']
with zipfile.ZipFile(io.BytesIO(data)) as archive:
    member=next(m for m in archive.infolist() if pathlib.PurePosixPath(m.filename).name=='xray' and not m.is_dir())
    assert member.file_size<=100*1024*1024;binary=archive.read(member)
assert hashlib.sha256(binary).hexdigest()==arch['binary_sha256']
pathlib.Path(sys.argv[1]).write_bytes(binary)
PY
chmod 0755 "$work/app/runtime/xray-core-linux-amd64"
tar -czf "$work/bundle/app.tar.gz" -C "$work/app" .
tar -czf "$work/bundle/repo.tar.gz" -C "$work/mirror" .
cp scripts/run-offline-package.sh "$work/bundle/run.sh"
cp scripts/offline-package-README.md "$work/bundle/README.md"
printf 'ubuntu:%s\n' "$version" > "$work/bundle/target-os"
printf 'amd64\n' > "$work/bundle/target-arch"
git rev-parse HEAD > "$work/bundle/source-commit"
(cd "$work/bundle"; sha256sum app.tar.gz repo.tar.gz run.sh README.md target-os target-arch source-commit > SHA256SUMS)
tag=$(sed -n 's/^APP_VERSION="\([^"]*\)"/\1/p' tunnelmgr/tunnelctl.py | head -n 1)
name="avameshsystem-$tag-offline-ubuntu-$version-amd64.zip"
python3 - "$work/bundle" "$out/$name" <<'PY'
import pathlib,sys,zipfile
root,dest=map(pathlib.Path,sys.argv[1:])
with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_STORED) as z:
    for p in sorted(root.iterdir()): z.write(p,p.name)
with zipfile.ZipFile(dest) as z: assert z.testzip() is None
PY
(cd "$out"; sha256sum "$name" > "$name.sha256")
