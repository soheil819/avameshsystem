"""Retire only a cold legacy Mesh record after the replacement is verified."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import tempfile

from mesh_wg_migration import is_cold
from mesh_wg_profile import require_lab_opt_in
from mesh_wg_route_profile import verify_live_generation

_LOCK=Path("/run/tunnelmgr-netstate/mesh-ipsec-locks/mesh-wireguard-retire.lock")
_LIMIT=2*1024*1024


def _fsync_dir(path):
    fd=os.open(path,os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)


def _read(path,*,allow_group_read=False):
    fd=os.open(path,os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as stream:
        props=os.fstat(stream.fileno())
        if not stat.S_ISREG(props.st_mode) or props.st_uid!=os.geteuid() or props.st_mode&(0o037 if allow_group_read else 0o077):
            raise ValueError("A legacy Mesh record is not private")
        raw=stream.read(_LIMIT+1)
    if len(raw)>_LIMIT:
        raise ValueError("A legacy Mesh record is oversized")
    return raw


def _archive(directory,ident,raw):
    directory.mkdir(mode=0o700,exist_ok=True)
    metadata=directory.lstat()
    if not stat.S_ISDIR(metadata.st_mode) or metadata.st_uid!=os.geteuid() or metadata.st_mode&0o077:
        raise ValueError("The Mesh rollback directory is not private")
    digest=hashlib.sha256(raw).hexdigest()
    backup=directory/(ident+"."+digest+".json")
    if not backup.exists():
        with tempfile.NamedTemporaryFile("wb",dir=directory,delete=False) as pending:
            try:
                pending.write(raw)
                pending.flush()
                os.fsync(pending.fileno())
                try:os.link(pending.name,backup)
                except FileExistsError:pass
            finally:
                Path(pending.name).unlink(missing_ok=True)
    if _read(backup)!=raw:
        raise RuntimeError("The Mesh rollback copy did not verify")
    _fsync_dir(directory)
    _fsync_dir(directory.parent)


def retire(path,ident,expected):
    """No route writes, no link shutdown, and no strongSwan calls."""
    require_lab_opt_in()
    if (not isinstance(expected,dict) or expected.get("kind")!="ipsec-xfrm"
            or not re.fullmatch(r"rmesh-ipsec-[a-z0-9_-]{1,36}",ident)
            or path.name!=ident+".json"):
        raise ValueError("Only an exact legacy Mesh XFRM record can be retired")
    with _LOCK.open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        return _retire_locked(path,ident,expected)


def _retire_locked(path,ident,expected):
    raw=_read(path)
    if json.loads(raw)!=expected:
        raise ValueError("The legacy Mesh record changed before retirement")
    address_path=path.parent/"rmesh-wg-route-address.json"
    selector_path=path.parent/"rmesh-wg-route-select.json"
    address_raw=_read(address_path)
    selector_raw=_read(selector_path)
    address=json.loads(address_raw)
    selector=json.loads(selector_raw)
    if not verify_live_generation(address,selector):
        raise ValueError("The replacement WireGuard forwarding is not verified")
    if not is_cold(ident,expected):
        raise ValueError("The legacy Mesh record is active or unverified")
    _archive(path.parent.parent/"mesh-wireguard-retired",ident,raw)
    if _read(path)!=raw or not is_cold(ident,expected):
        raise ValueError("The legacy Mesh record changed during retirement")
    if (_read(address_path)!=address_raw or _read(selector_path)!=selector_raw
            or not verify_live_generation(address,selector)):
        raise ValueError("The replacement WireGuard forwarding changed during retirement")
    path.unlink()
    _fsync_dir(path.parent)
    return {"ok":True,"retired":True,"rollback_saved":True}
