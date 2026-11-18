#!/usr/bin/env python3
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))

from mesh_inventory import (
    LINK_POOL_CANDIDATES, MESH_POOL_CANDIDATES, choose_private_pool,
    filter_owned_mesh_resources, managed_mesh_resources,
)


legacy = managed_mesh_resources({
    "rmesh-link-old": {
        "kind": "wireguard", "interface": "wgmesh0",
        "inner_local": "172.30.127.168/31", "inner_peer": "172.30.127.169/31",
        "listen_port": 51820,
    }
})
snapshot = {"interfaces": ["wgmesh0", "eth0"], "udp_ports": [51820, 443],
            "networks": ["172.30.127.168/31", "172.30.127.169/32", "10.0.0.0/8"]}
filtered = filter_owned_mesh_resources(snapshot, legacy)
assert "wgmesh0" not in filtered["interfaces"]
assert 51820 not in filtered["udp_ports"]
assert "172.30.127.168/31" in filtered["networks"]
link_pool = choose_private_pool({"local": filtered}, candidates=LINK_POOL_CANDIDATES)
assert link_pool == "172.31.0.0/16", link_pool

new_backend = managed_mesh_resources({
    "rmesh-ipsec-link-a": {
        "kind": "ipsec-xfrm", "interface": "ipsec1234",
        "inner_local": "172.30.127.168/31", "inner_peer": "172.30.127.169/31",
    },
    "rmesh-bgp": {"kind": "mesh-bgp", "mesh_pool": "10.253.0.0/16"},
    "rmesh-routes": {"kind": "routes", "mesh_ip": "10.253.0.2",
                     "mesh_pool": "10.253.0.0/16", "routes": [],
                     "requires": ["rmesh-ipsec-link-a"]},
})
current = {"interfaces": ["ipsec1234", "eth0"], "udp_ports": [],
           "networks": ["172.30.127.168/31", "172.30.127.169/32",
                        "10.253.0.0/16", "172.31.5.0/24"]}
filtered = filter_owned_mesh_resources(current, new_backend)
assert filtered["networks"] == ["172.31.5.0/24"]
assert new_backend["link_pools"] == {"172.30.0.0/16"}
assert choose_private_pool({"local": filtered}, preferred=new_backend["link_pools"],
                           candidates=LINK_POOL_CANDIDATES) == "172.30.0.0/16"

old_mesh_pool = managed_mesh_resources({
    "rmesh-routes": {"kind": "routes", "mesh_ip": "10.253.0.2",
                     "mesh_pool": "10.253.0.0/16",
                     "routes": [{"prefix": "10.253.0.0/16"}],
                     "requires": ["rmesh-link-old"]},
})
assert "10.253.0.0/16" in {str(item) for item in old_mesh_pool["legacy_networks"]}
mesh_pool = choose_private_pool({"local": {"networks": ["10.253.0.0/16"]}},
                               candidates=MESH_POOL_CANDIDATES)
assert mesh_pool == "10.252.0.0/16", mesh_pool

print("check-mesh-inventory: OK")
