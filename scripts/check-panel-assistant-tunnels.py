#!/usr/bin/env python3
"""Exercise assistant pair confirmation guards with synthetic nodes, never SSH."""
from contextlib import contextmanager
import json
from pathlib import Path
import stat
import sys
import tempfile
import threading
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import ai_access as ai
import panel_assistant_tunnels as ops


class Panel:
    ID=ai.ID
    def __init__(self, base):
        self.BASE=Path(base)
        self.NATIVE_PAIR_LOCK=threading.RLock()
        self.ROUTED_MESH_APPLY_LOCK=threading.RLock()
        self.FORWARD_LOCK=threading.Lock()
        self.configs={}
        self.calls=[]
        self.forwards=[]
        self.mesh={}
        self.failed=None
        for n,i in (("test-a",1),("test-b",2)):
            peer=3-i
            self.configs[n]={"id":"demo","kind":"l2tpv3","transport":"l2tpv3",
                             "interface":"tun-demo","outer_local":f"192.0.2.{i}",
                             "outer_peer":f"192.0.2.{peer}","inner_local":f"10.100.0.{i}/30",
                             "inner_peer":f"10.100.0.{peer}/30",
                             "tunnel_id":100+i,"peer_tunnel_id":100+peer,
                             "session_id":200+i,"peer_session_id":200+peer,"mtu":1350}
    def server_rows(self):
        return [{"id":n,"host":f"192.0.2.{i}"} for n,i in (("test-a",1),("test-b",2))]
    def server_remote(self,server,payload):
        self.calls.append((server["id"],payload))
        if payload["op"]=="config":
            return dict(self.configs[server["id"]])
        if server["id"]==self.failed:
            return {"ok":False,"error":"synthetic remote teardown failure"}
        del self.configs[server["id"]]
        return {"ok":True,"id":payload["id"]}
    def forward_rows(self):
        return self.forwards
    def _routed_mesh_profile_snapshot(self, sid,*args,**kwargs):
        return self.mesh.get(sid,{})
    def queue_mesh_reconcile(self,reason):
        self.calls.append(("reconcile",reason))
    def rebuild_tunnel_pair(self,ident,nodes):
        self.calls.append(("rebuild",ident,list(nodes)))
        return {"ok":True}
    @contextmanager
    def db(self):
        raise AssertionError("This fixture must not change the local inventory")
        yield


class Pair(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.panel=Panel(t.name)
        self.aliases,self.servers=ai.inventory(self.panel)
        self.params={"id":"demo","node_a":"test-a","node_b":"test-b"}

    def proposal(self, operation="tunnel.delete"):
        p=self.panel
        action=ops.validate({"operation":operation,"parameters":self.params},self.aliases,self.aliases)
        preview,private=ops.prepare(p,action,self.servers)
        return {"operation":operation,"parameters":preview},private

    def mutations(self):
        return [r for r in self.panel.calls if r[0] in ("rebuild","reconcile") or
                isinstance(r[1],dict) and r[1]["op"]=="operate"]

    def test_exact_native_pair_only_and_no_external_execution_grant(self):
        self.assertNotIn("tunnel.delete",ai.ISSUABLE)
        self.assertNotIn("tunnel.rebuild",ai.ISSUABLE)
        preview,private=self.proposal()
        self.assertEqual(preview["parameters"],{**self.params,"transport":"l2tpv3"})
        self.assertNotIn("192.0.2.",json.dumps(preview))
        self.assertEqual(self.mutations(),[])
        ops.apply(self.panel,preview,private,self.aliases)
        self.assertEqual([x[0] for x in self.mutations()],["test-a","test-b","reconcile"])
        self.assertFalse(self.panel.configs)
        self.assertEqual(list((self.panel.BASE/"assistant-tunnel-removal").glob("*.json")),[])

    def test_refuses_unmatched_pair_or_changed_configuration(self):
        self.panel.configs["test-b"]["session_id"]=500
        with self.assertRaisesRegex(ai.Invalid,"tunnel_endpoints_do_not_match"):
            self.proposal()
        self.panel.configs["test-b"]["session_id"]=202
        preview,private=self.proposal()
        self.panel.configs["test-b"]["mtu"]=1270
        with self.assertRaisesRegex(ai.Invalid,"tunnel_changed_since_preview"):
            ops.apply(self.panel,preview,private,self.aliases)
        self.assertEqual(self.mutations(),[])

    def test_protects_forward_and_mesh_with_rebuild_as_separate_action(self):
        self.panel.forwards=[{"id":"keep","server_id":"test-a","backends":[{"tunnel_id":"demo"}]}]
        with self.assertRaisesRegex(ai.Invalid,"tunnel_used_by_forward"):
            self.proposal()
        self.panel.forwards.clear()
        self.panel.mesh["test-a"]={"overlay":{"config":{"base_local":{"device":"tun-demo"}}}}
        with self.assertRaisesRegex(ai.Invalid,"tunnel_used_by_mesh"):
            self.proposal()
        preview,private=self.proposal("tunnel.rebuild")
        ops.apply(self.panel,preview,private,self.aliases)
        self.assertEqual(self.mutations(),[("rebuild","demo",["test-a","test-b"]),("reconcile","assistant-tunnel-changed:demo")])
        self.assertEqual(len(self.panel.configs),2)

    def test_mesh_dependency_appearing_after_preview_blocks_before_removal(self):
        preview,private=self.proposal()
        self.panel.mesh["test-b"]={ops.base_profile_id("demo"):{"config":{}}}
        with self.assertRaisesRegex(ai.Invalid,"tunnel_used_by_mesh"):
            ops.apply(self.panel,preview,private,self.aliases)
        self.assertEqual(self.mutations(),[])

    def test_partial_apply_stops_and_keeps_private_recovery_note(self):
        preview,private=self.proposal()
        self.panel.failed="test-b"
        with self.assertRaises(RuntimeError):
            ops.apply(self.panel,preview,private,self.aliases)
        self.assertEqual([x[0] for x in self.mutations()],["test-a","test-b"])
        note,=list((self.panel.BASE/"assistant-tunnel-removal").glob("*.json"))
        self.assertEqual(stat.S_IMODE(note.stat().st_mode),0o600)
        self.assertEqual(set(json.loads(note.read_text())["saved_endpoints"]),{"test-a","test-b"})


if __name__=="__main__":
    unittest.main(verbosity=2)
