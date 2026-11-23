"""Pango core capability and endpoint configuration helpers.

Keep the core's transport vocabulary and TOML generation out of tunnelctl.py.
The supported entries mirror the supplied PenguTunnel 6.2.1 manager.
"""
from __future__ import annotations

import ipaddress
import re

CORE_VERSION = "6.2.1"
TUN_TRANSPORTS = ("tcp", "udp", "dns", "ssh", "PGprotocol-NUM1", "PGprotocol-NUM2", "PGprotocol-NUM3")
IPX_PROFILES = ("icmp", "ipip", "ospf", "gre", "ah", "esp")
L4_TRANSPORTS = ("tcpfwd", "tls", "ws", "wss", "xhttp", "xhttps")
TRANSPORTS = frozenset((*TUN_TRANSPORTS, "ipx", *L4_TRANSPORTS))
TUN_TYPES = frozenset((*TUN_TRANSPORTS, "ipx"))
CAPABILITIES = {
    "modes": [
        {"id": "tun", "transports": [*TUN_TRANSPORTS, "ipx"]},
        {"id": "no-tun", "transports": list(L4_TRANSPORTS)},
    ],
    "ipx_profiles": list(IPX_PROFILES),
    "source": "bundled PenguTunnel 6.2.1 Offline Fix1 manager workflow",
}


def _string(value: object, label: str, maximum: int = 4096) -> str:
    if not isinstance(value, str) or not value or len(value) > maximum or any(ch in value for ch in "\x00\r\n"):
        raise ValueError(f"invalid Pango {label}")
    return value


