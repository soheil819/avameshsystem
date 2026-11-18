#!/usr/bin/env python3
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))

from mesh_cleanup import cleanup_phases, delete_mesh_profiles


profiles = ["other", "rmesh-zeta", "rmesh-routes", "rmesh-bgp", "rmesh-alpha"]
assert cleanup_phases(profiles) == (
    ("rmesh-bgp",), ("rmesh-routes",), ("rmesh-alpha", "rmesh-zeta"),
)

inventory = {
    "local": ["rmesh-bgp", "rmesh-routes", "rmesh-ipsec-a", "ordinary"],
    "edge": ["rmesh-bgp", "rmesh-routes", "rmesh-link-old"],
}
operations = []


def list_profiles(node):
    return inventory[node]


def delete_profile(node, profile):
    operations.append((node, profile))
    inventory[node].remove(profile)


result = delete_mesh_profiles(("local", "edge"), list_profiles, delete_profile)
assert result["ok"] is True
assert not result["remaining_profiles"]
assert operations[:2] == [("local", "rmesh-bgp"), ("edge", "rmesh-bgp")]
assert operations[2:4] == [("local", "rmesh-routes"), ("edge", "rmesh-routes")]
assert operations[-2:] == [("local", "rmesh-ipsec-a"), ("edge", "rmesh-link-old")]

inventory = {"edge": ["rmesh-bgp"]}
result = delete_mesh_profiles(("edge",), list_profiles,
                              lambda _node, _profile: (_ for _ in ()).throw(RuntimeError("offline")))
assert result["ok"] is False
assert result["remaining_profiles"] == [{"server": "edge", "id": "rmesh-bgp"}]
assert result["errors"][0]["server"] == "edge"

print("check-mesh-cleanup: OK")
