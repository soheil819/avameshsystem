#!/usr/bin/env python3
"""Verify the gated privilege boundary without touching host systemd."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import mesh_wg_route_manager as manager
import profiles


class Manager(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.profile_dir=self.root/"network"
        self.profile_dir.mkdir()
        self.enterContext(patch.object(manager,"_LOCK",self.root/"lock"))
        self.enterContext(patch.object(profiles,"Path",side_effect=lambda path:
            self.root if str(path)=="/etc/tunnelmgr" else Path(path)))
        self.kind="mesh-wg-route-address"
        self.cfg=dict(kind=self.kind,token="a"*24,table=54000,priority=3200,
            manifest=dict(source="10.10.0.1",pool="10.10.0.0/16",terminal="unreachable",routes=[]))

    def action(self,verb,name=None,**options):
        return profiles.manage(dict(group="network",action=verb,**options),name or "r"+self.kind)

    def test_disabled_or_wrong_name_never_writes_or_starts(self):
        with patch.object(manager,"require_lab_opt_in",side_effect=ValueError("not enabled")):
            with self.assertRaisesRegex(ValueError,"not enabled"):
                self.action("create",config=self.cfg)
            self.assertFalse(any(self.profile_dir.iterdir()))
        with self.assertRaisesRegex(ValueError,"reserved name"):
            self.action("create",name="other",config=self.cfg)

    def test_selector_uses_exact_lease_and_systemd_is_never_enabled(self):
        select={**self.cfg,"kind":"mesh-wg-route-select"}
        select_id="rmesh-wg-route-select"
        with patch.object(manager,"require_lab_opt_in"),patch.object(manager,"_run",return_value="active") as run:
            self.action("create",config=self.cfg)
            self.action("create",name=select_id,config=select)
            self.action("start",name=select_id)
            self.assertEqual([call.args[0] for call in run.call_args_list],["show","start","show"])
            run.reset_mock()
            with self.assertRaisesRegex(ValueError,"cannot be edited"):
                self.action("update",config=self.cfg,previous=self.cfg)
            with self.assertRaisesRegex(ValueError,"lease changed"):
                self.action("delete")
            run.assert_not_called()
            with patch.object(manager,"apply") as down:
                self.action("delete",previous=self.cfg)
                down.assert_called_once_with(self.cfg,False,"r"+self.kind)
            self.assertEqual([call.args[0] for call in run.call_args_list],["stop"])
            run.reset_mock()
            with self.assertRaisesRegex(ValueError,"does not match"):
                self.action("start",name=select_id)
            run.assert_not_called()


if __name__=="__main__":
    unittest.main()
