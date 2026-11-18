#!/usr/bin/env python3
"""Offline contract checks and example for the pure BIRD 2 config renderer."""

from __future__ import annotations

import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tunnelmgr"))

from mesh_bgp import MeshBGPError, render_bird_config  # noqa: E402


NODE_ASN = 4_200_001_001
PEERS = [
    {"asn": 4_200_001_002, "local_ip": "172.29.0.0", "peer_ip": "172.29.0.1", "interface": "am000001"},
    {"asn": 4_200_001_003, "local_ip": "172.29.0.2", "peer_ip": "172.29.0.3", "interface": "am000002"},
]
PREFIXES = ["10.253.0.0/16", "192.168.80.0/24"]


def check() -> str:
    config = render_bird_config(
        NODE_ASN,
        "192.168.250.1",
        PREFIXES,
        PEERS,
    )
    expected = (
        "router id 192.168.250.1;",
        "if net ~ [ 10.253.0.0/16+, 192.168.80.0/24+ ] then accept;",
        "protocol bfd ava_mesh_bfd {",
        'neighbor 172.29.0.1 dev "am000001" local 172.29.0.0;',
        f"local 172.29.0.0 as {NODE_ASN};",
        "neighbor 172.29.0.1 as 4200001002;",
        "bfd yes;",
        "import filter ava_mesh_import;",
        "export filter ava_mesh_export;",
        "reject;",
    )
    for text in expected:
        assert text in config, f"missing expected BIRD statement: {text}"
    assert config.count("protocol bgp ") == 2
    assert config.count("filter ava_mesh_import {") == 1
    assert config.count("filter ava_mesh_export {") == 1
    assert "192.168.81.0" not in config
    assert "0.0.0.0/0" not in config
    assert render_bird_config(NODE_ASN, "192.168.250.1", PREFIXES, list(reversed(PEERS))) == config
    # Separate tunnels to the same router legitimately repeat its ASN.
    duplicate_asn = [{**PEERS[0], "peer_ip": "172.29.0.5", "local_ip": "172.29.0.4", "interface": "am000005"}]
    parallel = render_bird_config(NODE_ASN, "192.168.250.1", PREFIXES, [PEERS[0], duplicate_asn[0]])
    assert parallel.count("as 4200001002;") == 2

    invalid_cases = (
        lambda: render_bird_config(64511, "192.168.250.1", PREFIXES, PEERS),
        lambda: render_bird_config(NODE_ASN, "8.8.8.8", PREFIXES, PEERS),
        lambda: render_bird_config(NODE_ASN, "192.168.250.1", ["0.0.0.0/0"], PEERS),
        lambda: render_bird_config(NODE_ASN, "192.168.250.1", PREFIXES,
                                   [{**PEERS[0], "interface": 'wg0"; include "/tmp/x'}]),
        lambda: render_bird_config(NODE_ASN, "192.168.250.1", PREFIXES,
                                   [{**PEERS[0], "asn": NODE_ASN}]),
    )
    for case in invalid_cases:
        try:
            case()
        except MeshBGPError:
            continue
        raise AssertionError("unsafe BIRD input was accepted")
    return config


if __name__ == "__main__":
    generated = check()
    print("check-mesh-bgp: OK")
    print(generated, end="")

