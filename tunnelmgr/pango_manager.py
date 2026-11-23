"""Root-owned lifecycle for the supplied PenguTunnel core."""
from __future__ import annotations

import hashlib
import ipaddress
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import tempfile
import tomllib
from pathlib import Path

import pango_engine

CORE_SHA256 = "b58e38316553b2fb06bbaeab050f07505e2aa93c563008b4665a6b34e77537f3"
CORE = Path("/opt/tunnelmgr/vendor/pango/bin/pangutunnel")
CONFIG_DIR = Path("/etc/pengutunnel/avatun")
STATE_DIR = Path("/var/lib/tunnelmgr/pango")
UNIT_DIR = Path("/etc/systemd/system")
ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")


def _id(value: object) -> str:
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise ValueError("invalid Pango tunnel ID")
    return value


def _run(args: list[str], timeout: int = 20) -> subprocess.CompletedProcess:
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError((result.stderr or result.stdout).strip()[-1800:] or "Pango operation failed")
    return result


def verify_core() -> None:
    if platform.system() != "Linux" or platform.machine().lower() not in ("x86_64", "amd64"):
        raise RuntimeError("the supplied PenguTunnel 6.2.1 core requires Linux amd64")
    if not CORE.is_file():
        raise RuntimeError("Pango core package is missing; install the avaMeshSystem package on this server")
    digest = hashlib.sha256(CORE.read_bytes()).hexdigest()
    if digest != CORE_SHA256:
        raise RuntimeError("Pango core checksum does not match the bundled PenguTunnel 6.2.1 package")


def _paths(ident: str) -> tuple[Path, Path, Path]:
    ident = _id(ident)
    return CONFIG_DIR / f"{ident}.toml", UNIT_DIR / f"pango-{ident}.service", STATE_DIR / f"{ident}.json"


def _owned_interface(config_path: Path) -> str | None:
    if not config_path.is_file():
        return None
    try:
        parsed = tomllib.loads(config_path.read_text())
    except (OSError, tomllib.TOMLDecodeError) as error:
        raise RuntimeError("saved Pango configuration is unreadable; refusing cleanup") from error
    name = (parsed.get("tun") or {}).get("name")
    return name if isinstance(name, str) and name else None


def _check_listen(config: dict, allow_existing: bool = False) -> None:
    if config["mode"] not in ("server", "dualway"):
        return
    transport = config["pango_transport"]
    kind = socket.SOCK_DGRAM if transport in ("udp", "dns") else socket.SOCK_STREAM
    port = config.get("listen_port")
    if transport == "dns":
        port = port or 53
    if transport == "ssh":
        port = port or 22
    if port is None:
        return
    if allow_existing:
        return
    family = socket.AF_INET6 if ":" in str(config.get("listen_host", "")) else socket.AF_INET
    probe = socket.socket(family, kind)
    try:
        probe.bind(("::" if family == socket.AF_INET6 else "0.0.0.0", int(port)))
    except OSError as error:
        raise ValueError(f"Pango listen port {port} is already in use") from error
    finally:
        probe.close()


def validate(ident: str, config: dict, *, replace: bool = False) -> dict:
    ident = _id(ident)
    config = dict(config)
    config["id"] = ident
    pango_engine.validate(config)
    config_path, unit_path, _ = _paths(ident)
    existing = config_path.is_file() or unit_path.exists()
    if existing and not replace:
        raise ValueError("a Pango tunnel with this ID already exists")
    if existing and replace:
        _, _, state_path = _paths(ident)
        if not state_path.is_file():
            raise ValueError("Pango files exist without an ownership record; refusing replacement")
        state = json.loads(state_path.read_text())
        if state.get("id") != ident or state.get("engine") != "pango":
            raise ValueError("Pango ownership record is invalid; refusing replacement")
    previous = {}
    if config_path.is_file():
        previous = tomllib.loads(config_path.read_text())
    if not config.get("psk") and previous:
        config["psk"] = (previous.get("security") or {}).get("psk")
        config.setdefault("license_key", (previous.get("license") or {}).get("key"))
    if not config.get("psk"):
        raise ValueError("Pango requires a shared PSK for both tunnel endpoints")
    # Render during preflight so every core key and forwarded port is rejected
    # before files, interfaces, or services are changed.
    pango_engine.render_toml(config)
    previous_name = _owned_interface(config_path) if config_path.is_file() else None
    name = config.get("tun_name") if config.get("pango_type") == "tun" else None
    if name:
        path = Path("/sys/class/net") / name
        if path.exists():
            if name != previous_name:
                raise ValueError(f"Pango interface {name} is already in use")
            from network import verify_tunnel_link
            verify_tunnel_link(name, "pango")
    current_transport = previous.get("transport") or {}
    previous_type = current_transport.get("type")
    replacing_same_listener = bool(replace and config.get("listen_port") == _port_value(current_transport.get("listen", ""))
                                   and previous_type == ("ipx" if config.get("pango_transport") == "ipx" else config.get("pango_transport")))
    _check_listen(config, allow_existing=replacing_same_listener)
    if config.get("peer"):
        peer = str(config["peer"])
        if not re.fullmatch(r"(?i)(?:[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?|\[[0-9a-f:]+\])", peer):
            raise ValueError("invalid Pango peer host")
    return {"ok": True, "id": ident}


