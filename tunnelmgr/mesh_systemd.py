"""Systemd relationships for routed Mesh profile units."""
from __future__ import annotations

import re
from collections.abc import Iterable
import os
import tempfile
from pathlib import Path


def routes_unit_dropin(profile_ids: Iterable[str]) -> str:
    """Order routes after XFRM startup without coupling route lifetime to it."""
    ids = tuple(profile_ids)
    if not ids or any(not isinstance(ident, str) or
                      not re.fullmatch(r"[A-Za-z0-9_-]+", ident) for ident in ids):
        raise ValueError("route dependencies must be non-empty safe profile IDs")
    units = " ".join(f"tunnelmgr-network@{ident}.service" for ident in ids)
    return f"[Unit]\nWants={units}\nAfter={units}\n"


def migrate_routes_unit_dropin(path: str | Path) -> bool:
    """Convert a beta.23 route drop-in without restarting network services."""
    target = Path(path)
    if not target.is_file():
        return False
    old = target.read_text(encoding="utf-8")
    new, count = re.subn(
        r"(?m)^Requires=(?=tunnelmgr-network@rmesh-ipsec-)",
        "Wants=", old, count=1,
    )
    if count == 0:
        return False
    metadata = target.stat()
    fd, temporary = tempfile.mkstemp(prefix=f".{target.name}.", dir=target.parent)
    try:
        os.fchmod(fd, metadata.st_mode & 0o777)
        os.fchown(fd, metadata.st_uid, metadata.st_gid)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(new)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, target)
        directory_fd = os.open(target.parent, os.O_RDONLY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return True
