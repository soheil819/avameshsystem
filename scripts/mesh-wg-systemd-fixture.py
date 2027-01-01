#!/usr/bin/env python3
"""CI-only unit driver; receives a root-only fixture profile in a netns."""
import json
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tunnelmgr"))
from mesh_wg_profile import execute


def call(program,args,data=None):
    binary={"ip":"/usr/sbin/ip","wg":"/usr/bin/wg",
                   "nft":"/usr/sbin/nft","sysctl":"/usr/sbin/sysctl"}[program]
    result=subprocess.run([binary,*args],input=data,capture_output=True,text=True,timeout=10)
    if result.returncode:
        raise RuntimeError("Namespace fixture command failed: "+program)
    return result.stdout


def recover_with_fixture_inventory(path):
    # The disposable service gets a real namespace, root-owned config and
    # package hardening. Only nominal systemctl inventories are substituted;
    # kernel state, gates, locks, lease receipts and recovery are real.
    from unittest.mock import patch
    import mesh_wg_cold_boot as boot
    states=json.loads(Path(path).read_text())
    with patch.object(boot,"_unit_file_state",side_effect=states["files"].__getitem__), \
         patch.object(boot,"_state",side_effect=states["active"].__getitem__):
        print(json.dumps(boot.recover(Path("/etc/tunnelmgr/network"))))


if __name__=="__main__":
    if len(sys.argv)==3 and sys.argv[1]=="recover":
        recover_with_fixture_inventory(sys.argv[2])
        raise SystemExit(0)
    path,ident,action=sys.argv[1:]
    if action not in ("up","down"):
        raise SystemExit(2)
    execute(json.loads(Path(path).read_text()),ident,action=="up",call)