def _quote(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _port(value: object, label: str) -> int:
    if type(value) is not int or not 1 <= value <= 65535:
        raise ValueError(f"Pango {label} must be 1..65535")
    return value


def peer_target(config: dict, default_peer: str) -> str:
    """Return the actual destination used by a CDN dialing endpoint."""
    if config.get("pango_type") == "no-tun" and config.get("mode") == "client" and config.get("reach_mode") in ("cdn", "cdnspoof"):
        return str(config.get("edge_ip") or config.get("cdn_domain") or default_peer)
    return default_peer


def validate(config: dict) -> dict:
    if not isinstance(config, dict):
        raise ValueError("Pango configuration must be an object")
    kind = config.get("pango_type")
    transport = config.get("pango_transport")
    role = config.get("mode")
    if kind not in ("tun", "no-tun"):
        raise ValueError("Select a supported Pango tunnel type")
    expected = TUN_TYPES if kind == "tun" else frozenset(L4_TRANSPORTS)
    if transport not in expected:
        raise ValueError("Pango transport is incompatible with the selected tunnel type")
    if role not in ("server", "client", "dualway"):
        raise ValueError("Pango role must be server, client, or dualway")
    if role == "dualway" and (kind != "tun" or transport not in ("tcp", "udp")):
        raise ValueError("Pango dualway is supported only for TUN over TCP or UDP")
    if kind == "no-tun" and config.get("l4_direction", "reverse") not in ("direct", "reverse"):
        raise ValueError("Pango L4 direction must be direct or reverse")
    reach = config.get("reach_mode", "simple")
    if reach not in ("simple", "cdn", "spoof", "cdnspoof"):
        raise ValueError("unsupported Pango L4 reach mode")
    if kind == "no-tun":
        if reach in ("cdn", "cdnspoof") and transport not in ("ws", "wss", "xhttp", "xhttps"):
            raise ValueError("Pango CDN mode requires WS or XHTTP")
        if reach == "cdnspoof" and transport == "tls":
            raise ValueError("Pango TLS transport cannot combine CDN and SNI spoof")
        if reach in ("spoof", "cdnspoof") and (transport not in ("tls", "ws", "wss", "xhttp", "xhttps") or config.get("l4_direction") != "direct"):
            raise ValueError("Pango SNI spoof requires a direct TLS, WS, or XHTTP tunnel")
        domain = config.get("cdn_domain")
        if reach in ("cdn", "cdnspoof"):
            domain = _string(domain, "CDN domain", 253)
            if not re.fullmatch(r"(?i)(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]", domain):
                raise ValueError("invalid Pango CDN domain")
        if config.get("edge_ip"):
            ipaddress.IPv4Address(_string(config["edge_ip"], "CDN edge IP", 15))
        if reach in ("spoof", "cdnspoof"):
            names = _string(config.get("sni_spoof_names"), "SNI spoof names", 2048)
            if any(not re.fullmatch(r"(?i)(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]", item.strip()) for item in names.split(",")):
                raise ValueError("invalid Pango SNI spoof domain list")
            ttl = config.get("sni_spoof_ttl", 0)
            if type(ttl) is not int or not 0 <= ttl <= 255:
                raise ValueError("Pango SNI spoof TTL must be 0..255")
            if type(config.get("sni_spoof_strict", False)) is not bool:
                raise ValueError("Pango SNI spoof strict must be boolean")
    ident = config.get("id")
    if not isinstance(ident, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,47}", ident):
        raise ValueError("invalid Pango tunnel ID")
    if kind == "tun":
        address = ipaddress.ip_interface(_string(config.get("tun_local"), "TUN address", 64))
        if not address.ip.is_private:
            raise ValueError("Pango TUN addresses must be private")
        if not re.fullmatch(r"[A-Za-z0-9_]{1,15}", str(config.get("tun_name", ""))):
            raise ValueError("invalid Pango TUN interface name")
        if type(config.get("tun_mtu")) is not int or not 576 <= config["tun_mtu"] <= 9000:
            raise ValueError("Pango MTU must be 576..9000")
        _port(config.get("health_port"), "health port")
        if transport == "ipx":
            if config.get("ipx_profile") not in IPX_PROFILES:
                raise ValueError("unsupported Pango IPX profile")
            ipaddress.IPv4Address(_string(config.get("local_ip"), "outer local IP", 15))
            ipaddress.IPv4Address(_string(config.get("peer_ip"), "outer peer IP", 15))
        else:
            if role in ("server", "dualway"):
                _port(config.get("listen_port"), "listen port")
            if role in ("client", "dualway"):
                _port(config.get("peer_port"), "peer port")
                _string(config.get("peer"), "peer", 255)
    else:
        _port(config.get("health_port"), "health port")
        if role == "server":
            _port(config.get("listen_port"), "listen port")
        else:
            _port(config.get("peer_port"), "peer port")
    psk = config.get("psk")
    if psk is not None:
        psk = _string(psk, "PSK", 4096)
        if len(psk) < 16:
            raise ValueError("Pango PSK must contain at least 16 characters")
    algorithm = config.get("algorithm", "aes-256-gcm")
    if algorithm not in ("aes-256-gcm", "chacha20-poly1305", "none"):
        raise ValueError("unsupported Pango encryption algorithm")
    if config.get("tuning_profile", "balance") not in ("fast", "balance", "resource", "gaming"):
        raise ValueError("unsupported Pango tuning profile")
    workers = config.get("workers", 0)
    if type(workers) is not int or not 0 <= workers <= 256:
        raise ValueError("Pango workers must be 0..256")
    stream_window = config.get("stream_window", 0)
    if type(stream_window) is not int or not 0 <= stream_window <= 256:
        raise ValueError("Pango stream window must be 0..256 MB")
    if type(config.get("auto_tuning", False)) is not bool:
        raise ValueError("Pango auto tuning must be boolean")
    pool = config.get("pool", 2)
    if type(pool) is not int or not 1 <= pool <= 4096:
        raise ValueError("Pango connection pool must be 1..4096")
    if config.get("tls_fingerprint", "chrome") not in ("chrome", "firefox", "safari", "edge", "ios"):
        raise ValueError("unsupported Pango TLS fingerprint")
    for key, label in (("ws_path", "WebSocket path"), ("xhttp_path", "XHTTP path")):
        if config.get(key) is not None:
            path = _string(config[key], label, 2048)
            if not path.startswith("/") or " " in path:
                raise ValueError(f"invalid Pango {label}")
    for key, label in (("ws_host", "WebSocket Host"), ("xhttp_host", "XHTTP Host"), ("sni", "SNI")):
        if config.get(key):
            _string(config[key], label, 253)
    if type(config.get("xhttp_cdn", False)) is not bool:
        raise ValueError("Pango XHTTP CDN mode must be boolean")
    if config.get("l4_header") and (transport != "tcpfwd" or config.get("l4_header") not in ("PGprotocol-NUM1", "PGprotocol-NUM2", "PGprotocol-NUM3")):
        raise ValueError("Pango custom L4 header is supported only for TCP forward")
    if kind == "no-tun" and role == "server" and not config.get("forward_ports"):
        raise ValueError("Pango no-TUN server requires at least one forwarded port")
    ports = config.get("forward_ports", [])
    if not isinstance(ports, list) or len(ports) > 128:
        raise ValueError("invalid Pango core forward port list")
    for value in ports:
        if not isinstance(value, str):
            raise ValueError("invalid Pango core forward port list")
        match = re.fullmatch(r"(?:(udp)/)?(\d{1,5})(?:-(\d{1,5}))?(?:=(\d{1,5}))?(?: proxy_protocol=true)?", value)
        if not match:
            raise ValueError("invalid Pango core forward port list")
        start, end, mapped = (int(match.group(index)) if match.group(index) else None for index in (2, 3, 4))
        if not 1 <= start <= 65535 or (end is not None and not start <= end <= 65535) or (mapped is not None and not 1 <= mapped <= 65535):
            raise ValueError("Pango forward ports must be within 1..65535 and ordered")
    return config


def render_toml(config: dict) -> str:
    """Render the config keys consumed by the supplied 6.2.1 core."""
    validate(config)
    kind = config["pango_type"]
    transport = config["pango_transport"]
    role = config["mode"]
    core_type = "ipx" if transport == "ipx" else transport
    lines = ["[transport]", f"type = {_quote(core_type)}", f"mode = {_quote(role)}"]
    if transport != "ipx":
        if role in ("server", "dualway"):
            lines.append(f"listen = {_quote('0.0.0.0:' + str(config['listen_port']))}")
        if role in ("client", "dualway"):
            peer = _string(config.get("peer"), "peer", 255)
            lines.append(f"remote = {_quote(peer + ':' + str(config['peer_port']))}")
    if transport != "ipx":
        lines.append(f"pool_connection = {int(config.get('pool', 2))}")
    if kind == "no-tun":
        # The supplied installer writes this key only for direct mode; reverse
        # is the core default and is intentionally left unset.
        if config.get("l4_direction") == "direct":
            lines.append('l4_direction = "direct"')
        header = config.get("l4_header")
        if header in ("PGprotocol-NUM1", "PGprotocol-NUM2", "PGprotocol-NUM3") and transport == "tcpfwd":
            lines.append(f"l4_header = {_quote(header)}")
        if transport in ("tls", "wss", "xhttps"):
            sni = config.get("cdn_domain") if config.get("reach_mode") in ("cdn", "cdnspoof") else config.get("sni")
            if sni:
                lines.append(f"sni = {_quote(_string(sni, 'SNI', 253))}")
            lines.append(f"tls_fingerprint = {_quote(str(config.get('tls_fingerprint', 'chrome')))}")
        if transport in ("ws", "wss"):
            lines.append(f"ws_path = {_quote(str(config.get('ws_path', '/ws')))}")
            if config.get("reach_mode") in ("cdn", "cdnspoof"):
                lines.append(f"ws_host = {_quote(config['cdn_domain'])}")
        if transport in ("xhttp", "xhttps"):
            lines.append(f"xhttp_path = {_quote(str(config.get('xhttp_path', '/xhttp')))}")
            if config.get("reach_mode") in ("cdn", "cdnspoof"):
                lines.append(f"xhttp_host = {_quote(config['cdn_domain'])}")
            if config.get("xhttp_cdn"):
                lines.append("xhttp_cdn = true")
        if config.get("reach_mode") in ("spoof", "cdnspoof"):
            lines.append("sni_spoof = true")
            lines.append(f"sni_spoof_names = {_quote(config['sni_spoof_names'])}")
            if config.get("sni_spoof_ttl", 0):
                lines.append(f"sni_spoof_ttl = {config['sni_spoof_ttl']}")
            if config.get("sni_spoof_strict"):
                lines.append("sni_spoof_strict = true")
    lines.extend(["", "[tun]", f"name = {_quote(str(config.get('tun_name', '')))}" if kind == "tun" else "# no TUN device for this L4 mode"])
    if kind == "tun":
        lines.extend((f"address = {_quote(config['tun_local'])}", f"mtu = {config['tun_mtu']}"))
    lines.append(f"health_port = {config['health_port']}")
    if transport == "ipx":
        profile = _string(config["ipx_profile"], "IPX profile", 16)
        lines.extend(("", "[ipx]", f"mode = {_quote(role)}", f"profile = {_quote(profile)}",
                      f"listen_ip = {_quote(str(config['local_ip']))}", f"dst_ip = {_quote(str(config['peer_ip']))}"))
        if config.get("interface"):
            lines.append(f"interface = {_quote(_string(config['interface'], 'outer interface', 15))}")
        if profile == "icmp":
            lines.append(f"icmp_type = {int(config.get('icmp_type', 0))}")
            lines.append(f"icmp_code = {int(config.get('icmp_code', 0))}")
    lines.extend(("", "[security]", f"enable_encryption = {'false' if config.get('algorithm') == 'none' else 'true'}"))
    if config.get("algorithm") != "none":
        lines.append(f"algorithm = {_quote(config.get('algorithm', 'aes-256-gcm'))}")
    if config.get("psk"):
        lines.append(f"psk = {_quote(config['psk'])}")
    if config.get("license_key"):
        lines.extend(("", "[license]", f"key = {_quote(_string(config['license_key'], 'license key', 2048))}"))
    lines.extend(("", "[health]", "heartbeat_interval = 10", "heartbeat_timeout = 25", "", "[tuning]",
                  f"auto_tuning = {'true' if config.get('auto_tuning', False) else 'false'}", f"profile = {_quote(str(config.get('tuning_profile', 'balance')))}",
                  f"workers = {int(config.get('workers', 0))}", "channel_size = 0", "so_sndbuf = 0", "batch_size = 0",
                  f"stream_window = {int(config.get('stream_window', 0))}",
                  "", "[logging]", 'level = "info"'))
    if config.get("forward_ports"):
        ports = config["forward_ports"]
        lines.extend(("", "[forward]", "proxy_protocol = false", "ports = ["))
        lines.extend(f"  {_quote(value)}," for value in ports)
        lines.append("]")
    return "\n".join(lines) + "\n"
