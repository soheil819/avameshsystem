#!/usr/bin/env python3
"""Fixture-only tests for exact metadata recovery."""
import json,sys,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import mesh_wg_route_guard as g

class Guard(unittest.TestCase):
 def setUp(self):
  self.a={"kind":"mesh-wg-route-address","token":"a"*24,"table":54000,"priority":3200,"manifest":{"source":"10.252.0.1","pool":"10.252.0.0/16","terminal":"unreachable","routes":[{"prefix":"10.252.0.2/32","via":"172.29.0.2","device":"amw12345678","edge":"fixture"}]}}
  self.term={"type":"unreachable","dst":"10.252.0.0/16","protocol":"185"}
  self.route={"dst":"10.252.0.2","gateway":"172.29.0.2","dev":"amw12345678","prefsrc":"10.252.0.1","protocol":"185","flags":["onlink"]}
  self.rule={"priority":3200,"src":"all","dst":"10.252.0.0/16","table":"54000","protocol":"185"}
  self.rows=[self.route];self.rules=[];self.ops=[]
  self.patch=patch.object(g,"require_host_address");self.patch.start();self.addCleanup(self.patch.stop)
  self.link=patch.object(g.boot,"_links",return_value=[{"ifname":"amw12345678","ifalias":"avamesh-wg:amw12345678","linkinfo":{"info_kind":"wireguard"},"flags":["UP"]}]);self.link.start();self.addCleanup(self.link.stop)
 def call(self,args):
  if args==("-4","-json","rule","show"):return json.dumps(self.rules)
  self.ops.append(args)
  if args[:4]==("-4","route","add","unreachable"):self.rows.append(self.term)
  elif args[:3]==("-4","rule","add"):self.rules.append(self.rule)
  else:raise AssertionError(args)
  return ""
 def read(self,t):return self.rows
 def test_both_missing_and_idempotent(self):
  self.assertEqual(g.repair(self.a,self.call,self.read)["repaired"],["terminal","selector"])
  self.assertEqual(len(self.ops),2)
  self.assertEqual(g.repair(self.a,self.call,self.read)["repaired"],[])
  self.assertEqual(len(self.ops),2)
 def test_only_terminal(self):
  self.rules=[self.rule]
  self.assertEqual(g.repair(self.a,self.call,self.read)["repaired"],["terminal"])
 def test_only_selector(self):
  self.rows.append(self.term)
  self.assertEqual(g.repair(self.a,self.call,self.read)["repaired"],["selector"])
 def test_missing_destination_refuses(self):
  self.rows=[]
  with self.assertRaises(ValueError):g.repair(self.a,self.call,self.read)
  self.assertFalse(self.ops)
 def test_foreign_rule_refuses(self):
  self.rules=[{"priority":3200,"table":"main"}]
  with self.assertRaises(ValueError):g.repair(self.a,self.call,self.read)
  self.assertFalse(self.ops)
 def test_foreign_route_refuses(self):
  self.rows.append({"dst":"10.252.0.3","protocol":"kernel"})
  with self.assertRaises(ValueError):g.repair(self.a,self.call,self.read)
  self.assertFalse(self.ops)
 def test_unowned_link_refuses(self):
  g.boot._links.return_value=[]
  with self.assertRaises(ValueError):g.repair(self.a,self.call,self.read)
  self.assertFalse(self.ops)

if __name__=="__main__":unittest.main(verbosity=2)
