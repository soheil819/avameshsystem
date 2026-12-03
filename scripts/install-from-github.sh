#!/usr/bin/env bash
set -euo pipefail

REPOSITORY=soheil819/avameshsystem
SIGNER_IDENTITY=release@avameshsystem
SIGNATURE_NAMESPACE=avaTUN-release@avameshsystem
ALLOWED_SIGNER='release@avameshsystem ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINozjFsul9xmeh7IFwyXHUkaEGyjsJOFsAlDDCIsmQuR release@avameshsystem'

if [[ "$(id -u)" -ne 0 ]]; then
    echo 'Run as root with GITHUB_TOKEN set, for example: sudo GITHUB_TOKEN="$GITHUB_TOKEN" bash scripts/install-from-github.sh' >&2
    exit 1
fi
if [[ -z "${GITHUB_TOKEN:-}" || "$GITHUB_TOKEN" =~ [[:space:]] ]]; then
    echo 'GITHUB_TOKEN is required for the private repository; use a fine-grained token with read-only Metadata, Contents, and Issues access.' >&2
    exit 1
fi
if [[ ! -r /etc/os-release ]]; then echo 'Could not identify this Linux distribution.' >&2; exit 1; fi
. /etc/os-release
case "${ID:-}" in debian|ubuntu|linuxmint|pop) ;; *) echo 'The online installer supports Debian and Ubuntu (including compatible derivatives).' >&2; exit 1 ;; esac
command -v apt-get >/dev/null 2>&1 || { echo 'apt-get is required for the online installer.' >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl python3 openssh-client

WORK=$(mktemp -d "${TMPDIR:-/tmp}/avatun-install.XXXXXX")
trap 'python3 -c "from pathlib import Path; import shutil; shutil.rmtree(Path(\"$WORK\"),ignore_errors=True)"' EXIT HUP INT TERM
ARCHIVE="$WORK/avaTUN-release.tar.gz"
SIGNATURE="$WORK/avaTUN-release.tar.gz.sig"
TAG_FILE="$WORK/tag"
python3 - "$REPOSITORY" "$ARCHIVE" "$SIGNATURE" "$TAG_FILE" <<'PY'
import json,sys,urllib.parse,urllib.request
repo,archive,signature,tag_file=sys.argv[1:]
token=__import__('os').environ['GITHUB_TOKEN']
api='https://api.github.com/repos/'+repo
headers={'Accept':'application/vnd.github+json','Authorization':'Bearer '+token,'User-Agent':'avaTUN-installer','X-GitHub-Api-Version':'2026-03-10'}
class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,request,response,code,message,headers,new_url):
        old=urllib.parse.urlsplit(request.full_url);new=urllib.parse.urlsplit(new_url);host=(new.hostname or '').lower()
        if new.scheme!='https' or not (host in ('api.github.com','github.com') or host.endswith('.githubusercontent.com')) or new.username or new.password:
            raise urllib.error.URLError('GitHub returned an untrusted download redirect.')
        redirected=super().redirect_request(request,response,code,message,headers,new_url)
        if redirected and old.hostname!=new.hostname:redirected.remove_header('Authorization')
        return redirected
http=urllib.request.build_opener(Redirect())
def get(url,api_request=False):
    request=urllib.request.Request(url,headers=headers if api_request else {'User-Agent':'avaTUN-installer','Accept':'application/octet-stream'})
    with http.open(request,timeout=180) as response:return response.read()
phases=('alpha','beta','gamma','delta','epsilon','zeta','eta','theta','iota','kappa','lambda','mu','nu','xi','omicron','pi','rho','sigma','tau','upsilon','phi','chi','psi','omega')
def version_key(tag):
    import re
    phase=re.fullmatch(r'([a-z]+)\.(\d{2})',tag)
    if phase and phase.group(1) in phases:return (1,phases.index(phase.group(1)),int(phase.group(2)))
    stable=re.fullmatch(r'(\d+(?:\.\d+){2,3})',tag)
    if stable:return (0,*map(int,stable.group(1).split('.')))
    return None
releases=json.loads(get(api+'/releases?per_page=100',True))
candidates=[item for item in releases if not item.get('draft') and version_key(item.get('tag_name','')) is not None]
if not candidates:raise SystemExit('No published avameshsystem release was found.')
release=max(candidates,key=lambda item:version_key(item['tag_name']));tag=release['tag_name']
assets={item.get('name'):item.get('url') for item in release.get('assets',[])}
urls=(assets.get('avaTUN-'+tag+'.tar.gz'),assets.get('avaTUN-'+tag+'.tar.gz.sig'))
for url in urls:
    parsed=urllib.parse.urlsplit(url or '')
    if parsed.scheme!='https' or parsed.hostname!='api.github.com' or not parsed.path.startswith('/repos/'+repo+'/releases/assets/'):
        raise SystemExit('The signed release archive is missing from the private GitHub release.')
open(archive,'wb').write(get(urls[0]))
open(signature,'wb').write(get(urls[1]))
open(tag_file,'w').write(tag)
PY
printf '%s\n' "$ALLOWED_SIGNER" > "$WORK/allowed-signers"
ssh-keygen -Y verify -f "$WORK/allowed-signers" -I "$SIGNER_IDENTITY" -n "$SIGNATURE_NAMESPACE" -s "$SIGNATURE" < "$ARCHIVE"
mkdir -p "$WORK/source"
tar -xzf "$ARCHIVE" --strip-components=1 -C "$WORK/source"
[[ -f "$WORK/source/install.sh" ]] || { echo 'Verified release archive is missing install.sh.' >&2; exit 1; }
bash "$WORK/source/install.sh"
