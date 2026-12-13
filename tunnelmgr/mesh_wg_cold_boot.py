"""Reconstruct an attested Mesh lease after a cold start, in the lab only."""
import argparse
import fcntl
import hashlib
import os
import json
from pathlib import Path
import re
import tempfile

from mesh_wg_legacy_switch import (
    _BGP, _BIRD, _ROUTES, _LOCK as PAUSE_LOCK, _old_profiles, _receipt_path, _state,
)
from mesh_wg_migration import is_cold
from mesh_wg_route_manager import _durable_replace, _run
from mesh_wg_profile import _require_marker, require_lab_opt_in, require_legacy_pause_opt_in, validate as validate_link
from mesh_wg_retirement import _archive, _fsync_dir, _read
from mesh_wg_route_host import (
    _addresses, _identity, _links, require_host_address, select_host, stage_host,
)
from mesh_wg_route_profile import _runtime, validate
from mesh_wg_route_stage import (
    _matching_routes, _rule_inventory, _rules, route_specs, stage_route_table, verify_selected_table,
)

_BOOT_GATE=Path('/etc/tunnelmgr/mesh-wireguard-cold-recovery-experimental')
_FORWARD=Path('/proc/sys/net/ipv4/ip_forward')
_RECOVERY="tunnelmgr-mesh-wireguard-recovery.service"
_SWITCH=(_ROUTES,_BGP,_RECOVERY)
_TARGET={_ROUTES:"disabled",_BGP:"disabled",_RECOVERY:"enabled"}
_OLD_ROUTING={"bgp":"rmesh-bgp","routes":"rmesh-routes"}


def _unit_file_state(unit):
    return _run("show","-p","UnitFileState","--value",unit)


def _boot_status():
    return {unit:_unit_file_state(unit) for unit in _SWITCH}


def _load_enrollment(path,address):
    try:
        journal=json.loads(_read(path))
    except FileNotFoundError:
        return None
    if (not isinstance(journal,dict) or set(journal)!={"token","before","phase"}
            or journal["token"]!=address["token"]
            or journal["phase"] not in ("pending","armed","disarming","restored")
            or not isinstance(journal["before"],dict)
            or set(journal["before"])!=set(_SWITCH)
            or journal["before"][_RECOVERY]!="disabled"
            or any(value not in ("enabled","disabled") for value in journal["before"].values())):
        raise ValueError("The WireGuard Mesh boot journal does not match this lease")
    return journal


def _check_boot_links(directory,address):
    if (directory/"rmesh-wg-route-address.pending").exists():
        raise ValueError("Complete the pending Mesh route change before boot enrollment or recovery")
    for route_id in ("rmesh-wg-route-address","rmesh-wg-route-select"):
        if _unit_file_state("tunnelmgr-network@"+route_id+".service")!="disabled":
            raise ValueError("The independent route test units must not run at boot")
    for device in sorted({r["device"] for r in address["manifest"]["routes"]}):
        ident="rmesh-wg-"+device.removeprefix("amw")
        profile=json.loads(_read(directory/(ident+".json")))
        validate_link(profile,ident)
        unit="tunnelmgr-network@"+ident+".service"
        if (_unit_file_state(unit)!="enabled" or _state(unit)!="active"):
            raise ValueError("An owned WireGuard link is not ready and enabled for boot")


def _preflight():
    if any(_state(unit)!="inactive" for unit in (_BGP,_ROUTES,_BIRD)):
        raise ValueError("Dedicated legacy routing is not paused")
    if _unit_file_state(_BIRD)!="disabled":
        raise ValueError("Dedicated legacy BIRD is not disabled at boot")


def _check_forwarding():
    if _FORWARD.read_text().strip()!="1":
        raise ValueError("Mesh startup needs existing IPv4 forwarding; system settings were not changed")


def _set_states(target):
    # Enable recovery before disabling the legacy wrappers; reverse that ordering
    # when restoring. Never start, stop, mask or modify any runtime service.
    order=(_RECOVERY,_ROUTES,_BGP) if target[_RECOVERY]=="enabled" else _SWITCH
    for unit in order:
        observed=_unit_file_state(unit)
        if observed not in ("enabled","disabled"):
            raise ValueError("Unexpected Mesh unit enablement; the boot journal was kept")
        if observed!=target[unit]:
            _run("enable" if target[unit]=="enabled" else "disable",unit)
    if _boot_status()!=target:
        raise RuntimeError("The selected Mesh boot policy was not verified")


