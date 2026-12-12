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
            value=panel.mesh_wireguard_static_apply_process(([],{}),automatic,lambda phase:None)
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
            with patch.object(mesh_wg_profile,"_GATE",gate),                  patch.object(mesh_wg_profile,"require_lab_opt_in",return_value=None),                  patch.object(panel,"server_rows",return_value=servers),                  patch.object(panel,"ROUTED_MESH_APPLY_OPERATION",Mock()) as legacy,                  patch.object(panel,"ROUTED_MESH_WG_LAB_OPERATION",Mock(start=start)),                  patch.object(panel,"_routed_mesh_profile_snapshot",side_effect=lambda n,*a,**k:{
                     ident:{"config":cfg} for ident,cfg in state[n].items()}),                  patch.object(panel,"mesh_wg_verify_host",side_effect=endpoints),                  patch.object(panel,"server_remote",side_effect=lambda server,payload:endpoints(payload["checks"])),                  patch.object(panel,"_routed_mesh_profile_call",side_effect=write):
                runner=panel.MeshEventCoordinator(on_event,debounce_seconds=1.0,max_batch_seconds=1.2)
                runner.start()
                try:
                    runner.notify("fixture-wireguard-link-down",urgent=True)
                    self.assertTrue(done.wait(0.9),"urgent event waited for debounce")
                finally:runner.stop()
                legacy.start.assert_not_called()
        self.assertEqual(results,[dict(ok=True,nodes=3,routes_changed=2,healthy_links=2)])
        self.assertEqual([(n,prefix) for n,prefix,_ in writes],
                         [("local","10.10.0.3/32"),("c","10.10.0.1/32")])
        self.assertEqual(ips(),before)
        self.assertTrue(all(route["device"]!=failed for _,_,route in writes))


if __name__=="__main__":
    unittest.main()
