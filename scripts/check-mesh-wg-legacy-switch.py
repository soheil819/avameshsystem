#!/usr/bin/env python3
"""Verify pause/restore guards without touching systemd or host networking."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import mesh_wg_legacy_switch as switch


class Switch(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.folder=self.root/"network"
        self.folder.mkdir()
        (self.root/"mesh").mkdir()
        self.source,self.pool="10.10.0.5","10.10.0.0/16"
        self.cfg="fixture original managed routing policy\n"
        self.old=dict(mesh_ip=self.source,mesh_pool=self.pool)
        self.old_bgp=self.folder/"rmesh-bgp.json"
        self.old_routes=self.folder/"rmesh-routes.json"
        self.write(self.old_bgp,dict(kind="mesh-bgp",bird_conf=self.cfg,**self.old))
        self.write(self.old_routes,dict(kind="routes",requires=["rmesh-ipsec-existing"],routes=[],**self.old))
        consistent=dict(token="a"*24,borrowed={"device":"lo","ifindex":1,"source":self.source},
                        manifest=dict(source=self.source,pool=self.pool))
        self.write(self.folder/"rmesh-wg-route-address.json",dict(kind="mesh-wg-route-address",**consistent))
        self.write(self.folder/"rmesh-wg-route-select.json",dict(kind="mesh-wg-route-select",**consistent))
        self.bird=self.root/"mesh"/"bird.conf"
        self.bird.write_text(self.cfg)
        self.bird.chmod(0o640)
        self.receipt=self.root/"mesh-wireguard-retired"/"routing-pause.json"
        self.units={unit:"active" for unit in (switch._ROUTES,switch._BGP,switch._BIRD)}
        self.writes=[]
        self.enterContext(patch.object(switch,"require_legacy_pause_opt_in"))
        self.enterContext(patch.object(switch,"_LOCK",self.root/"lock"))
        self.enterContext(patch.object(switch,"_run",side_effect=self.systemd))

    @staticmethod
    def write(path,body):
        path.write_text(json.dumps(body))
        path.chmod(0o600)

    def systemd(self,*args):
        verb,unit=args[0],args[-1]
        self.assertIn(unit,self.units)
        if verb=="show":
            if "UnitFileState" in args:return "enabled"
            return self.units[unit]
        self.assertTrue(self.receipt.exists())
        self.writes.append((verb,unit))
        self.assertIn(unit,(switch._ROUTES,switch._BGP))
        self.units[unit]="active" if verb=="start" else "inactive"
        if unit==switch._BGP:self.units[switch._BIRD]=self.units[unit]
        return ""

    def test_scoped_verified_pause_keeps_files_and_is_reversible(self):
        old=(self.old_bgp.read_bytes(),self.old_routes.read_bytes())
        with patch.object(switch,"verify_live_generation",return_value=True):
            self.assertEqual(switch.pause(self.folder),{"ok":True,"paused":True,"rollback_saved":True})
            self.assertEqual(switch.pause(self.folder),{"ok":True,"paused":True,"rollback_saved":True})
        self.assertEqual(self.writes,[("stop",switch._BGP),("stop",switch._ROUTES)])
        self.assertEqual((self.old_bgp.read_bytes(),self.old_routes.read_bytes()),old)
        self.assertEqual(self.receipt.stat().st_mode&0o077,0)
        self.assertEqual(switch.restore(self.folder),{"ok":True,"restored":True})
        self.assertEqual(self.writes[-2:],[("start",switch._ROUTES),("start",switch._BGP)])

    def test_refuses_unverified_new_routes_or_foreign_bird_policy(self):
        with patch.object(switch,"verify_live_generation",return_value=False):
            with self.assertRaisesRegex(ValueError,"not verified"):
                switch.pause(self.folder)
        self.bird.write_text("unrelated BIRD config")
        with patch.object(switch,"verify_live_generation",return_value=True):
            with self.assertRaisesRegex(ValueError,"not the saved"):
                switch.pause(self.folder)
        self.assertFalse(self.writes)

    def test_failed_check_after_first_stop_restores_original_routing(self):
        with patch.object(switch,"verify_live_generation",side_effect=[True,False]):
            with self.assertRaisesRegex(RuntimeError,"prior routing restored"):
                switch.pause(self.folder)
        self.assertEqual(self.writes,[("stop",switch._BGP),("start",switch._BGP)])
        self.assertEqual(json.loads(self.receipt.read_text())["phase"],"restored")


if __name__=="__main__":
    unittest.main()
