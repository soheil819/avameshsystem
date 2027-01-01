"""Stage and select a dedicated candidate table for the isolated Mesh lab."""
from __future__ import annotations

import ipaddress
import json
import re

_ROUTE_DEVICE = re.compile(r"amw[a-f0-9]{8}")
_PRIVATE = tuple(ipaddress.IPv4Network(prefix) for prefix in
                 ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


def route_specs(manifest, table):
    """Compile explicit Linux routes for the caller's reserved candidate table."""
    if type(table) is not int or not 54000 <= table <= 54999:
        raise ValueError("Invalid candidate Mesh table")
    if (not isinstance(manifest, dict) or set(manifest) != {"source","pool","terminal","routes"}
            or manifest["terminal"] != "unreachable" or not isinstance(manifest["routes"],list)
            or len(manifest["routes"]) > 127):
        raise ValueError("Invalid candidate Mesh route manifest")
    source = ipaddress.IPv4Address(manifest["source"])
    pool = ipaddress.IPv4Network(manifest["pool"], strict=True)
    if source not in pool or not any(pool.subnet_of(p) for p in _PRIVATE):
        raise ValueError("Invalid candidate Mesh source or pool")
    tail = ("table", str(table), "proto", "185")
    specs = [("unreachable", str(pool), *tail)]
    destinations = set()
    for row in manifest["routes"]:
        if (not isinstance(row,dict) or set(row)!={"prefix","via","device","edge"}
                or not isinstance(row["device"],str) or not _ROUTE_DEVICE.fullmatch(row["device"])):
            raise ValueError("Candidate route is not bound to a Mesh device")
        prefix = ipaddress.IPv4Network(row["prefix"], strict=True)
        via = ipaddress.IPv4Address(row["via"])
        if (prefix.prefixlen != 32 or not prefix.subnet_of(pool) or source in prefix
                or prefix in destinations or via in pool or not any(via in p for p in _PRIVATE)):
            raise ValueError("Invalid explicit Mesh route")
        destinations.add(prefix)
        specs.append((str(prefix), "via", str(via), "dev", row["device"],
                      "onlink", "src", str(source), *tail))
    return tuple(specs)


def stage_route_table(call, *, manifest, table, read_table):
    """Stage an exclusively reserved empty table; caller must hold its lease.

    `read_table(table)` must return the actual table's rows, or raise on
    uncertainty. A confirmed nonempty table is never modified. The caller
    owns rule activation, reservation persistence and ambiguous-state recovery.
    """
    specs = route_specs(manifest, table)
    if read_table(table) != []:
        raise ValueError("Candidate Mesh table is not empty")
    for row in manifest["routes"]:
        rows = json.loads(call(("-json","-details","link","show","dev",row["device"])))
        if (not isinstance(rows,list) or len(rows)!=1 or rows[0].get("ifname")!=row["device"]
                or rows[0].get("ifalias")!="avamesh-wg:"+row["device"]
                or (rows[0].get("linkinfo") or {}).get("info_kind")!="wireguard"):
            raise ValueError("Candidate Mesh device ownership is not verified")
    added = []
    try:
        for spec in specs:
            call(("-4","route","add",*spec))
            added.append(spec)
    except Exception as error:
        failed = 0
        for spec in reversed(added):
            try:
                call(("-4","route","del",*spec))
            except Exception:
                failed += 1
        raise RuntimeError("Candidate Mesh route stage failed; inspect table before retrying"
                           + ("; cleanup incomplete" if failed else "")) from error
    return tuple(added)


def _rule_args(priority, pool, table):
    if (type(priority) is not int or not 3200 <= priority <= 3799
            or type(table) is not int or not 54000 <= table <= 54999):
        raise ValueError("Invalid candidate Mesh selector reservation")
    network = ipaddress.IPv4Network(pool, strict=True)
    if not any(network.subnet_of(p) for p in _PRIVATE):
        raise ValueError("Invalid candidate selector pool")
    return ("priority",str(priority),"to",str(network),"lookup",str(table),"protocol","185")


def _rule_inventory(call):
    rules = json.loads(call(("-4","-json","rule","show")))
    if not isinstance(rules,list) or any(not isinstance(row,dict) for row in rules):
        raise ValueError("Cannot verify Mesh policy inventory")
    return rules


def _rules(call, priority):
    return [row for row in _rule_inventory(call) if str(row.get("priority"))==str(priority)]


def _same_rule(row, table, pool):
    # iproute2 may serialize the destination address and prefix length
    # separately (dst + dstlen). Missing prefix lengths are not inferred.
    destination = row.get("dst")
    if "dstlen" in row:
        if not isinstance(destination,str) or "/" in destination or type(row["dstlen"]) is not int:
            return False
        destination = f"{destination}/{row['dstlen']}"
    return (row.get("src","all")=="all" and destination==pool
            and str(row.get("table"))==str(table) and str(row.get("protocol"))=="185"
            and row.get("flags",[])==[]
            and not set(row)-{"priority","src","dst","dstlen","table","protocol","flags"})


def activate_selector(call, *, manifest, table, priority, read_table):
    """Activate under the caller's node lease after exact candidate proof.

    If the add reply is ambiguous, inspect the kernel under the same lease
    before deciding what to do. Never replace a selector at this priority.
    """
    route_specs(manifest,table)
    selector = _rule_args(priority,manifest["pool"],table)
    kernel = read_table(table)
    if not isinstance(kernel,list) or len(kernel)!=len(manifest["routes"])+1:
        raise ValueError("Candidate table routes are not verified")
    if any(not isinstance(row,dict) for row in kernel):
        raise ValueError("Candidate table routes are not verified")
    terminal = [row for row in kernel if row.get("type")=="unreachable"
                and row.get("dst")==manifest["pool"] and str(row.get("protocol"))=="185"]
    if len(terminal)!=1:
        raise ValueError("Candidate fail-closed route is missing")
    for route in manifest["routes"]:
        destination = route["prefix"].split("/",1)[0]
        found=[row for row in kernel if row.get("dst") in (destination,route["prefix"])
               and row.get("gateway")==route["via"] and row.get("dev")==route["device"]
               and row.get("prefsrc")==manifest["source"] and str(row.get("protocol"))=="185"]
        if len(found)!=1:
            raise ValueError("Candidate route does not match the reserved WireGuard path")
    if _rules(call,priority):
        raise ValueError("Candidate policy priority is already owned")
    call(("-4","rule","add",*selector))
    installed = _rules(call,priority)
    if len(installed)!=1 or not _same_rule(installed[0],table,manifest["pool"]):
        raise RuntimeError("Selector state is uncertain; inspect before rollback")
    return True


def remove_selector(call, *, pool, table, priority):
    """Remove only the exact owned selector, reverting to previous policy."""
    selector = _rule_args(priority,pool,table)
    installed = _rules(call,priority)
    if not installed:
        return False
    if len(installed)!=1 or not _same_rule(installed[0],table,pool):
        raise ValueError("Candidate selector ownership changed; not removed")
    call(("-4","rule","del",*selector))
    if _rules(call,priority):
        raise RuntimeError("Selector withdrawal is not verified")
    return True


def remove_candidate_table(call, *, manifest, table, read_table):
    """Withdraw journaled routes after the selector is removed.

    Caller must hold the original lease, including an authoritative numeric
    table inventory. A partial write/lost reply is recoverable, but foreign
    entries or rules using the table block every delete.
    """
    specs = route_specs(manifest, table)
    if any(str(rule.get("table")) == str(table) for rule in _rule_inventory(call)):
        raise ValueError("Candidate table is still referenced by a policy rule")
    found = _matching_routes(read_table(table),manifest,table)
    for index in sorted(found, reverse=True):
        call(("-4","route","del",*specs[index]))
    if read_table(table) != []:
        raise RuntimeError("Candidate route withdrawal is not verified")
    return len(found)


def _matching_routes(rows, manifest, table):
    """Match only exact route entries from a validated manifest."""
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise ValueError("Candidate table inventory cannot be verified")
    found = set()
    for row in rows:
        if str(row.get("protocol")) != "185" or (
                "table" in row and str(row["table"]) != str(table)):
            raise ValueError("Candidate table contains an unrelated route")
        if (row.get("type") == "unreachable" and row.get("dst") == manifest["pool"]
                and not set(row)-{"type","dst","protocol","table","flags","scope"}
                and row.get("flags", []) == [] and row.get("scope", "global") == "global"):
            index = 0
        else:
            matches = [
                i for i, route in enumerate(manifest["routes"], 1)
                if row.get("dst") in {route["prefix"], route["prefix"].split("/",1)[0]}
                and row.get("type","unicast") == "unicast"
                and row.get("gateway") == route["via"] and row.get("dev") == route["device"]
                and row.get("prefsrc") == manifest["source"] and row.get("flags") == ["onlink"]
                and row.get("scope","global") == "global"
                and not set(row)-{"type","dst","gateway","dev","prefsrc","protocol",
                                  "table","flags","scope"}
            ]
            if len(matches) != 1:
                raise ValueError("Candidate table contains an unrelated route")
            index = matches[0]
        if index in found:
            raise ValueError("Candidate table contains a duplicate route")
        found.add(index)
    return found


def update_destination_route(call, *, manifest, table, priority, read_table, prefix, replacement):
    """Change one owned /32 in place, without touching any local IP or link.

    Hold the node lease; the caller must compute a network-wide loop-free
    order and persist it first. This operation never blindly rolls back an
    ambiguous acknowledgment. The caller must re-read installed routes.
    """
    specs=route_specs(manifest,table)
    _require_selected(call,manifest,table,priority)
    candidate=destination_route_manifest(manifest,table,prefix,replacement)
    prefix=str(ipaddress.IPv4Network(prefix,strict=True))
    current={route["prefix"]:route for route in manifest["routes"]}
    updated={route["prefix"]:route for route in candidate["routes"]}
    candidate_specs=route_specs(candidate,table)
    if _matching_routes(read_table(table),manifest,table)!=set(range(len(specs))):
        raise ValueError("Observed Mesh table disagrees with the committed plan")
    if current.get(prefix)==updated.get(prefix):
        return manifest
    if replacement is None:
        index=next(i for i,row in enumerate(manifest["routes"],1) if row["prefix"]==prefix)
        call(("-4","route","del",*specs[index]))
    else:
        device=replacement["device"]
        owned=json.loads(call(("-json","-details","link","show","dev",device)))
        if (not isinstance(owned,list) or len(owned)!=1 or owned[0].get("ifname")!=device
                or owned[0].get("ifalias")!="avamesh-wg:"+device
                or (owned[0].get("linkinfo") or {}).get("info_kind")!="wireguard"):
            raise ValueError("Replacement does not use a verified owned WireGuard device")
        index=next(i for i,row in enumerate(candidate["routes"],1) if row["prefix"]==prefix)
        call(("-4","route","replace" if prefix in current else "add",*candidate_specs[index]))
    if _matching_routes(read_table(table),candidate,table)!=set(range(len(candidate_specs))):
        raise RuntimeError("Updated Mesh route is not verified")
    return candidate


def destination_route_manifest(manifest,table,prefix,replacement):
    """Pure candidate state for a single owned IPv4 destination change."""
    route_specs(manifest,table)
    network=ipaddress.IPv4Network(prefix,strict=True)
    if (network.prefixlen!=32 or not network.subnet_of(ipaddress.IPv4Network(manifest["pool"]))
            or ipaddress.IPv4Address(manifest["source"]) in network):
        raise ValueError("Only a remote Mesh host destination can change")
    current={route["prefix"]:route for route in manifest["routes"]}
    prefix=str(network)
    if replacement is not None and (not isinstance(replacement,dict) or replacement.get("prefix")!=prefix):
        raise ValueError("Replacement is not for the requested Mesh host")
    updated=dict(current)
    if replacement is None:
        updated.pop(prefix,None)
    else:
        updated[prefix]=dict(replacement)
    candidate={**manifest,"routes":[updated[n] for n in sorted(updated)]}
    route_specs(candidate,table)
    return candidate


def _require_selected(call,manifest,table,priority):
    _rule_args(priority,manifest["pool"],table)
    rules=_rule_inventory(call)
    users=[row for row in rules if str(row.get("table"))==str(table)]
    at_priority=[row for row in rules if str(row.get("priority"))==str(priority)]
    if (len(users)!=1 or users!=at_priority or not _same_rule(users[0],table,manifest["pool"])):
        raise ValueError("Selected Mesh table ownership is uncertain")


def verify_selected_table(call, *, manifest, table, priority, read_table):
    """Return whether the exact journaled layout is selected in the kernel."""
    specs=route_specs(manifest,table)
    _require_selected(call,manifest,table,priority)
    try:
        return _matching_routes(read_table(table),manifest,table)==set(range(len(specs)))
    except ValueError:
        return False
