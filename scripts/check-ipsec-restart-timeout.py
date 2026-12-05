#!/usr/bin/env python3
"""Check the bounded XFRM restart budget at the systemd operation boundary."""
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tunnelmgr"))

import profiles


PROFILE = {
    "kind": "ipsec-xfrm",
    "interface": "ipsec-test0",
    "if_id": 77,
    "connection_name": "mesh-test",
    "child_name": "mesh-child",
    "active": True,
}


class ProfileFile:
    def __init__(self, value=""):
        self.value = value

    def __truediv__(self, suffix):
        return ProfileFile(f"{self.value}/{suffix}")

    def exists(self):
        return self.value.endswith("rmesh-test.json")

    def read_text(self):
        if not self.exists():
            raise FileNotFoundError(self.value)
        return json.dumps(PROFILE)


def main():
    with (
        patch.object(profiles, "Path", side_effect=lambda _path: ProfileFile()),
        patch.object(profiles, "ensure_kernel_modules"),
        patch.object(
            profiles.subprocess,
            "run",
            return_value=SimpleNamespace(returncode=0, stdout="", stderr=""),
        ) as run,
    ):
        result = profiles.manage(
            {"group": "network", "action": "restart"}, "rmesh-test"
        )

    assert result["ok"] is True, result
    run.assert_called_once_with(
        ["systemctl", "restart", "tunnelmgr-network@rmesh-test.service"],
        capture_output=True,
        text=True,
        timeout=profiles.IPSEC_XFRM_RESTART_TIMEOUT,
    )
    assert profiles.IPSEC_XFRM_RESTART_TIMEOUT == 240
    assert profiles.IPSEC_XFRM_RESTART_TIMEOUT > 120  # unit stop+start bound
    print("check-ipsec-restart-timeout: OK")


if __name__ == "__main__":
    main()
