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
            backup.mkdir()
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


if __name__=="__main__":
    unittest.main()
