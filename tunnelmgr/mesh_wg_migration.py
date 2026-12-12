"""Read-only proof that a legacy Mesh XFRM record is inert.

This is not a migration of running routing state. Never query shared VICI or
change legacy files. Anything ambiguous remains a release/cutover blocker.
"""
from pathlib import Path
import json
import re
import subprocess

_CONF = Path("/etc/swanctl/conf.d")


def _number(value):
    if type(value) is int:
        return value
    if isinstance(value,str):
        try:return int(value,0)
        except ValueError:return None
    return None


def _if_id(value, target):
    if isinstance(value,list):
        return any(_if_id(item,target) for item in value)
    if isinstance(value,dict):
        return any((key in ("if_id","if-id") and _number(val)==target)
                   or _if_id(val,target) for key,val in value.items())
    return False


def is_cold(ident, cfg, *, call=None, has_config=None):
    if (not isinstance(ident,str) or not re.fullmatch(r"rmesh-ipsec-[a-z0-9_-]{1,36}",ident)
            or not isinstance(cfg,dict) or cfg.get("kind")!="ipsec-xfrm"):
        return False
    if_id=cfg.get("if_id")
    iface=cfg.get("interface")
    if type(if_id) is not int or not 1<=if_id<=0xffffffff or iface!="ipsec"+format(if_id,"x"):
        return False

    def execute(argv):
        return subprocess.run(argv,capture_output=True,text=True,check=True,timeout=8).stdout

    call=call or execute
    has_config=has_config or (lambda path: path.exists() or path.is_symlink())
    if has_config(_CONF/f"tunnelmgr-{ident}.conf"):
        return False
    unit="tunnelmgr-network@"+ident+".service"
    try:
        shown=call(("/usr/bin/systemctl","show",unit,"-p","ActiveState","-p","UnitFileState","-p","LoadState"))
        status=dict(line.split("=",1) for line in shown.splitlines() if "=" in line)
        if (status.get("ActiveState")!="inactive" or status.get("LoadState") not in {"loaded","masked"}
                or status.get("UnitFileState") not in {"disabled","masked","masked-runtime"}):
            return False
        for args in (("-json","-details","link","show"),
                     ("-json","xfrm","state","list","nokeys"),
                     ("-json","xfrm","policy","list")):
            rows=json.loads(call(("/usr/sbin/ip",*args)))
            if not isinstance(rows,list) or any(not isinstance(row,dict) for row in rows):
                return False
            if any(row.get("ifname")==iface for row in rows) or _if_id(rows,if_id):
                return False
    except (OSError,ValueError,TypeError,subprocess.SubprocessError):
        return False
    return True
