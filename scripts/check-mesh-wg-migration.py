#!/usr/bin/env python3
"""Prove legacy classification fails closed and never invokes swanctl."""
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
from mesh_wg_migration import is_cold
import tunnelctl

ID="rmesh-ipsec-link-123"
CFG={"kind":"ipsec-xfrm","interface":"ipsecab","if_id":0xab}
COLD="ActiveState=inactive\nLoadState=loaded\nUnitFileState=disabled\n"


class ColdLegacy(unittest.TestCase):
    def test_idle_legacy_record_does_not_query_shared_ike(self):
        calls=[]
        def fixture(argv):
            calls.append(argv)
            if argv[0].endswith("systemctl"):
                return COLD
            self.assertTrue(argv[0].endswith("/ip"))
            return "[]"
        self.assertTrue(is_cold(ID,CFG,call=fixture,has_config=lambda path:False))
        self.assertTrue(any("nokeys" in argv for argv in calls))
        self.assertFalse(any("swanctl" in " ".join(argv) for argv in calls))

    def test_unit_enabled_or_active_or_config_present_or_xfrm_state_blocks_apply(self):
        for state,configured,row in (
            (COLD.replace("disabled","enabled"),False,[]),
            (COLD.replace("=inactive","=active"),False,[]),
            (COLD,True,[]),
            (COLD,False,[{"ifname":"ipsecab"}]),
            (COLD,False,[{"if_id":"0xab"}]),
        ):
            def fixture(argv):
                return state if argv[0].endswith("systemctl") else json.dumps(row)
            self.assertFalse(is_cold(ID,CFG,call=fixture,has_config=lambda path:configured))
        def unsupported(argv):
            if argv[0].endswith("systemctl"):
                return COLD
            raise subprocess.CalledProcessError(1,argv)
        self.assertFalse(is_cold(ID,CFG,call=unsupported,has_config=lambda path:False))

    def test_text_xfrm_dump_and_empty_success_are_distinguished_from_an_error(self):
        for raw,expected in (("",True),
                             ("src 10.1.1.1 dst 10.1.1.2\n\tdir out if_id 0xab\n",False),
                             ("src 10.1.1.1 dst 10.1.1.2\n\tdir out if_id 0xcc\n",True),
                             ("src 10.1.1.1 dst 10.1.1.2\n\tif_id garbage\n",False),
                             ("unexpected iproute output",False)):
            def fixture(argv):
                if argv[0].endswith("systemctl"):
                    return COLD
                return raw if "xfrm" in argv else "[]"
            self.assertEqual(is_cold(ID,CFG,call=fixture,has_config=lambda path:False),expected)

    def test_only_positively_proven_cold_xfrm_is_ignored(self):
        with patch.object(tunnelctl,"_routed_mesh_profile_action",return_value={"ok":True,"cold":True}) as check:
            result=tunnelctl._mesh_wg_blocking_profiles("local",{},{
                ID:{"config":CFG},
                "rmesh-bgp":{"config":{"kind":"mesh-bgp"}},
            })
            self.assertEqual(result,["rmesh-bgp"])
            check.assert_called_once_with("local",{},ID,"mesh-legacy-cold-check")


if __name__=="__main__":
    unittest.main()
