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
    binary={"ip":"/usr/sbin/ip","wg":"/usr/bin/wg"}[program]
    result=subprocess.run([binary,*args],input=data,capture_output=True,text=True,timeout=10)
    if result.returncode:
        raise RuntimeError("Namespace fixture command failed: "+program)
    return result.stdout


if __name__=="__main__":
    path,ident,action=sys.argv[1:]
    if action not in ("up","down"):
        raise SystemExit(2)
    execute(json.loads(Path(path).read_text()),ident,action=="up",call)
