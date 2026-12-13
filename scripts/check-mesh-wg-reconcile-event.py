#!/usr/bin/env python3
"""Exercise urgent panel dispatch through the actual static Mesh coordinator."""
import base64
import hashlib
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
from mesh_wg_route_stage import destination_route_manifest
from mesh_wg_plan import profiles_for_mesh
from mesh_wg_underlay import Underlay
import mesh_wg_profile
import tunnelctl as panel


def fixture():
    nodes=("local","b","c")
    links=[]; evidence={}; keys={}
    for i,(a,b) in enumerate(((nodes[0],nodes[1]),(nodes[1],nodes[2]),(nodes[0],nodes[2])),1):
        edge=f"fixture-{i}"
        ips={a:f"10.8.{i}.1",b:f"10.8.{i}.2"}
        links.append(dict(id=edge,a=a,b=b,up=True,locals={a:f"10.9.{i}.0",b:f"10.9.{i}.1"},
                          underlay={x:{"source":ips[x],"endpoint":ips[y]} for x,y in ((a,b),(b,a))}))
        for j,(x,y) in enumerate(((a,b),(b,a))):
            evidence[edge,x]=Underlay("ipip"+str(i),ips[x],ips[y],1380)
            encode=lambda value:base64.b64encode(bytes((value,))*32).decode()
            keys[edge,x]=dict(private_key=encode(10*i+j),public_key=encode(20*i+j))
    graph=dict(ready=True,nodes=[dict(id=node,mesh_ip=f"10.10.0.{i}")
                                for i,node in enumerate(nodes,1)],
               links=links,address_pools=dict(mesh_pool="10.10.0.0/16"))
    out=profiles_for_mesh(graph,evidence=evidence,keys=keys,existing={n:{} for n in nodes},
        reservations={n:dict(ready=True,udp_ports=[],slots=[],interfaces=[]) for n in nodes},static_routes=True)
    state={}
    for n,row in out.items():
        lease=dict(kind="mesh-wg-route-address",token=hashlib.sha256(n.encode()).hexdigest()[:24],
                   manifest=row["routes"],table=54000,priority=3200)
        state[n]={**row["links"],"rmesh-wg-route-address":lease,
                  "rmesh-wg-route-select":{**lease,"kind":"mesh-wg-route-select"}}
    return state


class PanelReconcile(unittest.TestCase):
    def test_existing_link_down_triggers_in_place_route_changes_and_no_profile_mutations(self):
        state=fixture(); servers=[{"id":"b"},{"id":"c"}]
        writes=[]; results=[]; done=threading.Event()
        failed="amw"+hashlib.sha256(b"fixture-3").hexdigest()[:8]
        def endpoints(checks):
            self.assertEqual(len(checks),1)
            self.assertIs(checks[0]["routed"],False)
            return {"ok":checks[0]["devices"]!=[failed]}
        def write(node,_servers,request):
            self.assertEqual(request["id"],"rmesh-wg-route-address")
            self.assertEqual(request["action"],"mesh-route-reconcile")
            old=state[node][request["id"]]
            self.assertEqual(old,request["previous"])
            updated={**old,"manifest":destination_route_manifest(
                old["manifest"],old["table"],request["prefix"],request["replacement"])}
            writes.append((node,request["prefix"],request["replacement"]))
            state[node][request["id"]]=updated
            state[node]["rmesh-wg-route-select"]={**updated,"kind":"mesh-wg-route-select"}
            return {"ok":True,"config":updated}
        def start(owner,automatic):
            self.assertTrue(automatic)
            value=panel.mesh_apply_process(([],{}),automatic,lambda phase:None)
            results.append(value)
            return {"state":"completed","result":value}
        def on_event(reasons):
            try:panel.reconcile_mesh_after_topology_change(reasons)
            finally:done.set()
        def ips():
            return {n:rows["rmesh-wg-route-address"]["manifest"]["source"] for n,rows in state.items()}
        before=ips()
        with tempfile.TemporaryDirectory() as root:
            gate=Path(root)/"lab"
            gate.touch()
            with patch.object(mesh_wg_profile,"_GATE",gate),                  patch.object(mesh_wg_profile,"require_lab_opt_in",return_value=None),                  patch.object(panel,"server_rows",return_value=servers),                  patch.object(panel,"ROUTED_MESH_APPLY_OPERATION",Mock(start=start)),                  patch.object(panel,"_routed_mesh_ipsec_apply_locked",Mock()) as legacy,                  patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=lambda n,*a,**k:{
                     ident:{"config":cfg} for ident,cfg in state[n].items()}),                  patch.object(panel,"mesh_wg_verify_host",side_effect=endpoints),                  patch.object(panel,"server_remote",side_effect=lambda server,payload:endpoints(payload["checks"])),                  patch.object(panel,"_routed_mesh_profile_call",side_effect=write):
                runner=panel.MeshEventCoordinator(on_event,debounce_seconds=1.0,max_batch_seconds=1.2)
                runner.start()
                try:
                    runner.notify("fixture-wireguard-link-down",urgent=True)
                    self.assertTrue(done.wait(0.9),"urgent event waited for debounce")
                finally:runner.stop()
                legacy.assert_not_called()
        self.assertEqual(results,[dict(ok=True,nodes=3,routes_changed=2,healthy_links=2)])
        self.assertEqual([(n,prefix) for n,prefix,_ in writes],
                         [("local","10.10.0.3/32"),("c","10.10.0.1/32")])
        self.assertEqual(ips(),before)
        self.assertTrue(all(route["device"]!=failed for _,_,route in writes))


    def test_explicit_reapply_reuses_the_existing_generation(self):
        state=fixture(); servers=[{"id":"b"},{"id":"c"}]
        def snapshot(sid,_servers,**kwargs):
            return {ident:{"config":cfg} for ident,cfg in state[sid].items()}
        with patch.object(mesh_wg_profile,"require_lab_opt_in"), \
             patch.object(panel,"server_rows",return_value=servers), \
             patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=snapshot), \
             patch.object(panel,"mesh_wg_verify_host",return_value={"ok":True}), \
             patch.object(panel,"server_remote",return_value={"ok":True}), \
             patch.object(panel,"_routed_mesh_profile_call",side_effect=AssertionError("unexpected route rewrite")), \
             patch.object(panel,"_routed_mesh_keypair",side_effect=AssertionError("unexpected key rotation")), \
             patch.object(panel,"mesh_wireguard_apply_process",side_effect=AssertionError("unexpected new generation")):
            result=panel.mesh_apply_process(([],{}),False,lambda _:None)
            self.assertTrue(result["forwarding_verified"])
            self.assertEqual((result["nodes"],result["routes_changed"],result["links"]),(3,0,3))
            self.assertEqual(result["status"]["verified_route_count"],6)


