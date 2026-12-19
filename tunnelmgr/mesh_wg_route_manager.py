"""Manage the two owned route service profiles only on opt-in lab nodes."""
import fcntl
import json
import os
from pathlib import Path
import subprocess
import tempfile

from mesh_wg_profile import require_lab_opt_in, require_migration_opt_in
from mesh_wg_route_profile import (
    _IDS, apply, read_legacy_address, reconcile_address_routes, validate, verify_live_generation,
)
from mesh_wg_route_stage import destination_route_manifest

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
    pending_path=path.parent/"rmesh-wg-route-address.pending"
    if verb in ("validate","create","start","mesh-route-reconcile"):
        require_lab_opt_in()
    if verb in ("validate","create"):
        cfg=req.get("config")
        validate(cfg,ident)
        if cfg.get("borrowed") is not None:
            require_migration_opt_in()
            _require_saved_address(path.parent,cfg)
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
    if verb=="mesh-route-reconcile":
        if ident!="rmesh-wg-route-address":
            raise ValueError("Only the address lease can reconcile selected routes")
        return _reconcile(req,path,current,pending_path)
    if verb in ("start","stop","delete") and pending_path.exists():
        raise ValueError("Recover the pending Mesh route change first")
    if verb=="read":
        return {"config":current}
    if verb=="status":
        return {"ok":True,"output":_run("show","-p","ActiveState","-p","Result",unit)}
    if verb=="start":
        if current.get("borrowed") is not None:
            require_migration_opt_in()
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



def _durable_replace(path,value):
    with tempfile.NamedTemporaryFile("w",dir=path.parent,delete=False) as pending:
        try:
            json.dump(value,pending)
            pending.flush()
            os.fsync(pending.fileno())
            os.replace(pending.name,path)
            _sync_parent(path)
        finally:
            Path(pending.name).unlink(missing_ok=True)


def _sync_parent(path):
    directory=os.open(path.parent,os.O_RDONLY | os.O_DIRECTORY)
    try:os.fsync(directory)
    finally:os.close(directory)


def _reconcile(req,path,current,pending_path):
    if not {"previous","prefix","replacement"}<=req.keys():
        raise ValueError("Mesh reconcile requires an exact destination change")
    previous=req["previous"]
    validate(previous,"rmesh-wg-route-address")
    prefix=req.get("prefix")
    replacement=req.get("replacement")
    candidate={**previous,"manifest":destination_route_manifest(
        previous["manifest"],previous["table"],prefix,replacement)}
    receipt=dict(previous=previous,candidate=candidate,prefix=prefix,replacement=replacement)
    pending=_read(pending_path)
    # No other edit/remove may proceed while this receipt exists.
    if pending is not None and pending!=receipt:
        raise ValueError("A different Mesh route change needs recovery")
    if current not in (previous,candidate):
        raise ValueError("The saved Mesh route lease changed before reconcile")
    selector=path.parent/"rmesh-wg-route-select.json"
    old_selector={**previous,"kind":"mesh-wg-route-select"}
    new_selector={**candidate,"kind":"mesh-wg-route-select"}
    if _read(selector) not in (old_selector,new_selector):
        raise ValueError("The saved Mesh selector does not match the route lease")
    if pending is None and current==candidate and current!=previous:
        if _read(selector)!=new_selector:
            raise ValueError("The completed Mesh selector does not match")
        reconcile_address_routes(candidate,candidate,prefix,replacement)
        return {"ok":True,"config":candidate}
    if pending is None:
        # A reboot may leave valid saved profiles but no live address or table.
        # Do not strand their next start behind a receipt for a write we cannot begin.
        # An existing receipt is different: preserve it for exact replay.
        if not verify_live_generation(previous,old_selector):
            raise ValueError("Restore the active Mesh address and selector before changing routes")
        _durable_replace(pending_path,receipt)
    # On a lost acknowledgment the exact same request must observe and
    # finalize an already-live change (or retry only proven old state).
    reconcile_address_routes(previous,candidate,prefix,replacement)
    _durable_replace(path,candidate)
    # Keep selector configuration consistent so a later valid restart is
    # possible. A missing or unrelated selector never gets overwritten.
    current_selector=_read(selector)
    if current_selector not in (old_selector,new_selector):
        raise ValueError("The saved Mesh selector changed during reconcile")
    if current_selector!=new_selector:
        _durable_replace(selector,new_selector)
    pending_path.unlink()
    _sync_parent(pending_path)
    return {"ok":True,"config":candidate}


def _require_saved_address(directory,config):
    # A caller cannot turn an arbitrary local /32 into a migration address.
    # Require both exact managed legacy records to agree with the new lease.
    for ident,kind in (("rmesh-bgp","mesh-bgp"),("rmesh-routes","routes")):
        old=_read(directory/(ident+".json"))
        if (not isinstance(old,dict) or old.get("kind")!=kind
                or old.get("mesh_ip")!=config["manifest"]["source"]
                or old.get("mesh_pool")!=config["manifest"]["pool"]):
            raise ValueError("The original managed Mesh address is not attested")


def attest_legacy_address(directory):
    """Return only the old Mesh IP lease; do not expose old profile contents."""
    require_migration_opt_in()
    with _LOCK.open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        return _attest_locked(directory)


def _attest_locked(directory):
    old=_read(directory/"rmesh-routes.json")
    if not isinstance(old,dict) or old.get("kind")!="routes":
        raise ValueError("The original managed Mesh routes are unavailable")
    manifest=dict(source=old.get("mesh_ip"),pool=old.get("mesh_pool"),
                  terminal="unreachable",routes=[])
    _require_saved_address(directory,{"manifest":manifest})
    for ident in ("rmesh-routes","rmesh-bgp"):
        if _run("show","-p","ActiveState","--value",f"tunnelmgr-network@{ident}.service")!="active":
            raise ValueError("An active managed legacy Mesh source is not confirmed")
    lease=read_legacy_address(manifest)
    _require_saved_address(directory,{"manifest":manifest})
    return {"ok":True,"borrowed":lease,"pool":manifest["pool"]}
