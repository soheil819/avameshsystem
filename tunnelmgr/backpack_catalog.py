"""Whitelisted presets for BackPack v2.1.0; catalog-only items never reach root."""
# ID : (group, upstream carrier, path for inner IP, outer network, extra)
HOSTNAME = r"(?i)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?"

MODES = {
    "tcp": ("reverse", "tcp", "overlay", "tcp", ""),
    "tcpmux": ("reverse", "tcpmux", "overlay", "tcp", ""),
    "ws": ("reverse", "ws", "overlay", "tcp", ""),
    "wsmux": ("reverse", "wsmux", "overlay", "tcp", ""),
    "stealth": ("reverse", "stealth", "overlay", "tcp", ""),
    "udp": ("reverse", "udp", "overlay", "udp", ""),
    "kcp": ("reverse", "kcp", "overlay", "udp", ""),
    "quic": ("reverse", "quic", "overlay", "udp", ""),
    "xdirvs": ("reverse", "xdi", "overlay", "icmp", ""),
    "sudoku": ("experimental", "tcpmux", "overlay", "tcp", "sudoku"),
    "ledger": ("experimental", "tcpmux", "overlay", "tcp", "ledger"),
    "tide": ("experimental", "tcpmux", "overlay", "tcp", "tide"),
    "chameleon": ("experimental", "tcpmux", "overlay", "tcp", "chameleon"),
    "direct-xdi": ("direct", "xdi", "native", "icmp", ""),
    "masque": ("direct", "masque", "native", "udp", ""),
    "gre": ("direct", "gre", "native", "none", ""),
    "ip6gre": ("direct", "ip6gre", "native", "none", ""),
    "fou-gre": ("kernel", "fou-gre", "native", "udp", ""),
    "xgre": ("kernel", "xgre", "native", "none", ""),
    "gue-ipip": ("kernel", "gue-ipip", "native", "udp", ""),
    "ipip": ("kernel", "ipip", "native", "none", ""),
    "wss": ("reverse", "wss", "overlay", "tcp", ""),
    "wssmux": ("reverse", "wssmux", "overlay", "tcp", ""),
    "pck": ("reverse", "pck", "overlay", "raw", ""),
    "direct-pck": ("direct", "pck", "overlay", "raw", ""),
    "direct-sni": ("direct", "sni", "native", "raw", ""),
    "direct-spoof": ("direct", "spoof", "native", "raw", ""),
    "sit": ("kernel", "sit", "native", "none", ""),
    "awg": ("direct", "amneziawg", "native", "udp", ""),
    "native": ("helpers", "native", "overlay", "tcp", ""),
    "xhttp": ("helpers", "xhttp", "overlay", "tcp", ""),
    "vision": ("helpers", "vision", "overlay", "tcp", ""),
}


def active(name):
    row = MODES.get(name) if isinstance(name, str) else None
    if not row or not row[2]:
        raise ValueError("this BackPack mode is listed but cannot be created in this build")
    return row


def unencrypted(mode):
    group,carrier,_,_,_=mode
    return group=="kernel" or carrier in ("gre","ip6gre")
