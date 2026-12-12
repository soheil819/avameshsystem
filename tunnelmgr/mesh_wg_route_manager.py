"""Manage the two owned route service profiles only on opt-in lab nodes."""
import fcntl
import json
import os
from pathlib import Path
import subprocess
import tempfile

from mesh_wg_profile import require_lab_opt_in
from mesh_wg_route_profile import _IDS, apply, validate

PROFILE_IDS = frozenset(_IDS.values())
PROFILE_KINDS = frozenset(_IDS)
_LOCK = Path("/run/tunnelmgr-netstate/mesh-ipsec-locks/mesh-wireguard-profiles.lock")


def _read(path):
    if not path.exists():
        return None
    with path.open() as stream:
        return json.load(stream)


def _run(*args):
    result=subprocess.run(("/usr/bin/systemctl",*args),capture_output=True,
                          text=True,timeout=40)
    if result.returncode:
        raise RuntimeError(f"Static Mesh service did not complete: {args[0]}")
    return result.stdout.strip()


def manage(req,ident,path):
    if ident not in PROFILE_IDS:
        raise ValueError("Invalid owned Mesh route profile name")
    with _LOCK.open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        return _locked(req,ident,path)


def _locked(req,ident,path):
    verb=req["action"]
    current=_read(path)
    unit=f"tunnelmgr-network@{ident}.service"
    if verb in ("validate","create","start"):
        require_lab_opt_in()
    if verb in ("validate","create"):
        cfg=req.get("config")
        validate(cfg,ident)
        if verb=="validate":
            return {"ok":True}
        if current is not None:
            raise ValueError("Mesh route profile already exists")
        with tempfile.NamedTemporaryFile("w",dir=path.parent,delete=False) as pending:
            try:
                json.dump(cfg,pending)
                pending.flush()
                os.fsync(pending.fileno())
                # Create-only even if an external writer raced the preflight.
                os.link(pending.name,path)
            finally:
                Path(pending.name).unlink(missing_ok=True)
        return {"ok":True}
    if current is None:
        raise ValueError("Mesh route profile does not exist")
    validate(current,ident)
    if verb=="read":
        return {"config":current}
    if verb=="status":
        return {"ok":True,"output":_run("show","-p","ActiveState","-p","Result",unit)}
    if verb=="start":
        if ident=="rmesh-wg-route-select":
            expected={**current,"kind":"mesh-wg-route-address"}
            if _read(path.parent/"rmesh-wg-route-address.json")!=expected:
                raise ValueError("The selector does not match the saved address lease")
            dependency="tunnelmgr-network@rmesh-wg-route-address.service"
            if _run("show","-p","ActiveState","--value",dependency)!="active":
                raise ValueError("The Mesh address profile is not active")
        # Never enable these independent test units at boot.
        _run("start",unit)
        if _run("show","-p","ActiveState","--value",unit)!="active":
            raise ValueError("The static Mesh profile did not become active")
        return {"ok":True}
    if verb in ("stop","delete"):
        if req.get("previous")!=current:
            raise ValueError("The saved Mesh route lease changed before cleanup")
        _run("stop",unit)
        # A failed/inactive oneshot may not have called ExecStop.
        apply(current,False,ident)
        if verb=="delete":
            path.unlink()
        return {"ok":True}
    raise ValueError("Static Mesh lab profiles cannot be edited or restarted")
