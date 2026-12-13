#!/usr/bin/env python3
"""Exercise the explicit Mesh plan compiler without any system or SSH actions."""
import base64
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
from mesh_wg_apply import MeshWireGuardApplyError
from mesh_wg_static_apply import apply_static_generation
from mesh_wg_plan import profiles_for_mesh
from mesh_wg_routes import compile_next_hops, route_manifest, transition_order
from mesh_wg_underlay import Underlay


def fixture():
    name="link-fixture"
    plan=dict(ready=True,nodes=[dict(id="a",mesh_ip="10.10.0.1"),dict(id="b",mesh_ip="10.10.0.2")],
              address_pools=dict(mesh_pool="10.10.0.0/16"),
              links=[dict(id=name,a="a",b="b",up=True,locals=dict(a="10.9.0.0",b="10.9.0.1"),
                          underlay=dict(a=dict(source="10.8.0.1",endpoint="10.8.0.2"),
                                        b=dict(source="10.8.0.2",endpoint="10.8.0.1")))])
    ev={(name,"a"):Underlay("ipip1","10.8.0.1","10.8.0.2",1380),
        (name,"b"):Underlay("ipip2","10.8.0.2","10.8.0.1",1380)}
    encode=lambda item:base64.b64encode(item*32).decode()
    keys={(name,"a"):dict(private_key=encode(b"a"),public_key=encode(b"b")),
          (name,"b"):dict(private_key=encode(b"c"),public_key=encode(b"d"))}
    resources={side:dict(ready=True,udp_ports=[52000],slots=[1],interfaces=[])
               for side in ("a","b")}
    return plan,dict(evidence=ev,keys=keys,reservations=resources,existing={"a":{},"b":{}})


class Plan(unittest.TestCase):
    def test_build_uses_private_paths_and_only_dynamic_routes(self):
        plan,opts=fixture()
        out=profiles_for_mesh(plan,**opts)
        for node in out.values():
            self.assertEqual(node["rmesh-routes"]["routes"],[])
            keys=node["rmesh-routes"]["requires"]
            self.assertEqual(len(keys),1)
            link=node[keys[0]]
            self.assertEqual(link["slot"],2)
            self.assertEqual(link["listen_port"],52001)
            self.assertEqual(link["kind"],"mesh-wireguard")
            self.assertEqual(node["rmesh-bgp"]["peers"][0]["interface"],link["interface"])
            self.assertNotIn(link["private_key"],node["rmesh-bgp"]["bird_conf"])

    def test_no_migration_or_unverified_base(self):
        plan,opts=fixture()
        opts["existing"]["b"]["rmesh-legacy"]={"kind":"ipsec-xfrm"}
        with self.assertRaisesRegex(ValueError,"separate migration"):
            profiles_for_mesh(plan,**opts)
        opts["existing"]["b"].clear()
        del opts["evidence"][("link-fixture","b")]
        with self.assertRaisesRegex(ValueError,"live base-route evidence"):
            profiles_for_mesh(plan,**opts)



