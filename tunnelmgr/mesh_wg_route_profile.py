"""Privileged local service entry for the experimental static Mesh path."""
import fcntl
import json
import os
import subprocess

from mesh_wg_profile import _LOCK, require_lab_opt_in
from mesh_wg_route_host import _identity, select_host, stage_host, unselect_host, unstage_host

_IDS = {"mesh-wg-route-address":"rmesh-wg-route-address",
        "mesh-wg-route-select":"rmesh-wg-route-select"}
_FIELDS = {"kind","token","manifest","table","priority"}


def validate(config, ident):
    if (not isinstance(config,dict) or set(config)!=_FIELDS
            or not isinstance(config["kind"],str) or config["kind"] not in _IDS
            or _IDS[config["kind"]]!=ident):
        raise ValueError("Invalid owned Mesh route profile")
    _identity(config["token"],config["manifest"],config["table"],config["priority"])


def execute(config, ident, up, call, read_table):
    validate(config,ident)
    if type(up) is not bool:
        raise ValueError("Invalid Mesh route action")
    if config["kind"]=="mesh-wg-route-address":
        operation = stage_host if up else unstage_host
    else:
        operation = select_host if up else unselect_host
    return operation(call,read_table=read_table,**{k:config[k] for k in _FIELDS-{"kind"}})


def apply(config, up, ident):
    validate(config,ident)
    if up:
        require_lab_opt_in()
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
        return execute(config,ident,up,call,read_table)