def _port_value(value: object) -> int | None:
    if not isinstance(value, str) or ":" not in value:return None
    try:return int(value.rsplit(":", 1)[1])
    except ValueError:return None


def _atomic_write(path: Path, text: str, mode: int = 0o600) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix="." + path.name + ".", dir=str(path.parent))
    pending = Path(name)
    try:
        with os.fdopen(fd, "w") as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        pending.chmod(mode)
        os.chown(pending, 0, 0)
        os.replace(pending, path)
    finally:
        pending.unlink(missing_ok=True)


def create(ident: str, config: dict, *, validate_only: bool = False, replace: bool = False) -> dict:
    ident = _id(ident)
    desired = dict(config)
    desired["id"] = ident
    config_path, unit_path, state_path = _paths(ident)
    old = tomllib.loads(config_path.read_text()) if config_path.is_file() else {}
    if not desired.get("psk") and old:
        desired["psk"] = (old.get("security") or {}).get("psk")
    if not desired.get("license_key") and old:
        desired["license_key"] = (old.get("license") or {}).get("key")
    validate(ident, desired, replace=replace)
    if validate_only:
        return {"ok": True}
    verify_core()
    rendered = pango_engine.render_toml(desired)
    old_config = config_path.read_bytes() if config_path.is_file() else None
    old_unit = unit_path.read_bytes() if unit_path.is_file() else None
    was_active = subprocess.run(["/usr/bin/systemctl", "is-active", "--quiet", f"pango-{ident}.service"]).returncode == 0
    name = desired.get("tun_name") if desired.get("pango_type") == "tun" else ""
    unit = "\n".join((
        "[Unit]", f"Description=PenguTunnel {ident}", "After=network-online.target", "Wants=network-online.target",
        "StartLimitIntervalSec=0", "", "[Service]", "Type=simple",
        f"ExecStart={CORE} -config {config_path}", "Restart=on-failure", "RestartSec=2",
        "AmbientCapabilities=CAP_NET_ADMIN CAP_NET_RAW", "CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_RAW",
        "NoNewPrivileges=true", "LimitNOFILE=1048576", "StandardOutput=journal", "StandardError=journal",
        "", "[Install]", "WantedBy=multi-user.target", ""))
    try:
        _atomic_write(config_path, rendered)
        _atomic_write(unit_path, unit, 0o644)
        _run(["/usr/bin/systemctl", "daemon-reload"])
        _run(["/usr/bin/systemctl", "enable", f"pango-{ident}.service"])
        _run(["/usr/bin/systemctl", "restart" if replace else "start", f"pango-{ident}.service"], timeout=40)
        safe_config = {key: value for key, value in desired.items() if key not in ("psk", "license_key")}
        state = {"id": ident, "engine": "pango", "core_version": pango_engine.CORE_VERSION,
                 "config": safe_config, "interface": name, "sha256": CORE_SHA256}
        _atomic_write(state_path, json.dumps(state, sort_keys=True) + "\n")
    except Exception:
        _run_optional(["/usr/bin/systemctl", "disable", "--now", f"pango-{ident}.service"])
        _restore(config_path, old_config)
        _restore(unit_path, old_unit)
        _run_optional(["/usr/bin/systemctl", "daemon-reload"])
        if was_active and old_config is not None and old_unit is not None:
            _run_optional(["/usr/bin/systemctl", "start", f"pango-{ident}.service"])
        raise
    active = _run(["/usr/bin/systemctl", "is-active", f"pango-{ident}.service"]).stdout.strip()
    if active != "active":
        raise RuntimeError("Pango service did not become active")
    return {"ok": True, "id": ident, "active": True, "interface": name or None}


