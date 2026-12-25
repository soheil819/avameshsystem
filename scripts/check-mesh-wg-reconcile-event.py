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
            return {"ok":all(row["devices"]!=[failed] for row in checks)}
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
        def start(owner,automatic,background):
            self.assertTrue(automatic and background)
            return {"id":"fixture-reconcile"}
        def wait_result(job_id):
            self.assertEqual(job_id,"fixture-reconcile")
            value=panel.mesh_apply_process(([],{}),True,lambda phase:None)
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
            with patch.object(mesh_wg_profile,"_GATE",gate),                  patch.object(mesh_wg_profile,"require_lab_opt_in",return_value=None),                  patch.object(panel,"server_rows",return_value=servers),                  patch.object(panel,"ROUTED_MESH_APPLY_OPERATION",Mock(start=start,wait_result=wait_result)),                  patch.object(panel,"_routed_mesh_ipsec_apply_locked",Mock()) as legacy,                  patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=lambda n,*a,**k:{
                     ident:{"config":cfg} for ident,cfg in state[n].items()}),                  patch.object(panel,"mesh_wg_verify_host",side_effect=endpoints),                  patch.object(panel,"server_remote",side_effect=lambda server,payload:endpoints(payload["checks"])),                  patch.object(panel,"_routed_mesh_profile_call",side_effect=write):
                runner=panel.MeshEventCoordinator(on_event,debounce_seconds=1.0,max_batch_seconds=1.2)
                runner.start()
                try:
                    runner.notify("fixture-wireguard-link-down",urgent=True)
                    self.assertTrue(done.wait(0.9),"urgent event waited for debounce")
                finally:runner.stop()
                legacy.assert_not_called()
        self.assertEqual(len(results),1)
        self.assertEqual({k:results[0][k] for k in ("ok","nodes","routes_changed","healthy_links")},
                         dict(ok=True,nodes=3,routes_changed=2,healthy_links=2))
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


    def test_new_carrier_and_deleted_carrier_reconcile_without_rebuilding_mesh(self):
        import copy
        import zlib
        from mesh_wg_reconcile import profile_id
        state=fixture()
        old=copy.deepcopy(state)
        nodes=tuple(state)
        old_id=profile_id("fixture-3")
        old_dev=old["local"][old_id]["interface"]
        tunnel_id="replacement-ipip"
        edge_id="link-"+format(zlib.crc32(tunnel_id.encode()) & 0xffffff,"06x")
        ident=profile_id(edge_id)
        # Reuse a candidate /31 already leased to fixture-1. Incremental
        # reconcile must find a different address, not reallocate the old one.
        edge=dict(id=edge_id,a="local",b="c",up=True,locals={"local":"10.9.1.0","c":"10.9.1.1"},
                  underlay={
                      "local":dict(tunnel_id=tunnel_id,source="10.8.4.1",endpoint="10.8.4.2"),
                      "c":dict(tunnel_id=tunnel_id,source="10.8.4.2",endpoint="10.8.4.1")})
        plan=dict(links=[dict(id="fixture-1",up=False),dict(id="fixture-2",up=False),edge],
                  address_pools=dict(mesh_pool="10.10.0.0/16",link_pool="10.9.0.0/16"))
        events=[]
        registered={n:{"interfaces":["base4"],"base_tunnels":[dict(id=tunnel_id,device="base4")]}
                    for n in nodes}
        def verify(sid,checks):
            events.append(("verify",sid,checks[0]["routed"]))
            return {"ok":all(row["devices"]!=[old_dev] for row in checks)}
        def attest(sid,requests):
            row=requests[0]
            self.assertEqual((row["id"],row["tunnel"]),(edge_id,tunnel_id))
            cfg=Underlay("base4",row["source"],row["endpoint"],1380)
            return {"ok":True,"evidence":{edge_id:dict(vars(cfg))},
                    "reservations":dict(ready=True,udp_ports=[],interfaces=["base4"],slots=[])}
        def remote(server,req):
            sid=server["id"]
            self.assertIs(server["_wg_pinned"],True)
            if req["op"]=="mesh-wg-host-check":return attest(sid,req["links"])
            if req["op"]=="network-info":return registered[sid]
            return verify(sid,req["checks"])
        def action(sid,servers,idx,verb,config=None,previous=None):
            events.append((verb,sid,idx))
            if verb=="create":
                self.assertNotIn(idx,state[sid])
                state[sid][idx]=config
            elif verb=="delete":
                self.assertEqual(state[sid][idx],previous)
                self.assertFalse(any(route["device"]==previous["interface"]
                    for n in nodes for route in state[n]["rmesh-wg-route-address"]["manifest"]["routes"]))
                del state[sid][idx]
            return {"ok":True}
        def write(sid,servers,rpc):
            cfg=rpc["previous"]
            self.assertEqual(state[sid][rpc["id"]],cfg)
            updated={**cfg,"manifest":destination_route_manifest(
                cfg["manifest"],cfg["table"],rpc["prefix"],rpc["replacement"])}
            events.append(("route",sid,rpc["prefix"]))
            state[sid][rpc["id"]]=updated
            state[sid]["rmesh-wg-route-select"]={**updated,"kind":"mesh-wg-route-select"}
            return {"ok":True,"config":updated}
        def keys(sid,servers):
            n=80 if sid=="local" else 85
            key=lambda offset:base64.b64encode(bytes((n+offset,))*32).decode()
            return dict(private_key=key(0),public_key=key(1))
        with patch.object(mesh_wg_profile,"require_lab_opt_in"), \
             patch.object(panel,"server_rows",return_value=[{"id":"b"},{"id":"c"}]), \
             patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=lambda n,*a,**k:{
                 k:{"config":cfg} for k,cfg in state[n].items()}), \
             patch.object(panel,"routed_mesh_live_plan",return_value=plan), \
             patch.object(panel,"network_snapshot",return_value={"interfaces":["base4"]}), \
             patch.object(panel,"rows",return_value=[{"id":tunnel_id,"metadata":{"interface":"base4"}}]), \
             patch.object(panel,"tunnel_interface",return_value="base4"), \
             patch.object(panel,"mesh_wg_host_check",side_effect=lambda req,**kw:attest("local",req)), \
             patch.object(panel,"mesh_wg_verify_host",side_effect=lambda checks:verify("local",checks)), \
             patch.object(panel,"server_remote",side_effect=remote), \
             patch.object(panel,"_routed_mesh_keypair",side_effect=keys), \
             patch.object(panel,"_routed_mesh_profile_action",side_effect=action), \
             patch.object(panel,"_routed_mesh_profile_call",side_effect=write):
            first=panel.mesh_apply_process(([],{}),True,lambda phase:None)
            second=panel.mesh_apply_process(([],{}),True,lambda phase:None)
        self.assertEqual((first["links_added"],first["links_removed"],first["routes_changed"]),(1,1,2))
        self.assertEqual((second["links_added"],second["links_removed"],second["routes_changed"]),(0,0,0))
        self.assertEqual(first["status"]["verified_route_count"],6)
        self.assertEqual(first["status"]["link_count"],3)
        self.assertNotIn(old_id,{row["id"] for row in first["status"]["links"]})
        for sid in nodes:
            self.assertEqual(state[sid]["rmesh-wg-route-address"]["manifest"]["source"],
                             old[sid]["rmesh-wg-route-address"]["manifest"]["source"])
            for p in (profile_id("fixture-1"),profile_id("fixture-2")):
                if p in old[sid]:self.assertEqual(state[sid][p],old[sid][p])
        self.assertNotEqual(state["local"][ident]["inner_local"],"10.9.1.0/31")
        self.assertEqual(events.count(("create","local",ident)),1)
        self.assertLess(events.index(("route","local","10.10.0.3/32")),events.index(("delete","local",old_id)))


    def test_partial_or_registered_carrier_is_not_retired(self):
        from mesh_wg_reconcile import base_profile_id,proven_removed
        pair={n:{"base_local":{"device":"deleted"+n}} for n in ("a","b")}
        ident=base_profile_id("carrier")
        registry={n:{"interfaces":[],"base_tunnels":[]} for n in pair}
        self.assertTrue(proven_removed(ident,pair,registry))
        del registry["b"]
        self.assertFalse(proven_removed(ident,pair,registry))
        registry["b"]={"interfaces":[],"base_tunnels":[dict(id="carrier",device=None)]}
        self.assertFalse(proven_removed(ident,pair,registry))
        registry["b"]={"interfaces":["deletedb"],"base_tunnels":[]}
        self.assertFalse(proven_removed(ident,pair,registry))

    def test_failed_end_to_end_proof_restores_previous_routes(self):
        from mesh_wg_reconcile import apply_verified_updates,installed_generation,compute_updates,profile_id
        state=fixture()
        configs,edges=installed_generation(state)
        updates=compute_updates(configs,edges,set(edges)-{profile_id("fixture-3")})
        current=dict(configs)
        writes=[]
        def write(node,before,destination,replacement):
            self.assertEqual(before,current[node])
            current[node]={**before,"manifest":destination_route_manifest(
                before["manifest"],before["table"],destination,replacement)}
            writes.append((node,destination))
            return current[node]
        with self.assertRaisesRegex(RuntimeError,"previous routes were restored"):
            apply_verified_updates(configs,updates,write,lambda _:False)
        for sid in configs:
            self.assertCountEqual(current[sid]["manifest"]["routes"],configs[sid]["manifest"]["routes"])
        self.assertEqual(writes[:2],list(reversed(writes[2:])))

    def test_unacknowledged_new_endpoint_rolls_back_only_new_pair(self):
        from mesh_wg_reconcile import MeshLinkStageRejected,stage_pair
        pair={"a":{"private_key":"synthetic"},"b":{"private_key":"synthetic"}}
        live={("a","existing"):{"owned":True}}
        def action(sid,ident,verb,config=None,previous=None):
            if verb=="create":
                live[sid,ident]=config
                if sid=="b":raise RuntimeError("synthetic transport lost acknowledgment")
            elif verb=="delete":
                self.assertEqual(live[sid,ident],previous)
                del live[sid,ident]
        with self.assertRaises(MeshLinkStageRejected):
            stage_pair("candidate",pair,action=action,read=lambda sid,p:live.get((sid,p)),
                       verify=lambda _:self.fail("The tentative link cannot carry traffic"),progress=lambda _:None)
        self.assertEqual(live,{("a","existing"):{"owned":True}})


