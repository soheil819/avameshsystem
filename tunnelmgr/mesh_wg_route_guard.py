"""Repair only missing selector/terminal metadata of an armed Mesh lease."""
import fcntl
import json
from pathlib import Path

import mesh_wg_cold_boot as boot
from mesh_wg_route_manager import _LOCK as PROFILE_LOCK
from mesh_wg_route_host import require_host_address
from mesh_wg_route_stage import (
    _matching_routes, _rule_inventory, _rules, _same_rule,
    activate_selector, route_specs, verify_selected_table,
)


def repair(address, call, read_table):
    manifest, table, priority = address["manifest"], address["table"], address["priority"]
    specs = route_specs(manifest, table)
    if address.get("borrowed") is not None:
        raise ValueError("Live repair is limited to fresh Mesh leases")
    require_host_address(call, token=address["token"], manifest=manifest,
                         table=table, priority=priority)
    found = _matching_routes(read_table(table), manifest, table)
    if not set(range(1, len(specs))).issubset(found):
        raise ValueError("A saved destination route is missing; not repairing metadata")
    rules = _rules(call, priority)
    references = [row for row in _rule_inventory(call) if str(row.get("table")) == str(table)]
    if rules or references:
        if len(rules) != 1 or references != rules or not _same_rule(rules[0], table, manifest["pool"]):
            raise ValueError("Foreign Mesh selector; no change")
    links = boot._links(call)
    for device in {row["device"] for row in manifest["routes"]}:
        owned = [row for row in links if row.get("ifname") == device]
        if (len(owned) != 1 or owned[0].get("ifalias") != "avamesh-wg:" + device
                or owned[0].get("linkinfo", {}).get("info_kind") != "wireguard"
                or "UP" not in owned[0].get("flags", [])):
            raise ValueError("Mesh device ownership or readiness is uncertain")
    repaired = []
    if 0 not in found:
        call(("-4", "route", "add", *specs[0]))
        repaired.append("terminal")
    if not rules:
        try:
            activate_selector(call, manifest=manifest, table=table,
                              priority=priority, read_table=read_table)
        except Exception:
            # Leave any newly restored fail-closed route in place. Never delete
            # or replace a route or selector after an ambiguous acknowledgement.
            raise
        repaired.append("selector")
    if not verify_selected_table(call, manifest=manifest, table=table,
                                 priority=priority, read_table=read_table):
        raise RuntimeError("The exact Mesh table is not verified")
    return {"ok": True, "repaired": repaired}


def run(directory=Path("/etc/tunnelmgr/network")):
    boot._require_marker(boot._BOOT_GATE, "The WireGuard Mesh cold recovery")
    journal_path = directory.parent / "mesh-wireguard-retired" / "wireguard-boot.json"
    if not journal_path.is_file():
        return {"ok": True, "skipped": "not enrolled"}
    with PROFILE_LOCK.open("a") as profile_lock:
        fcntl.flock(profile_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with boot.PAUSE_LOCK.open("a") as pause_lock:
            fcntl.flock(pause_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with boot._runtime() as (call, read_table):
                address = boot._load_lease(directory)
                journal = boot._load_enrollment(journal_path, address)
                if not journal or journal["phase"] != "armed":
                    return {"ok": True, "skipped": "not armed"}
                if boot._boot_status() != boot._TARGET:
                    raise ValueError("Boot policy is not armed")
                boot.require_lab_opt_in()
                boot._preflight()
                boot._check_boot_links(directory, address)
                if address.get("borrowed") is not None:
                    return {"ok": True, "skipped": "borrowed lease"}
                return repair(address, call, read_table)


if __name__ == "__main__":
    try:
        result = run()
    except BlockingIOError:
        result = {"ok": True, "skipped": "Mesh operation holds lease"}
    if result.get("repaired"):
        print(json.dumps(result))
