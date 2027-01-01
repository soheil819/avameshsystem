#!/usr/bin/env python3
"""Check exact, non-destructive Mesh recovery on an empty kernel."""
import json
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import mesh_wg_cold_boot as boot


class Boot(unittest.TestCase):
    def setUp(self):
        self.ip="10.10.0.5"
        self.device="amw12345678"
        self.address=dict(kind="mesh-wg-route-address",token="a"*24,table=54000,priority=3200,
            borrowed=dict(ifindex=1,device="lo",source=self.ip),
            manifest=dict(source=self.ip,pool="10.10.0.0/16",terminal="unreachable",
                          routes=[dict(prefix="10.10.0.6/32",device=self.device,via="10.9.0.1",edge="fixture")]))
        self.links=[dict(ifname="lo",ifindex=1,link_type="loopback",flags=["UP"]),
                    dict(ifname=self.device,ifalias="avamesh-wg:"+self.device,flags=["UP"],
                         linkinfo=dict(info_kind="wireguard"))]
        self.addresses=[dict(ifname="lo",addr_info=[])]
        self.rules=[]
        self.changes=[]
        self.table=[]

    def call(self,args):
        if args==("-json","-details","link","show"):return json.dumps(self.links)
        if args==("-json","-4","addr","show"):return json.dumps(self.addresses)
        if args==("-4","-json","rule","show"):return json.dumps(self.rules)
        self.changes.append(args)
        if args==("-4","addr","add",self.ip+"/32","dev","lo"):
            self.addresses[0]["addr_info"].append(dict(local=self.ip,prefixlen=32))
            return ""
        raise AssertionError("Unexpected kernel mutation")

    def read_table(self,table):
        self.assertEqual(table,54000)
        return self.table

    def test_only_exact_original_ip_is_restored_and_no_existing_address_is_replaced(self):
        with patch.object(boot,"stage_host") as stage,patch.object(boot,"select_host") as choose:
            result=boot.reconstruct(self.address,self.call,self.read_table)
            self.assertEqual(result,{"ok":True,"recovered":True})
            self.assertEqual(self.changes,[("-4","addr","add",self.ip+"/32","dev","lo")])
            stage.assert_called_once()
            choose.assert_called_once()
            self.changes.clear()
            boot.reconstruct(self.address,self.call,self.read_table)
            self.assertFalse(self.changes)

    def test_refuses_foreign_binding_rule_or_unready_overlay_before_any_write(self):
        self.addresses.append(dict(ifname="other",addr_info=[dict(local=self.ip,prefixlen=32)]))
        with self.assertRaisesRegex(ValueError,"already owned"):
            boot.reconstruct(self.address,self.call,self.read_table)
        self.addresses.pop()
        self.rules.append(dict(priority=3195,table="54000"))
        with self.assertRaisesRegex(ValueError,"unrelated policy"):
            boot.reconstruct(self.address,self.call,self.read_table)
        self.rules.clear()
        self.links[1]["flags"]=[]
        with self.assertRaisesRegex(ValueError,"link is not ready"):
            boot.reconstruct(self.address,self.call,self.read_table)
        self.assertFalse(self.changes)

    def test_saved_pause_matches_exact_previous_source(self):
        with tempfile.TemporaryDirectory() as root:
            directory=Path(root)/"network"
            directory.mkdir()
            backup=directory.parent/"mesh-wireguard-retired"
            backup.mkdir(mode=0o700)
            paths={directory/"rmesh-wg-route-address.json":self.address,
                   directory/"rmesh-wg-route-select.json":{**self.address,"kind":"mesh-wg-route-select"}}
            master=dict(mesh_ip=self.ip,mesh_pool="10.10.0.0/16")
            old=dict(bgp=dict(kind="mesh-bgp",bird_conf="fixture",**master),
                     routes=dict(kind="routes",requires=["rmesh-ipsec-fixture"],routes=[],**master))
            paths[directory/"rmesh-bgp.json"]=old["bgp"]
            paths[directory/"rmesh-routes.json"]=old["routes"]
            receipt=backup/"routing-pause.json"
            paths[receipt]=dict(old=old,phase="paused",token=self.address["token"])
            for p,body in paths.items():
                p.write_text(json.dumps(body))
                p.chmod(0o600)
            self.assertEqual(boot._load_lease(directory),self.address)
            receipt.write_text(json.dumps({**paths[receipt],"phase":"restored"}))
            with self.assertRaisesRegex(ValueError,"exact paused"):
                boot._load_lease(directory)

    def test_routing_archive_survives_partial_removal_and_restores_exact_private_bytes(self):
        with tempfile.TemporaryDirectory() as root:
            directory=Path(root)/"network"
            directory.mkdir(mode=0o700)
            backup=directory.parent/"mesh-wireguard-retired"
            backup.mkdir(mode=0o700)
            old={"bgp":dict(kind="mesh-bgp",bird_conf="fixture"),
                 "routes":dict(kind="routes",requires=["rmesh-ipsec-fixture"],routes=[])}
            for row in old.values():
                row.update(mesh_ip=self.ip,mesh_pool="10.10.0.0/16")
            records={"rmesh-bgp.json":old["bgp"],"rmesh-routes.json":old["routes"]}
            for name,body in {**records,"rmesh-wg-route-address.json":self.address,
                              "rmesh-wg-route-select.json":{**self.address,"kind":"mesh-wg-route-select"}}.items():
                file=directory/name
                file.write_bytes((json.dumps(body,indent=2)+"\n").encode())
                file.chmod(0o600)
            receipt=backup/"routing-pause.json"
            receipt.write_text(json.dumps(dict(old=old,phase="paused",token=self.address["token"])))
            receipt.chmod(0o600)
            other=directory/"mmd-vpn-wireguard.json"
            other.write_bytes(b"untouched")
            other.chmod(0o600)
            blocked=directory/"rmesh-ipsec-fixture.json"
            blocked.touch()
            with self.assertRaisesRegex(ValueError,"verified cold"):
                boot._archive_routing(directory,self.address)
            self.assertFalse((backup/"routing-archive.json").exists())
            blocked.unlink()
            originals={directory/name:(directory/name).read_bytes() for name in records}
            with patch.object(boot,"_fsync_dir",side_effect=OSError("interrupted")):
                with self.assertRaises(OSError):
                    boot._archive_routing(directory,self.address)
            self.assertEqual(sum(f.exists() for f in originals),1)
            self.assertEqual(boot._load_lease(directory),self.address)
            self.assertEqual(boot._archive_routing(directory,self.address),
                             {"ok":True,"routing_retired":True,"rollback_saved":True})
            self.assertFalse(any(f.exists() for f in originals))
            self.assertEqual(boot._load_lease(directory),self.address)
            self.assertEqual(boot._restore_routing_files(directory,self.address),
                             {"ok":True,"routing_files_restored":True})
            self.assertEqual({f:f.read_bytes() for f in originals},originals)
            self.assertEqual(other.read_bytes(),b"untouched")
            bundle=next(backup.glob("rmesh-bgp.*.json"))
            bundle.write_bytes(bundle.read_bytes()+b" ")
            with self.assertRaisesRegex(ValueError,"failed verification"):
                boot._load_lease(directory)

    def test_boot_rpc_accepts_only_the_exact_typed_request(self):
        ident="rmesh-wg-route-address"
        request=dict(op="profile",group="network",id=ident,action="mesh-wg-boot-arm",token="a"*24)
        with patch.object(boot,"_boot_operation",return_value={"ok":True,"armed":True}) as operation:
            for extra in ({"token":"bogus"},{"id":"some-other-vpn"},{"unit":"bird.service"},{"group":"mesh"}):
                with self.assertRaisesRegex(ValueError,"exact Mesh"):
                    boot.rpc(Path("/unused"),{**request,**extra},ident)
            operation.assert_not_called()
            self.assertEqual(boot.rpc(Path("/unused"),request,ident),
                             {"ok":True,"armed":True,"token":"a"*24})
            operation.assert_called_once_with(Path("/unused"),"arm",expected_token="a"*24)

    def test_disarm_without_journal_requires_confirmed_disabled_recovery(self):
        with tempfile.TemporaryDirectory() as root:
            with patch.object(boot,"_unit_file_state",return_value="enabled"):
                with self.assertRaisesRegex(ValueError,"unexpected boot enablement"):
                    boot._disarm(self.address,Path(root)/"absent.json")

    def test_fresh_cold_start_uses_the_same_lease_and_refuses_a_foreign_source(self):
        address={k:v for k,v in self.address.items() if k!="borrowed"}
        with patch.object(boot,"stage_host") as stage, patch.object(boot,"select_host") as select:
            result=boot.reconstruct(address,self.call,self.read_table)
            self.assertEqual(result,{"ok":True,"recovered":True})
            self.assertEqual(stage.call_args.kwargs["token"],address["token"])
            self.assertEqual(stage.call_args.kwargs["manifest"]["source"],self.ip)
            self.assertIsNone(stage.call_args.kwargs["borrowed"])
            select.assert_called_once()
            stage.reset_mock()
            select.reset_mock()
            self.addresses[0]["addr_info"].append(dict(local=self.ip,prefixlen=32))
            with self.assertRaises(ValueError):
                boot.reconstruct(address,self.call,self.read_table)
            stage.assert_not_called()
            select.assert_not_called()
            self.assertFalse(self.changes)

    def test_fresh_lease_rejects_unretired_legacy_mesh_records(self):
        with tempfile.TemporaryDirectory() as root:
            directory=Path(root)/"network"
            directory.mkdir()
            addr={k:v for k,v in self.address.items() if k!="borrowed"}
            for file,body in (("rmesh-wg-route-address.json",addr),
                              ("rmesh-wg-route-select.json",{**addr,"kind":"mesh-wg-route-select"})):
                path=directory/file
                path.write_text(json.dumps(body))
                path.chmod(0o600)
            (directory/"independent-wireguard.json").touch()
            self.assertEqual(boot._load_lease(directory),addr)
            legacy=directory/"rmesh-ipsec-unknown.json"
            body=dict(kind="ipsec-xfrm",if_id=171,interface="ipsecab")
            legacy.write_text(json.dumps(body))
            legacy.chmod(0o600)
            with patch.object(boot,"is_cold",return_value=False) as proof:
                with self.assertRaisesRegex(ValueError,"unretired legacy"):
                    boot._load_lease(directory)
                proof.assert_called_once_with(legacy.stem,body)
            with patch.object(boot,"is_cold",return_value=True):
                self.assertEqual(boot._load_lease(directory),addr)
                (directory/"rmesh-routes.json").touch()
                with self.assertRaisesRegex(ValueError,"unretired legacy"):
                    boot._load_lease(directory)

    def test_enable_failure_restores_only_owned_boot_units(self):
        for interrupt in (False,True):
            with self.subTest(interrupt=interrupt), tempfile.TemporaryDirectory() as root:
                path=Path(root)/"boot.json"
                before={boot._ROUTES:"enabled",boot._BGP:"enabled",boot._RECOVERY:"disabled"}
                states=dict(before)
                operations=[]

                def systemd(action,unit):
                    self.assertIn(unit,boot._SWITCH)
                    self.assertIn(action,("enable","disable"))
                    operations.append((action,unit))
                    states[unit]=action+"d"
                    if (action,unit)==("disable",boot._BGP):
                        if interrupt:
                            raise KeyboardInterrupt
                        raise RuntimeError("lost reply after applying")

                with patch.object(boot,"_preflight"),patch.object(boot,"_check_forwarding"), \
                     patch.object(boot,"_check_boot_links"),patch.object(boot,"require_host_address"), \
                     patch.object(boot,"verify_selected_table",return_value=True), \
                     patch.object(boot,"_unit_file_state",side_effect=states.__getitem__), \
                     patch.object(boot,"_run",side_effect=systemd):
                    with self.assertRaises(KeyboardInterrupt if interrupt else RuntimeError):
                        boot._enroll(Path(root),self.address,path,self.call,self.read_table)
                    journal=json.loads(path.read_text())
                    self.assertEqual(journal["before"],before)
                    if interrupt:
                        self.assertEqual(journal["phase"],"pending")
                        with self.assertRaisesRegex(ValueError,"interrupted"):
                            boot._enroll(Path(root),self.address,path,self.call,self.read_table)
                        boot._disarm(self.address,path)
                    self.assertEqual(states,before)
                    self.assertEqual(json.loads(path.read_text())["phase"],"restored")
                    self.assertEqual(operations,[
                        ("enable",boot._RECOVERY),("disable",boot._ROUTES),("disable",boot._BGP),
                        ("enable",boot._ROUTES),("enable",boot._BGP),("disable",boot._RECOVERY)])


if __name__=="__main__":
    unittest.main()
