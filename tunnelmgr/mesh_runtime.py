"""Privileged runtime operations for route-based IPsec and BIRD Mesh profiles."""
from __future__ import annotations

import json
import ipaddress
import fcntl
import os
from pathlib import Path
import subprocess
import tempfile
import time


XFRM_DELETE_TIMEOUT = 5.0
XFRM_DELETE_POLL_INTERVAL = 0.1
# Shared by privd and the network unit; tmpfiles keeps lock inodes across service restarts.
XFRM_LOCK_DIR = Path("/run/tunnelmgr-netstate/mesh-ipsec-locks")


def _run(command: list[str], *, timeout: int = 20, check: bool = True) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
    if check and result.returncode:
        raise RuntimeError((result.stderr or result.stdout).strip() or f"command failed: {command[0]}")
    return result


def _atomic_write(path: Path, content: str, mode: int = 0o600) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        try:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
            os.fchmod(handle.fileno(), mode)
            os.replace(handle.name, path)
        finally:
            Path(handle.name).unlink(missing_ok=True)


def _verify_xfrm_interface(interface: str, if_id: int) -> None:
    rows=json.loads(_run(["/usr/sbin/ip", "-json", "-details", "link", "show", "dev", interface]).stdout or "[]")
    if not isinstance(rows,list) or len(rows)!=1:
        raise RuntimeError(f"could not inspect XFRM interface {interface}")
    info=rows[0].get("linkinfo",{})
    value=(info.get("info_data") or {}).get("if_id")
    try:observed=int(value,0) if isinstance(value,str) else int(value)
    except (TypeError,ValueError):observed=None
    if info.get("info_kind")!="xfrm" or observed!=if_id:
        raise RuntimeError(f"interface {interface} is not the expected XFRM device (if_id {if_id})")


def _child_sa_is_installed(connection_name: str, child_name: str) -> bool:
    """Check whether the first peer already installed this CHILD_SA here."""
    output = _run(["/usr/sbin/swanctl", "--list-sas"], timeout=15).stdout
    connection_prefix = f"{connection_name}: #"
    child_prefix = f"  {child_name}: #"
    connection_established = False
    for line in output.splitlines():
        if not line.startswith(" "):
            connection_established = line.startswith(connection_prefix) and ", ESTABLISHED," in line
        elif connection_established and line.startswith(child_prefix) and ", INSTALLED," in line:
            return True
    return False


def _connection_sa_is_present(connection_name: str) -> bool:
    """Return whether strongSwan still reports an IKE or CHILD SA for a peer."""
    output = _run(["/usr/sbin/swanctl", "--list-sas"], timeout=15).stdout
    prefix = f"{connection_name}: #"
    return any(line.startswith(prefix) for line in output.splitlines())


def _wait_for_connection_sas_to_close(connection_name: str, timeout: float = 20) -> None:
    deadline = time.monotonic() + timeout
    while True:
        if not _connection_sa_is_present(connection_name):
            return
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise RuntimeError(f"strongSwan still reports an IKE/CHILD SA for {connection_name} after {timeout:g}s; XFRM interface was left intact")
        time.sleep(min(0.25, remaining))


def mesh_ipsec_status(profile: dict) -> dict[str, bool]:
    """Report the negotiated Mesh CHILD_SA, not just an active systemd unit."""
    from ike_runtime import require_system_ike
    require_system_ike()
    return {
        "child_sa_installed": _child_sa_is_installed(
            str(profile.get("connection_name", "")), str(profile.get("child_name", ""))
        ),
    }


def prepare_ipsec_xfrm(profile: dict, profile_name: str) -> None:
    """Load an inactive Mesh peer config before either endpoint negotiates."""
    from ike_runtime import require_system_ike
    require_system_ike()
    conf_path = Path("/etc/swanctl/conf.d") / f"tunnelmgr-{profile_name}.conf"
    _atomic_write(conf_path, profile["swanctl_conf"])
    _run(["/usr/bin/systemctl", "start", "strongswan.service"], check=False, timeout=30)
    _run(["/usr/sbin/swanctl", "--load-all"], timeout=25)


