"""Reversible lab pause of only the named legacy Mesh routing units."""
import fcntl
import json
import os
from pathlib import Path
import re
import stat

from mesh_wg_profile import require_legacy_pause_opt_in
from mesh_wg_retirement import _read
from mesh_wg_route_manager import _durable_replace, _run
from mesh_wg_route_profile import verify_live_generation

_LOCK=Path("/run/tunnelmgr-netstate/mesh-ipsec-locks/mesh-wireguard-legacy-pause.lock")
_BGP="tunnelmgr-network@rmesh-bgp.service"
_ROUTES="tunnelmgr-network@rmesh-routes.service"
_BIRD="tunnelmgr-mesh-routing.service"


def _replacement(directory):
    address=json.loads(_read(directory/"rmesh-wg-route-address.json"))
    selector=json.loads(_read(directory/"rmesh-wg-route-select.json"))
    if not isinstance(address.get("borrowed"),dict):
        raise ValueError("An exact borrowed legacy Mesh address is required")
    if not verify_live_generation(address,selector):
        raise ValueError("Static WireGuard forwarding is not verified")
    return address


def _old_profiles(directory):
    bgp=json.loads(_read(directory/"rmesh-bgp.json"))
    routes=json.loads(_read(directory/"rmesh-routes.json"))
    dependencies=routes.get("requires")
    if (bgp.get("kind")!="mesh-bgp" or routes.get("kind")!="routes"
            or routes.get("routes")!=[] or not isinstance(dependencies,list) or not dependencies
            or not all(isinstance(item,str) and re.fullmatch(r"rmesh-ipsec-[a-z0-9_-]{1,36}",item)
                       for item in dependencies)
            or not isinstance(bgp.get("bird_conf"),str)):
        raise ValueError("These are not the dedicated legacy Mesh routing profiles")
    return {"bgp":bgp,"routes":routes}


def _verify(directory,old):
    if _old_profiles(directory)!=old:
        raise ValueError("The original Mesh routing profiles changed")
    new=_replacement(directory)
    source,pool=(new["manifest"][key] for key in ("source","pool"))
    if any(p.get("mesh_ip")!=source or p.get("mesh_pool")!=pool for p in old.values()):
        raise ValueError("The replacement does not preserve the original Mesh IP")
    return new["token"]


def _state(unit):
    return _run("show","-p","ActiveState","--value",unit)


def _rollback(directory,old):
    if _old_profiles(directory)!=old:
        raise ValueError("The original Mesh routing profiles changed before restore")
    # Keep the new IP and selector in place until the previous route service
    # is functional. These unit names never target shared bird.service.
    for unit in (_ROUTES,_BGP):
        if _state(unit)!="active":
            _run("start",unit)
    if (any(_state(unit)!="active" for unit in (_ROUTES,_BGP,_BIRD))
            or _run("show","-p","UnitFileState","--value",_BIRD)!="enabled"):
        raise RuntimeError("The dedicated legacy Mesh routing is not restored")


def _receipt_path(directory):
    parent=directory.parent/"mesh-wireguard-retired"
    parent.mkdir(mode=0o700,exist_ok=True)
    metadata=parent.lstat()
    if not stat.S_ISDIR(metadata.st_mode) or metadata.st_mode&0o077 or metadata.st_uid!=os.geteuid():
        raise ValueError("The legacy Mesh pause journal directory is not private")
    return parent/"routing-pause.json"


def pause(directory):
    """Stop only the dedicated old routing, keeping old files and IP untouched."""
    require_legacy_pause_opt_in()
    with _LOCK.open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        return _pause_locked(directory)


def _pause_locked(directory):
    old=_old_profiles(directory)
    token=_verify(directory,old)
    receipt_path=_receipt_path(directory)
    if receipt_path.exists():
        receipt=json.loads(_read(receipt_path))
        if (receipt==dict(token=token,old=old,phase="paused")
                and all(_state(unit)=="inactive" for unit in (_ROUTES,_BGP,_BIRD))):
            return {"ok":True,"paused":True,"rollback_saved":True}
        if receipt!=dict(token=token,old=old,phase="restored"):
            raise ValueError("A previous legacy pause requires recovery")
    if (any(_state(unit)!="active" for unit in (_ROUTES,_BGP,_BIRD))
            or _run("show","-p","UnitFileState","--value",_BIRD)!="enabled"):
        raise ValueError("The active dedicated legacy Mesh routing is not confirmed")
    cfg=directory.parent/"mesh"/"bird.conf"
    # Owned runtime config must match the stored Mesh policy exactly.
    if _read(cfg,allow_group_read=True).decode()!=old["bgp"]["bird_conf"]:
        raise ValueError("The running BIRD configuration is not the saved Mesh policy")
    journal=dict(token=token,old=old,phase="pending")
    _durable_replace(receipt_path,journal)
    try:
        # Keep both profile JSONs, so both existing ExecStop paths preserve
        # the loopback /32 and the IPv4 forwarding setting.
        _run("stop",_BGP)
        if _state(_BGP)!="inactive" or _state(_BIRD)!="inactive":
            raise RuntimeError("The dedicated legacy BIRD is not confirmed stopped")
        _verify(directory,old)
        _run("stop",_ROUTES)
        if _state(_ROUTES)!="inactive":
            raise RuntimeError("The dedicated legacy route service is not confirmed stopped")
        _verify(directory,old)
        _durable_replace(receipt_path,{**journal,"phase":"paused"})
    except Exception:
        try:
            _rollback(directory,old)
            _durable_replace(receipt_path,{**journal,"phase":"restored"})
        except Exception:
            raise RuntimeError("Legacy Mesh pause failed; saved journal needs recovery") from None
        raise RuntimeError("Legacy Mesh pause failed; prior routing restored") from None
    return {"ok":True,"paused":True,"rollback_saved":True}


def restore(directory):
    require_legacy_pause_opt_in()
    with _LOCK.open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        receipt_path=_receipt_path(directory)
        try:
            boot=json.loads(_read(receipt_path.with_name("wireguard-boot.json")))
        except FileNotFoundError:
            pass
        else:
            if not isinstance(boot,dict) or boot.get("phase")!="restored":
                raise ValueError("Disarm the WireGuard Mesh boot policy before restoring legacy routing")
        receipt=json.loads(_read(receipt_path))
        if (not isinstance(receipt,dict) or set(receipt)!={"old","token","phase"}
                or receipt["phase"] not in {"pending","paused","restored"}):
            raise ValueError("Unknown legacy Mesh pause receipt")
        _rollback(directory,receipt["old"])
        _durable_replace(receipt_path,{**receipt,"phase":"restored"})
        return {"ok":True,"restored":True}