class PanelStatus(unittest.TestCase):
    def read(self,state,reply,*,detailed_supported=True):
        probes=[];batches=[]
        def snapshot(node,servers,*,include_status,phase):
            self.assertFalse(include_status)
            self.assertEqual(phase,'status.read_profiles')
            return {key:{"config":cfg} for key,cfg in state[node].items()}
        def verify(node,checks):
            probes.append((node,checks))
            return reply(node,checks)
        def remote(server,request):
            self.assertEqual(request["op"],"mesh-wg-verify")
            if request.get("detailed") is True:
                self.assertEqual(set(request),{"op","checks","detailed"})
                batches.append(server["id"])
                if not detailed_supported:
                    return {"ok":True}  # Older peers do not return per-check evidence.
                results=[]
                for check in request["checks"]:
                    result=verify(server["id"],[check])
                    value=result.get("ok")
                    results.append(value if type(value) is bool else None)
                return {"ok":True,"results":results}
            self.assertEqual(set(request),{"op","checks"})
            return verify(server["id"],request["checks"])
        with patch.object(panel,"server_rows",return_value=[{"id":node} for node in state if node!="local"]), \
             patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=snapshot), \
             patch.object(panel,"mesh_wg_verify_host",side_effect=lambda checks:verify("local",checks)), \
             patch.object(panel,"server_remote",side_effect=remote), \
             patch.object(panel,"_routed_mesh_ipsec_status",side_effect=AssertionError("legacy read")), \
             patch.object(panel,"_routed_mesh_profile_action",side_effect=AssertionError("profile action")), \
             patch.object(panel,"_routed_mesh_profile_call",side_effect=AssertionError("profile mutation")), \
             patch.object(panel,"cache_shared_mesh_status",side_effect=lambda status:status) as cache:
            status=panel.routed_mesh_status()
            cache.assert_called_once_with(status)
        self.assertEqual(len(batches),len(set(batches)), 'one detailed status batch per remote node')
        return status,probes

    def test_exact_verified_geometry_without_secrets_or_legacy_reads(self):
        state=fixture()
        status,probes=self.read(state,lambda *_:{"ok":True})
        self.assertEqual((status["state"],status["applied"],status["active_link_count"],
                          status["verified_route_count"]),("verified",True,3,6))
        self.assertEqual(len([checks for _,checks in probes if checks[0]["routed"]=="static"]),6)
        self.assertEqual({row["mesh_ip"] for row in status["nodes"]},{"10.10.0.1","10.10.0.2","10.10.0.3"})
        self.assertNotIn("private_key",repr(status))
        state["b"]["rmesh-ipsec-old"]={"kind":"ipsec-xfrm","private_key":"never publish"}
        status,_=self.read(state,lambda *_:{"ok":True})
        self.assertEqual((status["state"],status["applied"],status["forwarding_verified"]),("mixed",False,True))
        self.assertNotIn("never publish",repr(status))

    def test_old_peer_aggregate_reply_does_not_hide_failed_route(self):
        def verdict(node,checks):
            return {"ok":False} if node=="b" and checks[0]["routed"]=="static" else {"ok":True}
        status,_=self.read(fixture(),verdict,detailed_supported=False)
        self.assertEqual((status["state"],status["active_link_count"],status["verified_route_count"]),
                         ("degraded",3,4))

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
