#!/usr/bin/env python3
"""Offline tests for private UDP underlay planning for Mesh."""
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
from mesh_wg_underlay import compile_policy, overlay_mtu, verify_underlay, kernel_l2tp_session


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

    def test_l2tp_requires_unique_attested_kernel_ownership_and_still_checks_route(self):
        facts=evidence()
        facts["link"].update(link_type="ether",linkinfo={})
        ids=dict(tunnel_id=11,peer_tunnel_id=22,session_id=33,peer_session_id=44)
        row=dict(interface="base1",**ids)
        self.assertTrue(kernel_l2tp_session([row],"base1",ids))
        self.assertFalse(kernel_l2tp_session([row,row],"base1",ids))
        self.assertFalse(kernel_l2tp_session([dict(row,peer_tunnel_id=23)],"base1",ids))
        self.assertFalse(kernel_l2tp_session([row],"eth0",ids))
        with self.assertRaises(ValueError):
            verify_underlay(**facts)
        self.assertEqual(verify_underlay(**facts,l2tp_attested=True).device,"base1")
        facts["route"]["dev"]="eth0"
        with self.assertRaises(ValueError):
            verify_underlay(**facts,l2tp_attested=True)
        facts=evidence()
        facts["link"].update(link_type="ether",linkinfo={"info_kind":"bridge"})
        with self.assertRaises(ValueError):
            verify_underlay(**facts,l2tp_attested=True)

    def test_root_check_reads_exact_saved_endpoints_and_session(self):
        import json
        import tempfile
        from unittest.mock import patch, Mock
        import profiles
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/'network').mkdir()
            profile=dict(kind="l2tpv3",interface="base1",inner_local="10.8.0.1/30",
                         inner_peer="10.8.0.2/30",tunnel_id=11,peer_tunnel_id=22,
                         session_id=33,peer_session_id=44,encap="ip",
                         outer_local="192.0.2.1",outer_peer="192.0.2.2",mtu=1400)
            (root/'network'/'native-base1.json').write_text(json.dumps(profile))
            req=dict(op='profile',group='network',id='native-base1',action='mesh-l2tp-proof',
                     interface='base1',source='10.8.0.1',endpoint='10.8.0.2')
            keys=('interface','tunnel_id','peer_tunnel_id','session_id','peer_session_id')
            row={k:profile[k] for k in keys}
            with patch.object(profiles,'Path',return_value=root), patch.object(
                    profiles.subprocess,'run',return_value=Mock(returncode=0,stdout=json.dumps([row]))) as cmd:
                self.assertEqual(profiles.manage(req,req['id']),{'ok':True})
                cmd.assert_called_once_with(['/usr/sbin/ip','-json','l2tp','show','session'],
                                            capture_output=True,text=True,timeout=8)
                with self.assertRaises(ValueError):
                    profiles.manage(dict(req,endpoint='10.8.0.3'),req['id'])
                with self.assertRaises(ValueError):
                    profiles.manage(dict(req,interface='eth0'),req['id'])
                cmd.return_value.stdout=json.dumps([dict(row,peer_session_id=99)])
                self.assertEqual(profiles.manage(req,req['id']),{'ok':False})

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