def _apply_ipsec_xfrm_locked(profile: dict, up: bool, profile_name: str) -> None:
    interface = profile["interface"]
    if_id = int(profile["if_id"])
    from ike_runtime import require_system_ike
    require_system_ike()
    conf_path = Path("/etc/swanctl/conf.d") / f"tunnelmgr-{profile_name}.conf"
    interface_path = Path("/sys/class/net") / interface
    if not up:
        termination = _run(["/usr/sbin/swanctl", "--terminate", "--ike", profile["connection_name"]], check=False, timeout=12)
        _wait_for_connection_sas_to_close(profile["connection_name"])
        if termination.returncode and _connection_sa_is_present(profile["connection_name"]):
            raise RuntimeError((termination.stderr or termination.stdout).strip() or f"could not terminate Mesh IPsec connection {profile['connection_name']}")
        # Mesh routes belong to the separate routing profile. This runtime
        # owns only the address it assigned; do not flush arbitrary routes,
        # qdiscs, or kernel usage counters.
        if interface_path.exists():
            _verify_xfrm_interface(interface,if_id)
            address = profile.get("inner_local")
            if address:
                result = _run(["/usr/sbin/ip", "address", "del", address, "dev", interface], check=False, timeout=8)
                if result.returncode and not any(
                    marker in (result.stderr or result.stdout).lower()
                    for marker in ("cannot assign requested address", "not found", "no such process")
                ):
                    raise RuntimeError((result.stderr or result.stdout).strip() or f"could not remove managed address {address} from {interface}")
        conf_path.unlink(missing_ok=True)
        _run(["/usr/sbin/swanctl", "--load-all"], timeout=20)
        if interface_path.exists():
            _verify_xfrm_interface(interface,if_id)
            _run(["/usr/sbin/ip", "link", "del", interface], timeout=12)
            deadline = time.monotonic() + XFRM_DELETE_TIMEOUT
            while interface_path.exists() and time.monotonic() < deadline:
                time.sleep(XFRM_DELETE_POLL_INTERVAL)
            if interface_path.exists():
                raise RuntimeError(f"XFRM interface {interface} remains registered after deletion; it may still be in use")
        return

    if interface_path.exists():
        _verify_xfrm_interface(interface,if_id)
    else:
        _run(["/usr/sbin/ip", "link", "add", "name", interface, "type", "xfrm", "if_id", str(if_id)])
    _run(["/usr/sbin/ip", "address", "replace", profile["inner_local"], "dev", interface])
    _run(["/usr/sbin/ip", "link", "set", "dev", interface, "up"])
    prepare_ipsec_xfrm(profile, profile_name)
    # Initiating from the first peer installs the CHILD_SA on both endpoints.
    # The second endpoint only needs its local XFRM interface; initiating again
    # would make strongSwan reject the duplicate selectors.
    if _child_sa_is_installed(profile["connection_name"], profile["child_name"]):
        return
    # IKEv2 underlays reuse their public IKE endpoints for the separate Mesh
    # IKE_SA.  Both daemons may otherwise retry the same identity pair at once
    # after a restart; keep the non-initiating endpoint passive and let the
    # deterministic peer establish the CHILD_SA on both ends.
    if profile.get("initiator") is False:
        return
    # A previous attempt may have left an IKE_SA stuck in IKE_AUTH/CHILD_CREATE.
    # Reissuing --initiate against that half-open SA only retransmits the same
    # exchange; the responder can keep replying while this endpoint never
    # installs the CHILD_SA.  The connection name is unique to this Mesh edge,
    # so clear only its stale IKE state before retrying the negotiation.
    _run(["/usr/sbin/swanctl", "--terminate", "--ike", profile["connection_name"]],
         check=False, timeout=12)
    _run(["/usr/sbin/swanctl", "--initiate", "--ike", profile["connection_name"],
          "--child", profile["child_name"]], timeout=25)


