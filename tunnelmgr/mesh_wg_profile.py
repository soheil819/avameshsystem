"""Experimental service adapter for the owned Mesh WireGuard backend."""
from __future__ import annotations

import fcntl
import ipaddress
import json
import os
import re
import stat
import subprocess
from pathlib import Path

from mesh_wg_link import _wg_key, activate, deactivate, restore_peer_route
from mesh_wg_underlay import Underlay, _ip, compile_policy, overlay_mtu

_GATE = Path("/etc/tunnelmgr/mesh-wireguard-experimental")
_MIGRATION_GATE = Path("/etc/tunnelmgr/mesh-wireguard-migration-experimental")
_PAUSE_GATE = Path("/etc/tunnelmgr/mesh-wireguard-pause-legacy-experimental")
_LOCK = Path("/run/tunnelmgr-netstate/mesh-ipsec-locks/mesh-wireguard.lock")
_EXPECTED = {"kind","interface","base_local","base_peer","inner_local","inner_peer",
             "mesh_pool","slot","listen_port","peer_port","private_key","peer_key"}


def _require_marker(path,label):
    try:
        parent=path.parent.lstat()
        mode=path.lstat()
    except FileNotFoundError:
        raise ValueError(f"{label} is not enabled on this host") from None
    except OSError:
        raise ValueError(f"The enable file for {label} cannot be checked") from None
    if (not _safe_directory(parent) or not stat.S_ISREG(mode.st_mode)
            or mode.st_uid != 0 or mode.st_mode & 0o022):
        raise ValueError(f"The enable file for {label} is unsafe")


def _safe_directory(info):
    return stat.S_ISDIR(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022


def require_lab_opt_in():
    _require_marker(_GATE,"The isolated Mesh WireGuard backend")


def require_mesh_tools():
    for program in ("/usr/bin/wg", "/usr/sbin/ip", "/usr/bin/ping", "/usr/sbin/nft", "/usr/sbin/sysctl"):
        if not os.access(program, os.X_OK) or not os.path.isfile(program):
            raise ValueError(f"Mesh tool unavailable: {program}")


def enable_local_gate():
    """Only the existing Mesh opt-in. No caller-controlled paths or permissions."""
    if os.geteuid() != 0:
        raise PermissionError("Root required")
    require_mesh_tools()
    directory=os.open(_GATE.parent, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        if not _safe_directory(os.fstat(directory)):
            raise ValueError("Unsafe /etc/tunnelmgr directory. Check ownership and permissions")
        try:
            marker=os.open(_GATE.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                           0o600, dir_fd=directory)
        except FileExistsError:
            created = False
        else:
            os.close(marker)
            created = True
    finally:
        os.close(directory)
    require_lab_opt_in()
    return created


def setup_cli(args):
    """Local root CLI. Never accept a path, a node or another gate."""
    if os.geteuid() != 0:
        raise SystemExit("Run as root on the intended Mesh node")
    if args not in (["status"], ["enable", "--confirm"]):
        raise SystemExit("Usage: sudo /opt/tunnelmgr/scripts/tunnelmgr mesh-wg {status|enable --confirm}")
    try:
        if args[0] == "enable":
            enable_local_gate()
        require_lab_opt_in()
        require_mesh_tools()
    except (OSError, ValueError) as error:
        raise SystemExit(f"Mesh WireGuard: {error}") from None
    print("Mesh WireGuard: local opt-in and tools OK. Check all base paths in the panel before Apply.")


def require_migration_opt_in():
    require_lab_opt_in()
    _require_marker(_MIGRATION_GATE,"Active Mesh migration staging")


def require_legacy_pause_opt_in():
    require_migration_opt_in()
    _require_marker(_PAUSE_GATE,"Pausing the dedicated legacy Mesh routing service")


def underlay(row):
    if not isinstance(row,dict) or set(row)!={"device","local","peer","mtu"}:
        raise ValueError("Invalid base tunnel evidence fields")
    device,mtu=row["device"],row["mtu"]
    if (not isinstance(device,str) or not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}",device)
            or device=="lo" or device.startswith("amw") or type(mtu) is not int or not 640<=mtu<=65535):
        raise ValueError("Mesh requires an existing L3 base tunnel")
    return Underlay(device,_ip(row["local"]),_ip(row["peer"]),mtu)


def validate(cfg, ident=None):
    if not isinstance(cfg,dict) or set(cfg)!=_EXPECTED or cfg["kind"]!="mesh-wireguard":
        raise ValueError("Invalid managed Mesh WireGuard fields")
    name=cfg["interface"]
    if not isinstance(name,str) or not re.fullmatch(r"amw[a-f0-9]{8}",name):
        raise ValueError("Invalid managed Mesh WireGuard interface")
    if ident is not None and ident!="rmesh-wg-"+name[3:]:
        raise ValueError("Mesh WireGuard profile ID and interface disagree")
    left,right=underlay(cfg["base_local"]),underlay(cfg["base_peer"])
    overlay_mtu(left,right)
    compile_policy(left,cfg["slot"])
    for value in (cfg["listen_port"],cfg["peer_port"]):
        if type(value) is not int or not 1<=value<=65535:
            raise ValueError("Invalid Mesh WireGuard port")
    inner_local,inner_peer=map(ipaddress.IPv4Interface,(cfg["inner_local"],cfg["inner_peer"]))
    pool=ipaddress.IPv4Network(cfg["mesh_pool"],strict=True)
    for address in (inner_local.ip,inner_peer.ip,pool.network_address,pool.broadcast_address):
        _ip(str(address))
    if (inner_local.network!=inner_peer.network or inner_local.network.prefixlen!=31
            or inner_local.ip==inner_peer.ip or pool.overlaps(inner_local.network)
            or any(ipaddress.IPv4Address(peer) in pool for peer in (left.local,left.peer))):
        raise ValueError("Invalid Mesh WireGuard address allocation")
    for value in (cfg["private_key"],cfg["peer_key"]):
        _wg_key(value)
    return left,right


def execute(cfg, ident, up, call):
    """Apply one owned overlay; privileged service wrapper supplies the runner."""
    left,right=validate(cfg,ident)
    if up:
        return activate(call=call,overlay_id=cfg["interface"],left=left,right=right,
                        **{key:cfg[key] for key in ("inner_local","inner_peer","mesh_pool","slot",
                                                   "listen_port","peer_port","private_key","peer_key")})
    return deactivate(call=call,overlay_id=cfg["interface"],left=left,slot=cfg["slot"])


def _call(program,args,data=None):
    path={"ip":"/usr/sbin/ip","wg":"/usr/bin/wg","nft":"/usr/sbin/nft",
          "sysctl":"/usr/sbin/sysctl"}[program]
    result=subprocess.run([path,*args],input=data,capture_output=True,text=True,timeout=12)
    if result.returncode:
        raise RuntimeError(f"Mesh WireGuard command failed ({program}, exit {result.returncode})")
    return result.stdout


def apply(cfg, up, ident):
    if up:
        require_lab_opt_in()

    with _LOCK.open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        return execute(cfg,ident,up,_call)


def recover_native_carrier(device):
    """Called after a native base service is back; do not change the base link."""
    if not isinstance(device,str) or not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}",device):
        return []
    return _recover_peer_routes(device)[1]


