#!/usr/bin/env python3
"""Verify the gated privilege boundary without touching host systemd."""
from pathlib import Path
import json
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
        self.enterContext(patch.object(manager,"require_migration_opt_in"))
        self.live=self.enterContext(patch.object(manager,"verify_live_generation",return_value=True))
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

    def test_lost_kernel_ack_retains_receipt_and_retries_only_the_same_change(self):
        select={**self.cfg,"kind":"mesh-wg-route-select"}
        select_id="rmesh-wg-route-select"
        next_hop={"prefix":"10.10.0.2/32","via":"10.9.0.1",
                  "device":"amw12345678","edge":"fixture"}
        args=dict(previous=self.cfg,prefix=next_hop["prefix"],replacement=next_hop)
        recovery=self.profile_dir/"rmesh-wg-route-address.pending"
        with patch.object(manager,"require_lab_opt_in"):
            self.action("create",config=self.cfg)
            self.action("create",name=select_id,config=select)
            with patch.object(manager,"reconcile_address_routes",side_effect=OSError("lost ACK")):
                with self.assertRaises(OSError):
                    self.action("mesh-route-reconcile",**args)
            self.assertTrue(recovery.is_file())
            self.assertEqual(self.action("read")["config"],self.cfg)
            with self.assertRaisesRegex(ValueError,"pending"):
                self.action("delete",previous=self.cfg)
            with self.assertRaisesRegex(ValueError,"different"):
                self.action("mesh-route-reconcile",**{**args,"replacement":None})
            with patch.object(manager,"reconcile_address_routes") as kernel:
                candidate=self.action("mesh-route-reconcile",**args)["config"]
                self.assertEqual(candidate["manifest"]["source"],self.cfg["manifest"]["source"])
                self.assertEqual(candidate["manifest"]["routes"],[next_hop])
                kernel.assert_called_once_with(self.cfg,candidate,args["prefix"],next_hop)
                self.assertFalse(recovery.exists())
                self.assertEqual(self.action("read",name=select_id)["config"]["manifest"],candidate["manifest"])
                kernel.reset_mock()
                self.assertEqual(self.action("mesh-route-reconcile",**args)["config"],candidate)
                kernel.assert_called_once_with(candidate,candidate,args["prefix"],next_hop)


    def test_down_node_does_not_journal_a_new_route_change(self):
        selector={**self.cfg,"kind":"mesh-wg-route-select"}
        next_hop={"prefix":"10.10.0.2/32","via":"10.9.0.1",
                  "device":"amw12345678","edge":"fixture"}
        args=dict(previous=self.cfg,prefix=next_hop["prefix"],replacement=next_hop)
        recovery=self.profile_dir/"rmesh-wg-route-address.pending"
        with patch.object(manager,"require_lab_opt_in"), \
             patch.object(manager,"reconcile_address_routes") as kernel:
            self.action("create",config=self.cfg)
            self.action("create",name="rmesh-wg-route-select",config=selector)
            for verdict,error in ((False,"Restore the active Mesh"),
                                  (ValueError("Mesh address is absent"),"Mesh address is absent")):
                self.live.side_effect=verdict if isinstance(verdict,Exception) else None
                self.live.return_value=verdict
                with self.assertRaisesRegex(ValueError,error):
                    self.action("mesh-route-reconcile",**args)
                self.assertFalse(recovery.exists())
                self.assertEqual(self.action("read")["config"],self.cfg)
                self.assertEqual(self.action("read",name="rmesh-wg-route-select")["config"],selector)
            kernel.assert_not_called()

    def test_existing_ip_is_borrowed_only_from_matching_legacy_records(self):
        manifest=self.cfg["manifest"]
        borrow={"device":"lo","ifindex":1,"source":manifest["source"]}
        cfg={**self.cfg,"borrowed":borrow}
        with patch.object(manager,"require_lab_opt_in"):
            with self.assertRaisesRegex(ValueError,"not attested"):
                self.action("create",config=cfg)
            self.assertFalse(any(self.profile_dir.iterdir()))
            for ident,kind in (("rmesh-routes","routes"),("rmesh-bgp","mesh-bgp")):
                body=dict(kind=kind,mesh_ip=manifest["source"],mesh_pool=manifest["pool"])
                (self.profile_dir/(ident+".json")).write_text(json.dumps(body))
            with self.assertRaisesRegex(ValueError,"address attestation"):
                self.action("create",config={**cfg,"borrowed":{**borrow,"device":"eth0"}})
            self.assertEqual(self.action("create",config=cfg),{"ok":True})
            self.assertEqual(self.action("read")["config"],cfg)


    def test_attestation_requires_active_matching_managed_profiles_and_returns_no_config(self):
        manifest=self.cfg["manifest"]
        binding={"device":"lo","ifindex":1,"source":manifest["source"]}
        for ident,kind in (("rmesh-routes","routes"),("rmesh-bgp","mesh-bgp")):
            body=dict(kind=kind,mesh_ip=manifest["source"],mesh_pool=manifest["pool"],fixture_secret="omit")
            (self.profile_dir/(ident+".json")).write_text(json.dumps(body))
        with patch.object(manager,"require_lab_opt_in"), \
             patch.object(manager,"_run",side_effect=["active","inactive","active","active"]) as run, \
             patch.object(manager,"read_legacy_address",return_value=binding) as live:
            verb="mesh-legacy-address-attest"
            with self.assertRaisesRegex(ValueError,"Only the managed Mesh"):
                self.action(verb,name="base-wireguard")
            with self.assertRaisesRegex(ValueError,"not confirmed"):
                self.action(verb,name="rmesh-routes")
            live.assert_not_called()
            self.assertEqual(self.action(verb,name="rmesh-routes"),
                             {"ok":True,"borrowed":binding,"pool":manifest["pool"]})
            live.assert_called_once_with(manifest)
            self.assertEqual({call.args[0] for call in run.call_args_list},{"show"})



if __name__=="__main__":
    unittest.main()