def _enroll(directory,address,path,call,read_table):
    journal=_load_enrollment(path,address)
    if journal and journal["phase"] in ("pending","disarming"):
        raise ValueError("Finish the interrupted Mesh boot transaction using disarm first")
    _preflight()
    if address.get("borrowed"):
        _check_forwarding()
    _check_boot_links(directory,address)
    args={key:address[key] for key in ("token","manifest","table","priority")}
    args["borrowed"]=address.get("borrowed")
    require_host_address(call,**args)
    if not verify_selected_table(call,manifest=args["manifest"],table=args["table"],
                                 priority=args["priority"],read_table=read_table):
        raise ValueError("The replacement WireGuard routing is not selected")
    before=_boot_status()
    if journal and journal["phase"]=="armed":
        if before!=_TARGET:
            raise ValueError("The armed Mesh boot policy changed")
        return {"ok":True,"armed":True}
    if (before[_RECOVERY]!="disabled"
            or any(value not in ("enabled","disabled") for value in before.values())
            or (not address.get("borrowed") and any(before[unit]!="disabled" for unit in (_ROUTES,_BGP)))):
        raise ValueError("Mesh boot units are missing or configured unexpectedly")
    journal={"token":address["token"],"before":before,"phase":"pending"}
    _durable_replace(path,journal)
    try:
        _set_states(_TARGET)
        _durable_replace(path,{**journal,"phase":"armed"})
    except Exception:
        try:
            _set_states(before)
            _durable_replace(path,{**journal,"phase":"restored"})
        except Exception:
            raise RuntimeError("Mesh boot enrollment failed; use disarm to recover its journal") from None
        raise RuntimeError("Mesh boot enrollment failed; original boot policy restored") from None
    return {"ok":True,"armed":True}


def _disarm(address,path):
    journal=_load_enrollment(path,address)
    if journal is None:
        if _unit_file_state(_RECOVERY)!="disabled":
            raise ValueError("Mesh recovery has unexpected boot enablement")
        return {"ok":True,"armed":False}
    if journal["phase"]=="restored":
        if _boot_status()!=journal["before"]:
            raise ValueError("The restored Mesh boot policy changed")
        return {"ok":True,"armed":False}
    _durable_replace(path,{**journal,"phase":"disarming"})
    _set_states(journal["before"])
    _durable_replace(path,{**journal,"phase":"restored"})
    return {"ok":True,"armed":False}


def _paused_receipt(directory,address):
    path=_receipt_path(directory)
    receipt=json.loads(_read(path))
    if (not isinstance(receipt,dict) or set(receipt)!={"old","phase","token"}
            or receipt["phase"]!="paused" or receipt["token"]!=address["token"]
            or not isinstance(receipt["old"],dict) or set(receipt["old"])!=set(_OLD_ROUTING)):
        raise ValueError("An exact paused legacy Mesh receipt is required")
    manifest=address["manifest"]
    if any(not isinstance(p,dict) or p.get("mesh_ip")!=manifest["source"]
           or p.get("mesh_pool")!=manifest["pool"] for p in receipt["old"].values()):
        raise ValueError("The boot lease would change a previous Mesh IP")
    return receipt,path.with_name("routing-archive.json")


def _archive_records(directory,address,receipt,path):
    try:
        archived=json.loads(_read(path))
    except FileNotFoundError:
        return None
    if (not isinstance(archived,dict) or set(archived)!={"token","digests"}
            or archived["token"]!=address["token"] or not isinstance(archived["digests"],dict)
            or set(archived["digests"])!=set(_OLD_ROUTING)):
        raise ValueError("The archived Mesh routing receipt does not match the boot lease")
    records={}
    for key,ident in _OLD_ROUTING.items():
        digest=archived["digests"][key]
        if not isinstance(digest,str) or not re.fullmatch(r"[a-f0-9]{64}",digest):
            raise ValueError("Invalid archived Mesh routing digest")
        raw=_read(path.parent/(ident+"."+digest+".json"))
        if hashlib.sha256(raw).hexdigest()!=digest or json.loads(raw)!=receipt["old"][key]:
            raise ValueError("The archived Mesh routing record failed verification")
        live=directory/(ident+".json")
        if (live.exists() or live.is_symlink()) and _read(live)!=raw:
            raise ValueError("A live Mesh routing record disagrees with the archive")
        records[live]=raw
    return records


