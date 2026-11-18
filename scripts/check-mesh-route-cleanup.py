#!/usr/bin/env python3
"""Verify route teardown tolerates link profiles removed before their routes."""
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
import network


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp)
    profiles = root / "profiles"
    runtime = root / "runtime"
    proc = root / "proc"
    profiles.mkdir()
    rpf_dir = runtime / "mesh-rp-filter"
    rpf_dir.mkdir(parents=True)
    forward_state = runtime / "mesh-ip-forward"
    forward_state.write_text("0")
    forward_knob = proc / "ip_forward"
    proc.mkdir()
    forward_knob.write_text("1")
    interface = "am0001"
    rpf_knob = proc / interface / "rp_filter"
    rpf_knob.parent.mkdir(parents=True)
    rpf_knob.write_text("2")
    (rpf_dir / f"{interface}.state").write_text("1")

    profile = {
        "kind": "routes", "mesh_ip": "10.253.0.2",
        "mesh_pool": "10.253.0.0/24", "routes": [
            {"prefix": "10.0.0.0/8", "nexthops": []},
        ], "requires": ["rmesh-link-already-deleted"],
    }
    calls = []
    def fake_run(command, **_kwargs):
        calls.append(command)
        return SimpleNamespace(returncode=0, stderr="", stdout="")

    with (patch.object(network, "NETWORK_PROFILE_DIR", profiles),
          patch.object(network, "MESH_RUNTIME_DIR", runtime),
          patch.object(network, "IPV4_FORWARD_KNOB", forward_knob),
          patch.object(network, "IPV4_RPF_ROOT", proc),
          patch.object(network, "run", return_value=None),
          patch.object(network.subprocess, "run", side_effect=fake_run)):
        network.apply(profile, False, "rmesh-routes")

    assert forward_knob.read_text() == "0"
    assert not forward_state.exists()
    assert rpf_knob.read_text() == "1"
    assert not (rpf_dir / f"{interface}.state").exists()
    assert not rpf_dir.exists()
    assert any(command[1:4] == ["route", "del", "10.0.0.0/8"] for command in calls)
    assert any(command[1:4] == ["address", "del", "10.253.0.2/32"] for command in calls)

print("check-mesh-route-cleanup: OK")