def _recover_peer_routes(device=None):
    """Repair only existing owned links. A sweep does not enroll or start links."""
    if not os.path.lexists(_GATE):
        return [], []
    require_lab_opt_in()
    from mesh_wg_retirement import _read
    directory=_GATE.parent/"network"
    if not _safe_directory(directory.lstat()):
        raise ValueError("Unsafe Mesh profile directory")
    warnings, restored=[], []
    for path in sorted(directory.glob("rmesh-wg-*.json")):
        if not re.fullmatch(r"rmesh-wg-[a-f0-9]{8}",path.stem):
            continue
        try:
            # Release between profiles so a sweep cannot monopolize the host lock.
            # Re-read within the lock: removal may win the race with this scan.
            with _LOCK.open("a") as lock:
                fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
                require_lab_opt_in()
                try:
                    cfg=json.loads(_read(path))
                except FileNotFoundError:
                    continue
                left,_=validate(cfg,path.stem)
                if (device is None or left.device==device) and restore_peer_route(
                        call=_call,overlay_id=cfg["interface"],left=left,
                        **{key:cfg[key] for key in ("slot","peer_key","listen_port","peer_port")}):
                    restored.append(path.stem)
        except BlockingIOError:
            warnings.append((path.stem,"busy"))
            break
        except (OSError,ValueError,TypeError,RuntimeError,subprocess.SubprocessError) as error:
            warnings.append((path.stem,type(error).__name__))
    return restored,warnings


def peer_route_recovery_loop(*, wait, report, interval=60):
    """Node-local backstop for missed events and non-native base restarts."""
    previous=set()
    while not wait(interval):
        try:
            restored,warnings=_recover_peer_routes()
        except (OSError,ValueError,RuntimeError,subprocess.SubprocessError) as error:
            restored,warnings=[],[("inventory",type(error).__name__)]
        current=set(warnings)
        for ident in restored:
            report(f"Mesh peer route restored: {ident}")
        for ident,reason in sorted(current-previous):
            if reason!="busy":
                report(f"Mesh peer route recovery deferred for {ident}: {reason}")
        previous=current
