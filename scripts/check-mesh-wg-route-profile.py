#!/usr/bin/env python3
"""The static route service accepts only reserved names and verb pairs."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import mesh_wg_route_profile as profile
import network


def config(kind):
    return dict(kind=kind,token="a"*24,table=54000,priority=3200,
        manifest=dict(source="10.10.0.1",pool="10.10.0.0/16",terminal="unreachable",routes=[]))


class RouteService(unittest.TestCase):
    def test_only_exact_profile_may_reach_low_level_operation(self):
        for kind,name,verb,up in (
            ("mesh-wg-route-address","rmesh-wg-route-address","stage_host",True),
            ("mesh-wg-route-address","rmesh-wg-route-address","unstage_host",False),
            ("mesh-wg-route-select","rmesh-wg-route-select","select_host",True),
            ("mesh-wg-route-select","rmesh-wg-route-select","unselect_host",False),
        ):
            cfg=config(kind)
            with self.subTest(verb=verb), patch.object(profile,verb,return_value=True) as action:
                with self.assertRaises(ValueError):
                    profile.execute(cfg,"foreign",up,None,None)
                action.assert_not_called()
                self.assertTrue(profile.execute(cfg,name,up,None,None))
                action.assert_called_once()

    def test_runtime_requires_lab_opt_in_before_start(self):
        cfg=config("mesh-wg-route-address")
        with patch.object(profile,"require_lab_opt_in",side_effect=ValueError("not enabled")) as gate:
            with self.assertRaisesRegex(ValueError,"not enabled"):
                network.apply(cfg,True,"rmesh-wg-route-address")
            gate.assert_called_once()

if __name__=="__main__":
    unittest.main()
