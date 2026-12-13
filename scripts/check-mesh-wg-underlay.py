#!/usr/bin/env python3
"""Offline tests for private UDP underlay planning for Mesh."""
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_wg_underlay import compile_policy, overlay_mtu, verify_underlay


def evidence(dev="base1", local="10.8.0.1", peer="10.8.0.2", mtu=1420):
    return dict(device=dev, local=local, peer=peer,
                link=dict(ifname=dev, mtu=mtu, flags=["UP"],
                          linkinfo=dict(info_kind="xfrm")),
                address=dict(ifname=dev, addr_info=[dict(local=local, family="inet")]),
                route=dict(dev=dev, dst=peer, from_=local, prefsrc=local))


class UnderlayTests(unittest.TestCase):
    def test_reverse_path_and_mtu(self):
        a = verify_underlay(**evidence())
        b = verify_underlay(**evidence("base2","10.8.0.2","10.8.0.1",1380))
        self.assertEqual(overlay_mtu(a,b),1320)
        with self.assertRaises(ValueError):
            overlay_mtu(a,a)

    def test_public_fallback_and_dead_device_rejected(self):
        mappers = (
            lambda e: e.update(peer="8.8.8.8"),
            lambda e: e["route"].update(dev="eth0"),
            lambda e: e["route"].update(gateway="10.8.0.254"),
            lambda e: e["route"].update(prefsrc="10.8.0.9"),
            lambda e: e["route"].update(type="blackhole"),
            lambda e: e["link"].update(flags=[]),
            lambda e: e["link"].update(linkinfo={"info_kind": "dummy"}),
            lambda e: e["address"].update(addr_info=[]),
        )
        for alter in mappers:
            e=copy.deepcopy(evidence())
            alter(e)
            with self.subTest(e=e), self.assertRaises(ValueError):
                verify_underlay(**e)

    def test_policy_default_is_prohibit_and_only_peer_uses_base(self):
        policy=compile_policy(verify_underlay(**evidence()),1)
        self.assertEqual(policy.install[0][:4],("route","add","prohibit","default"))
        self.assertIn("10.8.0.2/32",policy.install[1])
        self.assertIn("base1",policy.install[1])
        self.assertIn("10.8.0.1",policy.install[1])
        self.assertIn("fwmark",policy.install[2])
        self.assertEqual(policy.remove[0][0:2],("rule","del"))
        self.assertNotEqual(policy.fwmark,compile_policy(verify_underlay(**evidence()),2).fwmark)


if __name__ == "__main__":
    unittest.main()
