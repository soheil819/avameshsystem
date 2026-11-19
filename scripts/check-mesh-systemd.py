#!/usr/bin/env python3
"""Check that an XFRM link outage cannot stop the Mesh route profile."""
import sys
from tempfile import TemporaryDirectory
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_systemd import migrate_routes_unit_dropin, routes_unit_dropin


dropin = routes_unit_dropin(("rmesh-ipsec-link-a-12345678", "rmesh-ipsec-link-b-87654321"))
units = "tunnelmgr-network@rmesh-ipsec-link-a-12345678.service tunnelmgr-network@rmesh-ipsec-link-b-87654321.service"
assert f"Wants={units}" in dropin
assert f"After={units}" in dropin
assert "Requires=" not in dropin

for invalid in ((), ("bad profile",), ("ok", "../bad")):
    try:
        routes_unit_dropin(invalid)
    except ValueError:
        pass
    else:
        raise AssertionError(f"invalid route dependencies accepted: {invalid!r}")

with TemporaryDirectory() as directory:
    dropin_path = Path(directory) / "mesh.conf"
    dropin_path.write_text(
        "[Unit]\nRequires=tunnelmgr-network@rmesh-ipsec-old-12345678.service\n"
        "After=tunnelmgr-network@rmesh-ipsec-old-12345678.service\n",
        encoding="utf-8",
    )
    assert migrate_routes_unit_dropin(dropin_path) is True
    assert dropin_path.read_text(encoding="utf-8").startswith(
        "[Unit]\nWants=tunnelmgr-network@rmesh-ipsec-old-12345678.service\n"
    )
    assert migrate_routes_unit_dropin(dropin_path) is False

print("check-mesh-systemd: OK")