def _restore(path: Path, data: bytes | None) -> None:
    if data is None:
        path.unlink(missing_ok=True)
    else:
        _atomic_write(path, data.decode(), 0o644 if path.suffix == ".service" else 0o600)


def _run_optional(args: list[str]) -> None:
    subprocess.run(args, capture_output=True, text=True, timeout=30)


def status(ident: str) -> dict:
    ident = _id(ident)
    config_path, unit_path, state_path = _paths(ident)
    if not config_path.is_file() or not unit_path.is_file() or not state_path.is_file():
        return {"ok": False, "active": False, "error": "Pango tunnel is not managed here"}
    config = tomllib.loads(config_path.read_text())
    result = subprocess.run(["/usr/bin/systemctl", "show", f"pango-{ident}.service", "-p", "ActiveState", "-p", "SubState"], capture_output=True, text=True, timeout=8)
    values = dict(line.split("=", 1) for line in result.stdout.splitlines() if "=" in line)
    tun = config.get("tun") or {}
    interface = tun.get("name")
    addresses = []
    if interface and Path("/sys/class/net", interface).exists():
        ip = subprocess.run(["/usr/sbin/ip", "-json", "address", "show", "dev", interface], capture_output=True, text=True, timeout=8)
        if ip.returncode == 0:
            try: addresses = json.loads(ip.stdout)[0].get("addr_info", [])
            except (ValueError, IndexError, TypeError): pass
    return {"ok": True, "active": values.get("ActiveState") == "active", "state": values.get("ActiveState", "unknown"),
            "substate": values.get("SubState", "unknown"), "interface": interface or None, "addresses": addresses,
            "pango_type": "tun" if interface else "no-tun", "pango_transport": (config.get("transport") or {}).get("type")}


def operate(ident: str, action: str) -> dict:
    ident = _id(ident)
    if action not in ("start", "stop", "restart"):
        raise ValueError("unsupported Pango action")
    _, unit, state = _paths(ident)
    if not unit.is_file() or not state.is_file():
        raise ValueError("Pango tunnel is not managed here")
    _run(["/usr/bin/systemctl", action, f"pango-{ident}.service"], timeout=40)
    return status(ident)


def read_config(ident: str) -> dict:
    ident = _id(ident)
    config_path, unit_path, state_path = _paths(ident)
    if not config_path.is_file() or not unit_path.is_file() or not state_path.is_file():
        raise ValueError("Pango tunnel is not managed here")
    saved = json.loads(state_path.read_text())
    if saved.get("id") != ident or saved.get("engine") != "pango":
        raise ValueError("Pango ownership record is invalid")
    return {"ok": True, "config": saved.get("config", {})}


def logs(ident: str) -> dict:
    ident = _id(ident)
    _, unit, state = _paths(ident)
    if not unit.is_file() or not state.is_file():
        raise ValueError("Pango tunnel is not managed here")
    result = _run(["/usr/bin/journalctl", "--no-pager", "-u", f"pango-{ident}.service", "-n", "100", "-o", "cat"], timeout=12)
    return {"logs": result.stdout[-12000:]}


def delete(ident: str) -> dict:
    ident = _id(ident)
    config_path, unit_path, state_path = _paths(ident)
    if not state_path.is_file():
        if config_path.exists() or unit_path.exists():
            raise ValueError("Pango service/config exists without its ownership record; refusing cleanup")
        return {"ok": True, "already_removed": True}
    state = json.loads(state_path.read_text())
    if state.get("id") != ident or state.get("engine") != "pango" or state.get("sha256") != CORE_SHA256:
        raise ValueError("Pango ownership record is invalid; refusing cleanup")
    name = _owned_interface(config_path)
    if unit_path.exists():
        _run(["/usr/bin/systemctl", "disable", "--now", f"pango-{ident}.service"], timeout=40)
    if name:
        from network import verify_tunnel_link, remove_managed_link
        verify_tunnel_link(name, "pango")
        remove_managed_link(name, "pango")
    config_path.unlink(missing_ok=True)
    unit_path.unlink(missing_ok=True)
    state_path.unlink(missing_ok=True)
    _run_optional(["/usr/bin/systemctl", "daemon-reload"])
    return {"ok": True, "id": ident}
