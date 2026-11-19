#!/usr/bin/env python3
"""Check final Mesh verification with redundant and failed links."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_diagnostics import verification_failures


def sample_status():
    return {
        "ready": True,
        "nodes": [
            {"id": node, "active": True, "configured": True}
            for node in ("a", "b", "c", "d")
        ],
        "links": [
            {"id": "ab", "a": "a", "b": "b", "active": True},
            {"id": "bc", "a": "b", "b": "c", "active": True},
            {"id": "cd", "a": "c", "b": "d", "active": True},
            {"id": "ad", "a": "a", "b": "d", "active": False},
            {"id": "ac", "a": "a", "b": "c", "active": False},
        ],
        "stale_profiles": [],
    }


status = sample_status()
status["nodes"][0]["configured"] = False
assert verification_failures(status) == []  # Healthy alternate graph is enough.

status = sample_status()
status["links"][1]["active"] = False
status["links"][2]["active"] = False
assert "healthy IPsec/BGP/BFD links do not connect every Mesh node" in verification_failures(status)

status = sample_status()
status["nodes"][2]["active"] = False
assert "c: routing services are inactive" in verification_failures(status)

status = sample_status()
status["stale_profiles"] = [{"server": "d", "id": "rmesh-old"}]
assert "d/rmesh-old: obsolete profile remains" in verification_failures(status)

print("check-mesh-verification: OK")