def _archive_routing(directory,address):
    receipt,path=_paused_receipt(directory,address)
    # Never try to shut down or retire a live or unrecognized XFRM profile here.
    if any(p.stem not in _OLD_ROUTING.values()
           and not re.fullmatch(r"rmesh-wg-(?:[a-f0-9]{8}|route-address|route-select)",p.stem)
           for p in directory.glob("rmesh-*.json")):
        raise ValueError("Other legacy Mesh records must be verified cold and retired separately")
    records=_archive_records(directory,address,receipt,path)
    if records is None:
        raw_by_kind={key:_read(directory/(ident+".json")) for key,ident in _OLD_ROUTING.items()}
        if {key:json.loads(raw) for key,raw in raw_by_kind.items()}!=receipt["old"]:
            raise ValueError("Legacy Mesh profiles disagree with the pause receipt")
        for key,ident in _OLD_ROUTING.items():
            _archive(path.parent,ident,raw_by_kind[key])
        # Persist the independent boot witness before removing either old file.
        _durable_replace(path,{"token":address["token"],
                               "digests":{key:hashlib.sha256(raw).hexdigest()
                                          for key,raw in raw_by_kind.items()}})
        records=_archive_records(directory,address,receipt,path)
        if records is None:raise RuntimeError("The routing archive could not be verified")
    for live,raw in records.items():
        try:
            if _read(live)!=raw:
                raise ValueError("Legacy Mesh profile changed during archive")
        except FileNotFoundError:
            continue
        live.unlink()
        _fsync_dir(directory)
    return {"ok":True,"routing_retired":True,"rollback_saved":True}


def _restore_routing_files(directory,address):
    receipt,path=_paused_receipt(directory,address)
    records=_archive_records(directory,address,receipt,path)
    if records is None:
        if _old_profiles(directory)!=receipt["old"]:
            raise ValueError("Original Mesh routing profiles do not match")
        return {"ok":True,"routing_files_restored":True}
    for live,raw in records.items():
        if not (live.exists() or live.is_symlink()):
            with tempfile.NamedTemporaryFile("wb",dir=directory,delete=False) as pending:
                try:
                    pending.write(raw)
                    pending.flush()
                    os.fsync(pending.fileno())
                    try:os.link(pending.name,live)
                    except FileExistsError:pass
                finally:
                    Path(pending.name).unlink(missing_ok=True)
        if _read(live)!=raw:
            raise ValueError("A live Mesh routing profile prevents an exact restore")
    _fsync_dir(directory)
    return {"ok":True,"routing_files_restored":True}


def _load_lease(directory):
    address=json.loads(_read(directory/"rmesh-wg-route-address.json"))
    selector=json.loads(_read(directory/"rmesh-wg-route-select.json"))
    validate(address,"rmesh-wg-route-address")
    validate(selector,"rmesh-wg-route-select")
    if address!={**selector,"kind":"mesh-wg-route-address"}:
        raise ValueError("The saved Mesh address and selector do not match")
    pause=directory.parent/"mesh-wireguard-retired"/"routing-pause.json"
    if not address.get("borrowed"):
        if pause.exists() or pause.is_symlink():
            raise ValueError("Fresh Mesh boot cannot coexist with an unretired legacy Mesh")
        for p in directory.glob("rmesh-*.json"):
            if p.stem in ("rmesh-wg-route-address","rmesh-wg-route-select") or re.fullmatch(r"rmesh-wg-[a-f0-9]{8}",p.stem):
                continue
            if (not re.fullmatch(r"rmesh-ipsec-[a-z0-9_-]{1,36}",p.stem)
                    or not is_cold(p.stem,json.loads(_read(p)))):
                raise ValueError("Fresh Mesh boot cannot coexist with unretired legacy routing or unverified IPsec")
        return address
    receipt,path=_paused_receipt(directory,address)
    archived=_archive_records(directory,address,receipt,path)
    if archived is None and _old_profiles(directory)!=receipt["old"]:
        raise ValueError("An exact paused legacy Mesh receipt is required")
    return address


def _boot_operation(directory,action,*,expected_token=None):
    _require_marker(_BOOT_GATE,"The WireGuard Mesh cold recovery")
    with PAUSE_LOCK.open("a") as pause_lock:
        fcntl.flock(pause_lock,fcntl.LOCK_EX)
        with _runtime() as (call,read_table):
            address=_load_lease(directory)
            if expected_token is not None and address["token"]!=expected_token:
                raise ValueError("The requested boot enrollment is not this Mesh generation")
            if address.get("borrowed"):
                require_legacy_pause_opt_in()
            else:
                require_lab_opt_in()
            path=_receipt_path(directory).with_name("wireguard-boot.json")
            if action=="arm":
                return _enroll(directory,address,path,call,read_table)
            if action=="disarm":
                if address.get("borrowed"):
                    receipt,_=_paused_receipt(directory,address)
                    try:
                        old=_old_profiles(directory)
                    except FileNotFoundError:
                        old=None
                    if old!=receipt["old"]:
                        raise ValueError("Restore the exact old routing records before disarming")
                return _disarm(address,path)
            journal=_load_enrollment(path,address)
            if not journal or journal["phase"]!="armed" or _boot_status()!=_TARGET:
                raise ValueError("The exact WireGuard Mesh boot policy is not armed")
            _preflight()
            if action=="restore-routing-files":
                if not address.get("borrowed"):
                    raise ValueError("This operation requires an exact borrowed Mesh address")
                return _restore_routing_files(directory,address)
            if address.get("borrowed"):
                _check_forwarding()
            _check_boot_links(directory,address)
            if action=="archive-routing":
                if not address.get("borrowed"):
                    raise ValueError("This operation requires an exact borrowed Mesh address")
                args={key:address[key] for key in ("token","manifest","table","priority","borrowed")}
                require_host_address(call,**args)
                if not verify_selected_table(call,manifest=args["manifest"],table=args["table"],
                                             priority=args["priority"],read_table=read_table):
                    raise ValueError("The replacement WireGuard routing is not selected")
                return _archive_routing(directory,address)
            return reconstruct(address,call,read_table)


