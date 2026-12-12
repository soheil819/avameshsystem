#!/usr/bin/env python3
"""Ensure preview waits while Mesh profile mutations are in progress."""
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
import tunnelctl


entered = threading.Event()
release = threading.Event()
calls = []
original = tunnelctl._routed_mesh_live_plan_locked


def blocking_plan(data=None, progress=None):
    calls.append(threading.get_ident())
    if len(calls) == 1:
        entered.set()
        if not release.wait(2):
            raise RuntimeError("test synchronization timed out")
    return {"ready": True}


tunnelctl._routed_mesh_live_plan_locked = blocking_plan
first = threading.Thread(target=tunnelctl.routed_mesh_live_plan)
second = threading.Thread(target=tunnelctl.routed_mesh_live_plan)
first.start()
assert entered.wait(1), "first preview did not enter the planner"
second.start()
time.sleep(0.05)
assert len(calls) == 1, "concurrent preview entered while another planner held the Mesh lock"
release.set()
first.join(1)
second.join(1)
tunnelctl._routed_mesh_live_plan_locked = original
assert not first.is_alive() and not second.is_alive(), "preview thread remained blocked"
assert calls[0] != calls[1], "both preview calls did not run"

entered.clear()
release.clear()
calls.clear()
original_status = tunnelctl._routed_mesh_static_status
tunnelctl._routed_mesh_static_status = blocking_plan
first = threading.Thread(target=tunnelctl.routed_mesh_status)
second = threading.Thread(target=tunnelctl.routed_mesh_status)
first.start()
assert entered.wait(1), "first status read did not enter the status collector"
second.start()
time.sleep(0.05)
assert len(calls) == 1, "concurrent status read entered during another Mesh read"
release.set()
first.join(1)
second.join(1)
tunnelctl._routed_mesh_static_status = original_status
assert not first.is_alive() and not second.is_alive(), "status thread remained blocked"
assert calls[0] != calls[1], "both status calls did not run"
print("check-mesh-preview-lock: OK")
