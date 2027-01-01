#!/usr/bin/env python3
"""Exercise restoration of one private WireGuard peer route, with no live changes."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
from mesh_wg_link import restore_peer_route
from mesh_wg_underlay import Underlay, compile_policy


class CarrierRecovery(unittest.TestCase):
    def setUp(self):
        self.base=Underlay("ipip1","10.8.0.1","10.8.0.2",1380)
        self.overlay="amw0123abcd"
        self.key="fixture-peer"
        self.policy=compile_policy(self.base,1)
        self.table=str(self.policy.table)
        self.mark=hex(self.policy.fwmark)
        self.deny=dict(table=self.table,dst="default",type="prohibit")
        self.peer=dict(table=self.table,dst="10.8.0.2",dev="ipip1",prefsrc="10.8.0.1",scope="link")
        self.rows=[self.deny]
        self.writes=[]
        self.marked_ok=True
        self.base_ok=True
        self.rule_ok=True
        self.endpoint_ok=True
        self.owned=True

    def call(self,program,args):
        if program=="wg":
            assert args[0]=="show" and args[1]==self.overlay, args
            return {"fwmark":self.mark,"peers":self.key,"listen-port":"52000",
                    "endpoints":self.key+" 10.8.0.2:"+("52005" if self.endpoint_ok else "52007")}[args[2]]
        assert program=="ip", program
        if args==("-json","-details","link","show"):
            alias="avamesh-wg:"+self.overlay if self.owned else "other-owner"
            return json.dumps([dict(ifname=self.overlay,ifalias=alias,linkinfo={"info_kind":"wireguard"})])
        if args==("-json","-details","link","show","dev","ipip1"):
            return json.dumps([dict(ifname="ipip1",mtu=1380,flags=["UP"] if self.base_ok else [],
                                    linkinfo={"info_kind":"ipip"})])
        if args==("-json","-4","addr","show","dev","ipip1"):
            return json.dumps([dict(ifname="ipip1",addr_info=[dict(family="inet",local="10.8.0.1")])])
        if args in [("-json",family,"rule","show") for family in ("-4","-6")]:
            return json.dumps([dict(priority=self.policy.priority,table=self.table,
                                    fwmark=self.mark if self.rule_ok else "0x1")])
        if args[:5]==("-json","-4","route","show","table"):
            return json.dumps(self.rows)
        if args==("-json","-6","route","show","table","all"):
            return json.dumps([self.deny])
        if args==("-json","-4","route","get",self.base.peer,"from",self.base.local):
            return json.dumps([self.peer])
        if args==("-json","-4","route","get",self.base.peer,"mark",self.mark):
            return json.dumps([self.peer] if self.marked_ok else [dict(self.peer,dev="eth0")])
        if args==("-4",*self.policy.install[1]):
            self.writes.append(args)
            self.rows.append(self.peer)
            return ""
        if args==("-4",*self.policy.remove[1]):
            self.writes.append(args)
            self.rows.remove(self.peer)
            return ""
        self.fail(f"unexpected command: {args}")

    def recover(self):
        return restore_peer_route(call=self.call,overlay_id=self.overlay,left=self.base,slot=1,
                                  peer_key=self.key,listen_port=52000,peer_port=52005)

    def test_only_missing_route_is_restored_and_running_it_twice_does_not_replace(self):
        self.assertTrue(self.recover())
        self.assertFalse(self.recover())
        self.assertEqual(self.rows,[self.deny,self.peer])
        self.assertEqual(self.writes,[("-4",*self.policy.install[1])])

    def test_wrong_owner_rule_endpoint_or_base_never_writes(self):
        for case in ("owned","rule_ok","endpoint_ok","base_ok"):
            with self.subTest(case=case):
                setattr(self,case,False)
                with self.assertRaises(ValueError):
                    self.recover()
                setattr(self,case,True)
        self.rows.append(dict(table=self.table,dst="10.8.0.99",dev="eth0"))
        with self.assertRaises(ValueError):
            self.recover()
        self.assertEqual(self.writes,[])

    def test_marked_lookup_failure_rolls_back_only_the_added_route(self):
        self.marked_ok=False
        with self.assertRaisesRegex(ValueError,"Restored mark"):
            self.recover()
        self.assertEqual(self.rows,[self.deny])
        self.assertEqual(self.writes,[("-4",*self.policy.install[1]),("-4",*self.policy.remove[1])])


if __name__=="__main__":
    unittest.main(verbosity=2)