def apply_ipsec_xfrm(profile: dict, up: bool, profile_name: str) -> None:
    """Serialize local Mesh profile start/stop across panel worker processes."""
    if not isinstance(profile_name, str) or not profile_name or any(
        c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-" for c in profile_name
    ):
        raise ValueError("invalid Mesh IPsec profile name")
    lock_path = XFRM_LOCK_DIR / f"tunnelmgr-mesh-ipsec-{profile_name}.lock"
    lock_path.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
    fd = os.open(lock_path, os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        _apply_ipsec_xfrm_locked(profile, up, profile_name)
    finally:
        os.close(fd)


def apply_mesh_bgp(profile: dict, up: bool) -> None:
    config = Path("/etc/tunnelmgr/mesh/bird.conf")
    address = profile["mesh_ip"] + "/32"
    service = "tunnelmgr-mesh-routing.service"
    if not up:
        _run(["/usr/bin/systemctl", "disable", "--now", service], check=False, timeout=30)
        if not Path("/etc/tunnelmgr/network/rmesh-routes.json").is_file():
            _run(["/usr/sbin/ip", "route", "del", profile["mesh_ip"] + "/32", "dev", "lo"], check=False)
            _run(["/usr/sbin/ip", "address", "del", address, "dev", "lo"], check=False)
        config.unlink(missing_ok=True)
        return
    legacy = _run(["/usr/bin/systemctl", "is-active", "--quiet", "bird.service"], check=False)
    if legacy.returncode == 0:
        raise RuntimeError("bird.service is already active; refusing to compete for routing state")
    if not Path("/usr/sbin/bird").is_file():
        raise RuntimeError("BIRD 2 is not installed; run the Mesh package installer first")
    was_active = _run(["/usr/bin/systemctl", "is-active", service], check=False).returncode == 0
    previous_config = config.read_text(encoding="utf-8") if config.is_file() else None
    _atomic_write(config, profile["bird_conf"], 0o640)
    try:
        _run(["/usr/sbin/bird", "-p", "-c", str(config)], timeout=10)
    except Exception:
        if previous_config is None:config.unlink(missing_ok=True)
        else:_atomic_write(config, previous_config, 0o640)
        raise
    _run(["/usr/sbin/ip", "address", "replace", address, "dev", "lo"])
    _run(["/usr/sbin/ip", "route", "replace", profile["mesh_ip"] + "/32", "dev", "lo", "proto", "static", "scope", "host"])
    _run(["/usr/bin/systemctl", "daemon-reload"], timeout=15)
    _run(["/usr/bin/systemctl", "enable", service], timeout=15)
    if was_active:
        result=_run(["/usr/sbin/birdc", "-s", "/run/tunnelmgr-mesh-routing.ctl", "configure"], check=False, timeout=15)
        if result.returncode:
            if previous_config is not None:
                _atomic_write(config, previous_config, 0o640)
                _run(["/usr/sbin/birdc", "-s", "/run/tunnelmgr-mesh-routing.ctl", "configure"], check=False, timeout=15)
            raise RuntimeError((result.stderr or result.stdout).strip() or "BIRD rejected the Mesh configuration reload")
        return
    _run(["/usr/bin/systemctl", "restart", service], timeout=25)
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        state = _run(["/usr/bin/systemctl", "is-active", service], check=False, timeout=5)
        if state.returncode == 0:
            return
        time.sleep(0.2)
    raise RuntimeError("BIRD Mesh routing service did not become active")


def mesh_bgp_status() -> dict:
    service = _run(["/usr/bin/systemctl", "is-active", "tunnelmgr-mesh-routing.service"], check=False)
    if service.returncode:
        return {"active": False, "peers": [], "route_count": 0, "output": service.stdout.strip()}
    protocols = _run(["/usr/sbin/birdc", "-s", "/run/tunnelmgr-mesh-routing.ctl", "show", "protocols", "all"], check=False)
    bfd = _run(["/usr/sbin/birdc", "-s", "/run/tunnelmgr-mesh-routing.ctl", "show", "bfd", "sessions"], check=False)
    routes = _run(["/usr/sbin/ip", "-json", "route", "show", "proto", "bird"], check=False)
    try:
        route_rows = json.loads(routes.stdout) if not routes.returncode else []
        if not isinstance(route_rows, list):
            route_rows = []
    except ValueError:
        route_rows = []
    route_prefixes = set()
    for entry in route_rows:
        if not isinstance(entry, dict) or not isinstance(entry.get("dst"), str):
            continue
        try:
            prefix = ipaddress.IPv4Network(entry["dst"], strict=True)
        except ValueError:
            continue
        if prefix.prefixlen == 32 and entry.get("type", "unicast") == "unicast":
            route_prefixes.add(str(prefix))
    output = protocols.stdout.strip()
    peers = []
    for line in output.splitlines():
        fields = line.split()
        if len(fields) >= 4 and fields[0].startswith("ava_mesh_peer_"):
            peers.append({"name": fields[0], "state": fields[3]})
    bfd_sessions=[]
    for line in bfd.stdout.splitlines():
        fields=line.split()
        if len(fields)<3:continue
        try:address=str(ipaddress.IPv4Address(fields[0]))
        except ValueError:continue
        state=next((token.lower() for token in fields[1:] if token.lower() in ('up','down','init')),'unknown')
        bfd_sessions.append({'address':address,'state':state})
    return {"active": not protocols.returncode and not bfd.returncode and not routes.returncode,
            "peers": peers, "bfd_sessions":bfd_sessions,
            "bfd_up_count":sum(item['state']=='up' for item in bfd_sessions),
            "route_count": len(route_prefixes),
            "route_prefixes": sorted(route_prefixes),
            "output": output, "bfd": bfd.stdout.strip()}
