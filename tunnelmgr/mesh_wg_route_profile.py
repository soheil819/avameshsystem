"""Privileged local service entry for the experimental static Mesh path."""
from contextlib import contextmanager
import fcntl
import json
import os
import subprocess

from mesh_wg_profile import _LOCK, require_lab_opt_in, require_migration_opt_in
from mesh_wg_route_host import (_identity, attest_legacy_host_address, require_host_address, select_host, stage_host,
                                unselect_host, unstage_host, validate_borrowed)
from mesh_wg_route_stage import update_destination_route, verify_selected_table

_IDS = {"mesh-wg-route-address":"rmesh-wg-route-address",
        "mesh-wg-route-select":"rmesh-wg-route-select"}
_FIELDS = {"kind","token","manifest","table","priority"}


def validate(config, ident):
    if (not isinstance(config,dict) or set(config) not in (_FIELDS,_FIELDS|{"borrowed"})
            or not isinstance(config["kind"],str) or config["kind"] not in _IDS
            or _IDS[config["kind"]]!=ident):
        raise ValueError("Invalid owned Mesh route profile")
    _identity(config["token"],config["manifest"],config["table"],config["priority"])
    validate_borrowed(config["manifest"],config.get("borrowed"))


def execute(config, ident, up, call, read_table):
    validate(config,ident)
    if type(up) is not bool:
        raise ValueError("Invalid Mesh route action")
    if config["kind"]=="mesh-wg-route-address":
        operation = stage_host if up else unstage_host
    else:
        operation = select_host if up else unselect_host
    return operation(call,read_table=read_table,**{k:config[k] for k in config.keys()-{"kind"}})


def apply(config, up, ident):
    validate(config,ident)
    if up:
        if config.get("borrowed") is not None:require_migration_opt_in()
        else:require_lab_opt_in()
    with _runtime() as (call,read_table):
        return execute(config,ident,up,call,read_table)


def reconcile_address_routes(previous,candidate,prefix,replacement):
    """Retry a journaled route update without repeating an already-live write."""
    ident="rmesh-wg-route-address"
    validate(previous,ident)
    validate(candidate,ident)
    require_lab_opt_in()
    if any(previous.get(key)!=candidate.get(key) for key in ("token","table","priority","borrowed")) or any(
            previous["manifest"][key]!=candidate["manifest"][key] for key in ("source","pool","terminal")):
        raise ValueError("Reconcile cannot change a leased Mesh host address")
    manifest=previous["manifest"]
    table,priority=previous["table"],previous["priority"]
    with _runtime() as (call,read_table):
        require_host_address(call,token=previous["token"],manifest=manifest,table=table,
                             priority=priority,borrowed=previous.get("borrowed"))
        if verify_selected_table(call,manifest=candidate["manifest"],table=table,
                                 priority=priority,read_table=read_table):
            return
        actual=update_destination_route(call,manifest=manifest,table=table,priority=priority,
                                        read_table=read_table,prefix=prefix,replacement=replacement)
        if actual!=candidate["manifest"]:
            raise RuntimeError("The kernel did not reach the journaled Mesh state")


@contextmanager
def _runtime():
    env={**os.environ,"LC_ALL":"C"}
    def run(args):
        return subprocess.run(("/usr/sbin/ip",*args),capture_output=True,
                              text=True,timeout=12,env=env)
    def call(args):
        result=run(args)
        if result.returncode:
            raise RuntimeError(f"Static Mesh IP operation failed (exit {result.returncode})")
        return result.stdout
    def read_table(table):
        result=run(("-4","-json","route","show","table",str(table)))
        if result.returncode and "FIB table does not exist" in result.stderr:
            return []
        if result.returncode:
            raise RuntimeError("Unable to read the candidate Mesh route table")
        return json.loads(result.stdout)
    with _LOCK.open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        yield call,read_table


def verify_live_generation(address,selector):
    """Verify local replacement ownership and routes without changing the host."""
    validate(address,"rmesh-wg-route-address")
    validate(selector,"rmesh-wg-route-select")
    if address!={**selector,"kind":"mesh-wg-route-address"}:
        return False
    manifest=address["manifest"]
    table,priority=address["table"],address["priority"]
    with _runtime() as (call,read_table):
        require_host_address(call,token=address["token"],manifest=manifest,table=table,
                             priority=priority,borrowed=address.get("borrowed"))
        return verify_selected_table(call,manifest=manifest,table=table,
                                     priority=priority,read_table=read_table)


def read_legacy_address(manifest):
    require_migration_opt_in()
    with _runtime() as (call,_):
        return attest_legacy_host_address(call,manifest)