class PanelStatus(unittest.TestCase):
    def read(self,state,reply):
        probes=[]
        def snapshot(node,servers,*,include_status,phase):
            self.assertFalse(include_status)
            self.assertEqual(phase,'status.read_profiles')
            return {key:{"config":cfg} for key,cfg in state[node].items()}
        def verify(node,checks):
            probes.append((node,checks))
            return reply(node,checks)
        def remote(server,request):
            self.assertEqual(set(request),{"op","checks"})
            self.assertEqual(request["op"],"mesh-wg-verify")
            return verify(server["id"],request["checks"])
        with patch.object(panel,"server_rows",return_value=[{"id":node} for node in state if node!="local"]), \
             patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=snapshot), \
             patch.object(panel,"mesh_wg_verify_host",side_effect=lambda checks:verify("local",checks)), \
             patch.object(panel,"server_remote",side_effect=remote), \
             patch.object(panel,"_routed_mesh_ipsec_status",side_effect=AssertionError("legacy read")), \
             patch.object(panel,"_routed_mesh_profile_action",side_effect=AssertionError("profile action")), \
             patch.object(panel,"_routed_mesh_profile_call",side_effect=AssertionError("profile mutation")), \
             patch.object(panel,"cache_shared_mesh_status") as cache:
            status=panel.routed_mesh_status()
            cache.assert_called_once_with(status)
        return status,probes

    def test_exact_verified_geometry_without_secrets_or_legacy_reads(self):
        state=fixture()
        status,probes=self.read(state,lambda *_:{"ok":True})
        self.assertEqual((status["state"],status["applied"],status["active_link_count"],
                          status["verified_route_count"]),("verified",True,3,6))
        self.assertEqual(len([checks for _,checks in probes if checks[0]["routed"]=="static"]),3)
        self.assertEqual({row["mesh_ip"] for row in status["nodes"]},{"10.10.0.1","10.10.0.2","10.10.0.3"})
        self.assertNotIn("private_key",repr(status))
        state["b"]["rmesh-ipsec-old"]={"kind":"ipsec-xfrm","private_key":"never publish"}
        status,_=self.read(state,lambda *_:{"ok":True})
        self.assertEqual((status["state"],status["applied"],status["forwarding_verified"]),("mixed",False,True))
        self.assertNotIn("never publish",repr(status))

    def test_legacy_or_incomplete_state_never_probes_or_looks_deleted(self):
        for state,want in (({"local":{},"b":{}},"absent"),
                           ({"local":{"rmesh-bgp":{"kind":"mesh-bgp"}},"b":{}},"legacy"),
                           ({"local":{"rmesh-wg-route-address":{"kind":"broken"}},"b":{}},"unknown")):
            with self.subTest(state=want):
                status,probes=self.read(state,lambda *_:self.fail("Unexpected probe"))
                self.assertEqual((status["state"],status["installed"],status["applied"]),
                                 (want,want!="absent",False))
                self.assertFalse(probes)

    def test_failed_or_unreachable_route_is_not_reported_healthy(self):
        for reply,want in (({"ok":False},"degraded"),({},"unknown")):
            with self.subTest(state=want):
                def verdict(node,checks):
                    return reply if node=="b" and checks[0]["routed"]=="static" else {"ok":True}
                status,_=self.read(fixture(),verdict)
                self.assertEqual((status["state"],status["active_link_count"],
                                  status["verified_route_count"]), (want,3,4))
                self.assertFalse(status["applied"])


if __name__=="__main__":
    unittest.main()