class BgpFreeRoutes(unittest.TestCase):
    def test_distance_decreases_and_failover_uses_confirmed_edges(self):
        edges=[("ab","a","b",1),("bc","b","c",1),("ac","a","c",5)]
        normal=compile_next_hops(("c","b","a"),edges)
        self.assertEqual(normal["a"]["c"],{"next_node":"b","edge":"ab","rank":2})
        self.assertEqual(normal,compile_next_hops(("a","b","c"),reversed(edges)))
        for origin,by_dest in normal.items():
            for dest,route in by_dest.items():
                peer=route["next_node"]
                if peer!=dest:
                    self.assertLess(normal[peer][dest]["rank"],route["rank"])
        degraded=compile_next_hops(("a","b","c"),[edges[0],edges[2]])
        self.assertEqual(degraded["a"]["c"]["edge"],"ac")
        isolated=compile_next_hops(("a","b","c"),edges[:1])
        self.assertNotIn("c",isolated["a"])
        self.assertEqual(isolated["c"],{})

    def test_invalid_edges_and_duplicate_names_are_rejected(self):
        for edges in ([("ab","a","a",1)],[("ab","a","z",1)],[("ab","a","b",True)],
                      [("ab","a","b",0)],[("ab","a","b",1),("ab","b","a",2)]):
            with self.subTest(edges=edges),self.assertRaises(ValueError):
                compile_next_hops(("a","b"),edges)

    def test_manifest_binds_exact_host_routes_to_owned_links(self):
        plan=compile_next_hops(("a","b","c"),[("a-b","a","b",1)])
        addresses={"a":"10.10.0.1","b":"10.10.0.2","c":"10.10.0.3"}
        links={"a-b":{"node":"b","interface":"amw12345678","peer_ip":"10.9.0.1"}}
        result=route_manifest("a",addresses,"10.10.0.0/16",plan["a"],links)
        self.assertEqual(result["routes"],[{"prefix":"10.10.0.2/32","via":"10.9.0.1",
                                           "device":"amw12345678","edge":"a-b"}])
        self.assertEqual(result["terminal"],"unreachable")
        with self.assertRaises(ValueError):
            route_manifest("a",addresses,"10.10.0.0/16",plan["a"],{})
        links["a-b"]["interface"]="eth0"
        with self.assertRaises(ValueError):
            route_manifest("a",addresses,"10.10.0.0/16",plan["a"],links)

    def test_switch_avoids_transient_loop_and_can_withdraw(self):
        old={"a":"d","b":"a"}; new={"a":"b","b":"d"}
        self.assertEqual(transition_order("d",old,new),[("b","d"),("a","b")])
        self.assertEqual(transition_order("d",new,{}),[("a",None),("b",None)])
        with self.assertRaises(ValueError):
            transition_order("d",{"a":"b","b":"a"},{})


