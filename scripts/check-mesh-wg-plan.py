#!/usr/bin/env python3
"""Exercise the explicit Mesh plan compiler without any system or SSH actions."""
import base64
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
from mesh_wg_plan import profiles_for_mesh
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


if __name__=="__main__":
    unittest.main()