def rpc(directory,request,ident):
    """Privileged adapter: only the exact persisted generation can change boot."""
    actions={"mesh-wg-boot-arm":"arm","mesh-wg-boot-disarm":"disarm"}
    token=request.get("token")
    if (ident!="rmesh-wg-route-address" or request.get("id")!=ident
            or request.get("op")!="profile" or request.get("group")!="network"
            or set(request)!={"op","group","id","action","token"}
            or request.get("action") not in actions
            or not isinstance(token,str) or not re.fullmatch(r"[a-f0-9]{24}",token)):
        raise ValueError("An exact Mesh address lease token is required")
    result=_boot_operation(directory,actions[request["action"]],expected_token=token)
    return {**result,"token":token}


def recover(directory):
    return _boot_operation(directory,"recover")


def reconstruct(address,call,read_table):
    validate(address,"rmesh-wg-route-address")
    manifest,borrowed=address["manifest"],address.get("borrowed")
    args={key:address[key] for key in ("token","manifest","table","priority")}
    args["borrowed"]=borrowed
    table,priority=args["table"],args["priority"]
    specs=route_specs(manifest,table)
    # Verify a staged-or-active table before repairing any live source.
    if _rules(call,priority):
        require_host_address(call,**args)
        if not verify_selected_table(call,manifest=manifest,table=table,
                                     priority=priority,read_table=read_table):
            raise ValueError("The live Mesh table does not match its saved boot lease")
        return {"ok":True,"recovered":False}

    if any(str(rule.get("table"))==str(table) for rule in _rule_inventory(call)):
        raise ValueError("An unrelated policy rule uses the saved Mesh table")
    links=_links(call)
    if borrowed is not None:
        lo=[row for row in links if row.get("ifname")=="lo"]
        if (len(lo)!=1 or lo[0].get("ifindex")!=borrowed["ifindex"]
                or lo[0].get("link_type")!="loopback" or "UP" not in lo[0].get("flags",[])):
            raise ValueError("The attested legacy loopback is not ready")
    for route in manifest["routes"]:
        dev=route["device"]
        owned=[row for row in links if row.get("ifname")==dev]
        if (len(owned)!=1 or owned[0].get("ifalias")!="avamesh-wg:"+dev
                or (owned[0].get("linkinfo") or {}).get("info_kind")!="wireguard"
                or "UP" not in owned[0].get("flags",[])):
            raise ValueError("A required owned WireGuard link is not ready")

    observed=read_table(table)
    if observed!=[] and _matching_routes(observed,manifest,table)!=set(range(len(specs))):
        raise ValueError("A partially populated Mesh table requires recovery")
    ip=manifest["source"]
    matches=[row for row in _addresses(call) if row[1]==ip]
    if borrowed is None:
        dev,_=_identity(args["token"],manifest,table,priority)
        owned=[row for row in links if row.get("ifname")==dev]
        if not owned and not matches and observed==[]:
            stage_host(call,read_table=read_table,**args)
        else:
            require_host_address(call,**args)
            if len(owned)!=1 or "UP" not in owned[0].get("flags",[]):
                raise ValueError("The owned Mesh address device is not ready")
            if observed==[]:
                stage_route_table(call,manifest=manifest,table=table,read_table=read_table)
        select_host(call,read_table=read_table,**args)
        return {"ok":True,"recovered":True}

    if not matches:
        # Never replace or delete a live address, including on failure.
        call(("-4","addr","add",ip+"/32","dev","lo"))
    elif matches!=[("lo",ip,32)]:
        raise ValueError("The saved Mesh IP is already owned by another address binding")
    require_host_address(call,**args)
    if observed==[]:
        stage_host(call,read_table=read_table,**args)
    select_host(call,read_table=read_table,**args)
    return {"ok":True,"recovered":True}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action",choices=("arm","disarm","recover","archive-routing","restore-routing-files"),nargs="?",default="recover")
    result=_boot_operation(Path("/etc/tunnelmgr/network"),parser.parse_args().action)
    print(json.dumps(result))
