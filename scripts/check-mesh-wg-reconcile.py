#!/usr/bin/env python3
"""Exercise event dispatch and candidate planning without touching network state."""
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
from mesh_failover import MeshEventCoordinator
from mesh_routing import routed_mesh_inventory_plan
from mesh_wg_addresses import allocate_mesh_addresses
from mesh_wg_routes import compile_next_hops, transition_order


POOL = "10.11.0.0/24"


def plan(nodes, **options):
    return routed_mesh_inventory_plan([{"id":n,"tunnels":[]} for n in nodes],
        {n:{"networks":[],"interfaces":[]} for n in nodes},mesh_pool=POOL,**options)


def active(result):
    return {row["id"]:row["mesh_ip"] for row in result["nodes"]}


class ReconcilePlanning(unittest.TestCase):
    def test_existing_collision_would_renumber_when_inventory_order_changes(self):
        first=active(plan(["mesh-9","mesh-15"]))
        reverse=active(plan(["mesh-15","mesh-9"]))
        self.assertNotEqual(first["mesh-9"],reverse["mesh-9"])
        self.assertNotEqual(first["mesh-15"],reverse["mesh-15"])
        self.assertEqual(active(plan(["mesh-15","mesh-9"],mesh_address_book=first)),first)

    def test_added_removed_returning_node_never_steals_a_saved_ip(self):
        old=active(plan(["mesh-9","other"]))
        added=plan(["mesh-15","other","mesh-9"],mesh_address_book=old)["mesh_address_book"]
        self.assertEqual({n:added[n] for n in old},old)
        self.assertNotEqual(added["mesh-15"],old["mesh-9"])
        removed=plan(["mesh-15","other"],mesh_address_book=added)
        self.assertNotIn("mesh-9",active(removed))
        self.assertEqual(removed["mesh_address_book"]["mesh-9"],old["mesh-9"])
        returned=plan(["mesh-9","other","mesh-15"],mesh_address_book=removed["mesh_address_book"])
        self.assertEqual(active(returned),added)

    def test_bad_inventory_or_exhausted_pool_fails_without_renumbering(self):
        for book in (None,{"a":"10.12.0.1"},
                     {"a":"10.11.0.1","b":"10.11.0.1"},{"a":"10.11.0.0"}):
            with self.subTest(book=book), self.assertRaises(ValueError):
                allocate_mesh_addresses(("a","b"),POOL,book)
        book={"a":"10.11.0.1","retired":"10.11.0.2"}
        with self.assertRaisesRegex(ValueError,"without reusing"):
            allocate_mesh_addresses(("a","b"),"10.11.0.0/30",book)
        self.assertEqual(book,{"a":"10.11.0.1","retired":"10.11.0.2"})

    def test_urgent_event_changes_only_affected_path_and_preserves_service_ips(self):
        nodes=("a","b","c","d")
        before=[("ab","a","b",1),("bc","b","c",1),("ac","a","c",5),("bd","b","d",1)]
        after=[edge for edge in before if edge[0]!="bc"]
        old=compile_next_hops(nodes,before)
        addresses=allocate_mesh_addresses(nodes,POOL,{})
        captured=[]
        done=threading.Event()
        def reconcile(reasons):
            candidate=compile_next_hops(nodes,after)
            fresh=allocate_mesh_addresses(reversed(nodes),POOL,addresses)
            captured.append((reasons,candidate,fresh,time.monotonic()))
            done.set()
        worker=MeshEventCoordinator(reconcile,debounce_seconds=0.8,max_batch_seconds=1.0)
        worker.start()
        self.addCleanup(worker.stop)
        t0=time.monotonic()
        worker.notify("link-down",urgent=True)
        self.assertTrue(done.wait(0.65))
        reason,new,fresh,started=captured[0]
        self.assertEqual(reason,("link-down",))
        self.assertLess(started-t0,0.65)
        self.assertEqual(fresh,addresses)
        self.assertEqual(old["a"]["c"]["next_node"],"b")
        self.assertEqual(new["a"]["c"]["next_node"],"c")
        self.assertEqual(old["a"]["d"],new["a"]["d"])
        self.assertEqual(new["b"]["d"],old["b"]["d"])
        per_dest=lambda routes:{n:rows["c"]["next_node"] for n,rows in routes.items() if "c" in rows}
        writes=transition_order("c",per_dest(old),per_dest(new))
        self.assertLess(writes.index(("a","c")),writes.index(("b","a")))


if __name__=="__main__":
    unittest.main()
