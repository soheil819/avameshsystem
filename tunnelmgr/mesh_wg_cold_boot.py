"""Reconstruct an attested Mesh lease after a cold start, in the lab only."""
import fcntl
import json
from pathlib import Path

from mesh_wg_legacy_switch import _BGP, _BIRD, _ROUTES, _LOCK as PAUSE_LOCK, _old_profiles, _state
from mesh_wg_profile import _require_marker, require_legacy_pause_opt_in
from mesh_wg_retirement import _read
from mesh_wg_route_host import (
    _addresses, _links, require_host_address, select_host, stage_host,
)
from mesh_wg_route_profile import _runtime, validate
from mesh_wg_route_stage import _matching_routes, _rule_inventory, _rules, route_specs, verify_selected_table

_BOOT_GATE=Path('/etc/tunnelmgr/mesh-wireguard-cold-recovery-experimental')
_FORWARD=Path('/proc/sys/net/ipv4/ip_forward')


def _load_lease(directory):
    receipt=json.loads(_read(directory.parent/"mesh-wireguard-retired"/"routing-pause.json"))
    if (not isinstance(receipt,dict) or set(receipt)!={"old","phase","token"}
            or receipt["phase"]!="paused" or _old_profiles(directory)!=receipt["old"]):
        raise ValueError("An exact paused legacy Mesh receipt is required")
    address=json.loads(_read(directory/"rmesh-wg-route-address.json"))
    selector=json.loads(_read(directory/"rmesh-wg-route-select.json"))
    validate(address,"rmesh-wg-route-address")
    validate(selector,"rmesh-wg-route-select")
    if (address!={**selector,"kind":"mesh-wg-route-address"} or not address.get("borrowed")
            or address["token"]!=receipt["token"]):
        raise ValueError("The boot lease does not match the previous Mesh pause")
    manifest=address["manifest"]
    if any(p.get("mesh_ip")!=manifest["source"] or p.get("mesh_pool")!=manifest["pool"]
           for p in receipt["old"].values()):
        raise ValueError("The boot lease would change a previous Mesh IP")
    return address


def recover(directory):
    require_legacy_pause_opt_in()
    _require_marker(_BOOT_GATE,"The WireGuard Mesh cold recovery")
    with PAUSE_LOCK.open("a") as pause_lock:
        fcntl.flock(pause_lock,fcntl.LOCK_EX)
        with _runtime() as (call,read_table):
            address=_load_lease(directory)
            if any(_state(unit)!="inactive" for unit in (_BGP,_ROUTES,_BIRD)):
                raise ValueError("Dedicated legacy routing is not paused")
            if _FORWARD.read_text().strip()!="1":
                raise ValueError("Mesh startup needs existing IPv4 forwarding; system settings were not changed")
            return reconstruct(address,call,read_table)


def reconstruct(address,call,read_table):
    validate(address,"rmesh-wg-route-address")
    manifest,borrowed=address["manifest"],address.get("borrowed")
    if borrowed is None:
        raise ValueError("Cold recovery requires an attested previous IP")
    args={key:address[key] for key in ("token","manifest","table","priority","borrowed")}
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
    recover(Path("/etc/tunnelmgr/network"))
