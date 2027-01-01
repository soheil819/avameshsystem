"""Guarded per-node host actions for the opt-in static WireGuard Mesh.

The caller supplies the exact manifest from a persistent, exclusive lease.
No operation touches an existing non-Mesh interface, address, or table.
"""
from ipaddress import IPv4Address
import json
import re

from mesh_wg_route_stage import (
    _rule_inventory, _rules, activate_selector, remove_candidate_table,
    remove_selector, route_specs, stage_route_table,
)


def _identity(token, manifest, table, priority):
    if (not isinstance(token,str) or not re.fullmatch(r"[a-f0-9]{24}",token)
            or type(priority) is not int or not 3200<=priority<=3799):
        raise ValueError("Invalid host reservation")
    route_specs(manifest,table)
    return "ama"+token[:12],"avamesh-address:"+token


def _links(call):
    rows=json.loads(call(("-json","-details","link","show")))
    if not isinstance(rows,list) or any(not isinstance(row,dict) for row in rows):
        raise ValueError("Cannot verify Mesh address devices")
    return rows


def _addresses(call):
    rows=json.loads(call(("-json","-4","addr","show")))
    if (not isinstance(rows,list) or any(
            not isinstance(row,dict) or not isinstance(row.get("addr_info"),list)
            or any(not isinstance(info,dict) for info in row["addr_info"])
            for row in rows)):
        raise ValueError("Cannot verify Mesh host addresses")
    return [(row.get("ifname"),info.get("local"),info.get("prefixlen"))
            for row in rows for info in row["addr_info"]]


def _assert_address(call, device, label, address, *, required):
    rows=[row for row in _links(call) if row.get("ifname")==device]
    if not rows:
        if required:
            raise ValueError("Mesh address device missing")
        return False
    if (len(rows)!=1 or rows[0].get("ifalias")!=label
            or (rows[0].get("linkinfo") or {}).get("info_kind")!="dummy"
            or rows[0].get("master")):
        raise ValueError("Mesh address device ownership changed")
    ips=_addresses(call)
    local=[row for row in ips if row[0]==device]
    expected=(device,address,32)
    if ((required and local!=[expected]) or (not required and local not in ([],[expected]))
            or any(item[1]==address and item[0]!=device for item in ips)):
        raise ValueError("Mesh address device has unexpected addresses")
    return True


def validate_borrowed(manifest,borrowed):
    if borrowed is None:
        return
    if (not isinstance(borrowed,dict) or set(borrowed)!={"device","ifindex","source"}
            or borrowed["device"]!="lo" or type(borrowed["ifindex"]) is not int
            or not 1<=borrowed["ifindex"]<=2147483647
            or borrowed["source"]!=manifest["source"]):
        raise ValueError("Invalid legacy Mesh address attestation")


def _assert_borrowed(call,manifest,borrowed):
    validate_borrowed(manifest,borrowed)
    matches=[row for row in _links(call) if row.get("ifname")=="lo"]
    if (len(matches)!=1 or matches[0].get("ifindex")!=borrowed["ifindex"]
            or matches[0].get("link_type")!="loopback" or "UP" not in matches[0].get("flags",[])):
        raise ValueError("The original Mesh loopback device changed")
    matching=[row for row in _addresses(call) if row[1]==manifest["source"]]
    if matching!=[("lo",manifest["source"],32)]:
        raise ValueError("The original Mesh IP is not uniquely bound to its loopback")


def attest_legacy_host_address(call,manifest):
    """Read the exact existing legacy Mesh binding without changing the host."""
    route_specs(manifest,54000)
    matches=[row for row in _links(call) if row.get("ifname")=="lo"]
    if len(matches)!=1:
        raise ValueError("The original Mesh loopback device is unavailable")
    lease=dict(device="lo",ifindex=matches[0].get("ifindex"),source=manifest["source"])
    _assert_borrowed(call,manifest,lease)
    return lease


def require_host_address(call,*,token,manifest,table,priority,borrowed=None):
    dev,label=_identity(token,manifest,table,priority)
    if borrowed is not None:
        _assert_borrowed(call,manifest,borrowed)
    else:
        _assert_address(call,dev,label,manifest["source"],required=True)


def stage_host(call, *, token, manifest, table, priority, read_table, borrowed=None):
    """Provision a fresh dummy /32 and an unselected candidate route table."""
    dev,label=_identity(token,manifest,table,priority)
    ip=str(IPv4Address(manifest["source"]))
    if borrowed is None:
        if (any(row.get("ifname")==dev for row in _links(call))
                or any(row[1]==ip for row in _addresses(call))):
            raise ValueError("Mesh host address or device already exists")
    else:
        _assert_borrowed(call,manifest,borrowed)
    if (read_table(table)!=[] or _rules(call,priority)
            or any(str(rule.get("table"))==str(table) for rule in _rule_inventory(call))):
        raise ValueError("Mesh candidate table or selector is not free")
    if borrowed is not None:
        # The legacy profile keeps ownership; neither stage nor rollback
        # writes even one address or link property on its loopback.
        stage_route_table(call,manifest=manifest,table=table,read_table=read_table)
        return "lo"
    # The caller records the lease before this call. If add succeeds but its
    # reply or the next alias write is lost, rollback refuses the unlabelled
    # device instead of guessing ownership.
    call(("link","add",dev,"type","dummy"))
    call(("link","set","dev",dev,"alias",label))
    call(("-4","addr","add",ip+"/32","dev",dev))
    call(("link","set","dev",dev,"up"))
    _assert_address(call,dev,label,ip,required=True)
    stage_route_table(call,manifest=manifest,table=table,read_table=read_table)
    return dev


def select_host(call, *, token, manifest, table, priority, read_table, borrowed=None):
    require_host_address(call,token=token,manifest=manifest,table=table,priority=priority,borrowed=borrowed)
    return activate_selector(call,manifest=manifest,table=table,priority=priority,read_table=read_table)


def unselect_host(call, *, token, manifest, table, priority, read_table, borrowed=None):
    _identity(token,manifest,table,priority)
    return remove_selector(call,pool=manifest["pool"],table=table,priority=priority)


def unstage_host(call, *, token, manifest, table, priority, read_table, borrowed=None):
    """Drop only leased routes and address after policy withdrawal is proven."""
    dev,label=_identity(token,manifest,table,priority)
    if borrowed is not None:
        validate_borrowed(manifest,borrowed)
        return remove_candidate_table(call,manifest=manifest,table=table,read_table=read_table)
    owned=_assert_address(call,dev,label,manifest["source"],required=False)
    count=remove_candidate_table(call,manifest=manifest,table=table,read_table=read_table)
    if owned:
        # Recheck after the route writes. The per-node lease excludes other
        # Mesh writers but is not assumed to license deleting foreign state.
        _assert_address(call,dev,label,manifest["source"],required=False)
        call(("link","del","dev",dev))
        if any(row.get("ifname")==dev for row in _links(call)):
            raise RuntimeError("Mesh address cleanup is unverified")
    return count
