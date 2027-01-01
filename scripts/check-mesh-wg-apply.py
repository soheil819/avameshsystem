#!/usr/bin/env python3
"""Exercise fresh Apply and its fail-closed rollback without host side effects."""
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
from mesh_wg_apply import MeshWireGuardApplyError, apply_fresh_generation


def fixture():
    name="rmesh-wg-1234abcd"
    profiles={node:{name:dict(kind="mesh-wireguard",private_key="fixture-not-a-secret"),
                    "rmesh-bgp":dict(kind="mesh-bgp"),
                    "rmesh-routes":dict(kind="routes",routes=[],requires=[name])}
              for node in ("a","b")}
    store={};log=[]
    def create(node,ident,cfg):
        store[node,ident]=cfg
        log.append(("create",node,ident))
    def delete(node,ident,cfg):
        assert store[node,ident]==cfg
        store.pop((node,ident))
        log.append(("delete",node,ident))
    handlers=dict(inventory=lambda node:[],validate=lambda *args:None,
                  create=create,start=lambda node,ident:log.append(("start",node,ident)),
                  read=lambda node,ident:store.get((node,ident)),delete=delete,
                  verify_links=lambda profiles:True,verify_forwarding=lambda profiles:True)
    return profiles,handlers,store,log


class Apply(unittest.TestCase):
    def test_order_and_verified_commit(self):
        plan,h,_,log=fixture()
        self.assertTrue(apply_fresh_generation(plan,**h)["ok"])
        self.assertEqual([e[2] for e in log if e[0]=="start"],
                         ["rmesh-wg-1234abcd"]*2+["rmesh-bgp"]*2+["rmesh-routes"]*2)

    def test_fails_before_any_write_if_a_node_has_legacy_profiles(self):
        plan,h,_,log=fixture()
        h["inventory"]=lambda node: ["rmesh-old"] if node=="b" else []
        with self.assertRaisesRegex(MeshWireGuardApplyError,"preflight"):
            apply_fresh_generation(plan,**h)
        self.assertEqual(log,[])

    def test_unacknowledged_stage_is_cleaned_if_owned(self):
        plan,h,store,log=fixture()
        original=h["create"]
        def uncertain(node,ident,cfg):
            original(node,ident,cfg)
            if node=="b":raise RuntimeError("lost reply")
        h["create"]=uncertain
        with self.assertRaisesRegex(MeshWireGuardApplyError,"stage_links"):
            apply_fresh_generation(plan,**h)
        self.assertEqual(store,{})
        self.assertEqual([e[1] for e in log if e[0]=="delete"],["b","a"])

    def test_does_not_remove_changed_profile_during_rollback(self):
        plan,h,store,log=fixture()
        def verify(_):
            store["a","rmesh-bgp"]={"kind":"unrelated"}
            return False
        h["verify_forwarding"]=verify
        with self.assertRaises(MeshWireGuardApplyError) as error:
            apply_fresh_generation(plan,**h)
        self.assertEqual(error.exception.incomplete,(("a","rmesh-bgp"),))
        self.assertEqual(list(store),[("a","rmesh-bgp")])


if __name__=="__main__":
    unittest.main()
