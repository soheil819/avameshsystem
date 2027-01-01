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


def _xfrm_has_id(output, target):
    """Recognize iproute2's textual XFRM dump, including an empty dump."""
    if not output.strip():
        return False
    if output.lstrip().startswith("["):
        records=json.loads(output)
        if not isinstance(records,list) or any(not isinstance(row,dict) for row in records):
            raise ValueError("Malformed XFRM records")
        return _if_id(records,target)
    records=[line for line in output.splitlines() if line.strip()]
    if (not records[0].startswith("src ")
            or any(not line[0].isspace() and not re.fullmatch(r"src \S+ dst \S+.*",line)
                   for line in records)):
        raise ValueError("Unrecognized XFRM dump")
    for line in records:
        words=line.split()
        for index,word in enumerate(words):
            if word not in {"if_id","if-id"}:
                continue
            value=_number(words[index+1]) if index+1<len(words) else None
            if value is None:
                raise ValueError("Malformed XFRM ID")
            if value==target:
                return True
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
        rows=json.loads(call(("/usr/sbin/ip","-json","-details","link","show")))
        if not isinstance(rows,list) or any(not isinstance(row,dict) for row in rows):
            return False
        if any(row.get("ifname")==iface for row in rows) or _if_id(rows,if_id):
            return False
        for args in (("xfrm","state","list","nokeys"),("xfrm","policy","list")):
            if _xfrm_has_id(call(("/usr/sbin/ip",*args)),if_id):
                return False
    except (OSError,ValueError,TypeError,subprocess.SubprocessError):
        return False
    return True