class StaticApply(unittest.TestCase):
    def run_generation(self, fail=None, lost_cleanup=False, inventory=None, *, boot=False):
        plan,opts=fixture()
        generation=profiles_for_mesh(plan,**opts,static_routes=True)
        for node,row in generation.items():
            remote="b" if node=="a" else "a"
            self.assertEqual(set(row),{"links","routes"})
            self.assertEqual(len(row["links"]),1)
            ident,cfg=next(iter(row["links"].items()))
            route=row["routes"]["routes"][0]
            self.assertEqual(route["device"],cfg["interface"])
            self.assertEqual(route["via"],cfg["inner_peer"].split("/")[0])
            self.assertEqual(route["prefix"],f'10.10.0.{2 if remote=="b" else 1}/32')
            self.assertNotIn(cfg["private_key"],str(row["routes"]))
        self.events=[]
        self.saved={}
        self.staged=set()
        self.selectors=set()
        def create(n,i,c):
            self.events.append(("create",n))
            self.saved[n,i]=c
        def delete(n,i,c):
            self.assertEqual(self.saved[n,i],c)
            self.events.append(("delete",n))
            del self.saved[n,i]
        def stage(n,m):
            self.assertFalse(self.selectors)
            self.events.append(("stage",n))
            self.staged.add(n)
        def activate(n,m):
            self.assertEqual(self.staged,{"a","b"})
            self.events.append(("activate",n))
            self.selectors.add(n)
            if fail=="activate" and n=="b":
                raise OSError("Uncertain activation reply")
        def deactivate(n,m):
            self.events.append(("deactivate",n))
            if n=="b" and lost_cleanup:
                raise OSError("Cannot prove selector withdrawal")
            self.selectors.discard(n)
        def unstage(n,m):
            self.assertNotIn(n,self.selectors)
            self.events.append(("unstage",n))
            self.staged.discard(n)
        def verify_forwarding(rows):
            self.assertEqual(self.selectors,{"a","b"})
            return fail!="forwarding"
        def confirm():
            if fail=="confirm":
                raise RuntimeError("Cancelled at last reversible checkpoint")
        def arm(n):
            self.assertEqual(self.selectors,{"a","b"})
            self.events.append(("arm",n))
            if n=="b" and fail=="boot":
                raise OSError("Uncertain boot enrollment reply")
            return True
        def disarm(n):
            self.assertEqual(self.selectors,{"a","b"})
            self.events.append(("disarm",n))
            return not (n=="b" and lost_cleanup)
        boot_callbacks={"enroll_boot":arm,"disarm_boot":disarm} if boot else {}
        return apply_static_generation(
            generation, inventory=inventory or (lambda n:[]), **boot_callbacks,
            validate=lambda *a:None, create=create,
            start=lambda n,i:self.events.append(("start",n)),
            read=lambda n,i:self.saved.get((n,i)), delete=delete,
            verify_links=lambda rows:fail!="links", stage=stage, activate=activate,
            verify_forwarding=verify_forwarding, deactivate=deactivate, unstage=unstage, confirm=confirm)

    def test_verified_fresh_plan_uses_no_legacy_resources(self):
        self.assertEqual(self.run_generation(),{"ok":True,"nodes":2,"link_endpoints":2})

    def test_existing_or_unknown_state_is_never_mutated(self):
        for state in (["rmesh-bgp"],None):
            with self.assertRaisesRegex(MeshWireGuardApplyError,"preflight"):
                self.run_generation(inventory=lambda n:state)
            self.assertEqual(self.events,[])

    def test_unverified_links_never_stage_policy(self):
        with self.assertRaisesRegex(MeshWireGuardApplyError,"verify_links"):
            self.run_generation(fail="links")
        self.assertFalse(self.saved)
        self.assertFalse(any(action=="stage" for action,_ in self.events))

    def test_lost_activation_and_bad_forwarding_roll_back_in_reverse(self):
        for failure,phase in (("activate","activate_static_routes"),("forwarding","verify_forwarding")):
            with self.subTest(failure=failure),self.assertRaisesRegex(MeshWireGuardApplyError,phase):
                self.run_generation(fail=failure)
            self.assertFalse(self.saved or self.staged or self.selectors)
            self.assertEqual(self.events[-6:],[
                ("deactivate","b"),("deactivate","a"),("unstage","b"),("unstage","a"),
                ("delete","b"),("delete","a")])

    def test_cancelled_commit_checkpoint_rolls_back_new_generation(self):
        with self.assertRaisesRegex(MeshWireGuardApplyError,"confirm_generation"):
            self.run_generation(fail="confirm")
        self.assertFalse(self.saved or self.staged or self.selectors)
        self.assertEqual(self.events[-6:],[
                ("deactivate","b"),("deactivate","a"),("unstage","b"),("unstage","a"),
                ("delete","b"),("delete","a")])

    def test_uncertain_boot_ack_requires_verified_disarm_before_network_rollback(self):
        for uncertain in (False,True):
            with self.subTest(uncertain=uncertain),self.assertRaises(MeshWireGuardApplyError) as error:
                self.run_generation(fail="boot",lost_cleanup=uncertain,boot=True)
            self.assertEqual(error.exception.phase,"enroll_boot")
            self.assertEqual(error.exception.incomplete,(("b","boot"),) if uncertain else ())
            sequence=[("arm","a"),("arm","b"),("disarm","b"),("disarm","a")]
            if uncertain:
                self.assertEqual(self.events[-4:],sequence)
                self.assertEqual((self.selectors,self.staged,len(self.saved)),({"a","b"},{"a","b"},2))
                self.assertFalse(any(action in ("delete","unstage","deactivate") for action,_ in self.events))
            else:
                self.assertEqual(self.events[-10:-6],sequence)
                self.assertFalse(self.saved or self.staged or self.selectors)

    def test_cancellation_after_enrollment_disarms_before_touching_routes(self):
        with self.assertRaisesRegex(MeshWireGuardApplyError,"confirm_generation"):
            self.run_generation(fail="confirm",boot=True)
        self.assertEqual(self.events[-10:-6],[("arm","a"),("arm","b"),("disarm","b"),("disarm","a")])
        self.assertFalse(self.saved or self.staged or self.selectors)

    def test_uncertain_selector_retains_table_and_links(self):
        with self.assertRaisesRegex(MeshWireGuardApplyError,"cleanup needs review") as error:
            self.run_generation(fail="activate",lost_cleanup=True)
        self.assertEqual(error.exception.incomplete,(("b","selector"),))
        self.assertEqual((self.selectors,self.staged,len(self.saved)),({"b"},{"b"},2))


if __name__=="__main__":
    unittest.main()
