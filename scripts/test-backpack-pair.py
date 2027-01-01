"""BackPack pilot coordinator + native CLI validation; never launches real services."""
import copy
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import threading
import tomllib
import unittest
from unittest.mock import patch

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"tunnelmgr"))
import backpack_manager as manager
import backpack_pair as pair
from backpack_catalog import MODES,unencrypted
from ssh_fallback import payload_is_read_only


class Fixture:
    ID=re.compile(r"[a-z0-9][a-z0-9_-]{0,47}")
    NATIVE_PAIR_LOCK=threading.Lock()
    def __init__(self):
        self.calls=[]
        self.entries={}
        self.failed=None
        self.fail_action="create"
        self.existing=False
    def server_rows(self):
        return [{"id":"edge","host":"198.51.100.41"}]
    def allocation_snapshot(self,sid,servers,**kw):
        assert kw=={"include_network_profiles":True}
        return {"network":{"interfaces":["lo"]},"network_profiles":[],
                "items":[{"id":"trial"}] if self.existing else []}
    def allocate_pair_resources(self,snapshots,prefix):
        assert prefix=="bpt"
        return "bpt0123456789ab","172.30.0.1/30","172.30.0.2/30"
    def _allocate_pair_listen_port(self,sid,snapshot,servers,*,udp,engine,requested=None,exclude=()):
        assert engine=="BackPack"
        return requested or next(p for p in range(29015+(sid=="edge"),29100) if p not in exclude)
    def privileged(self,payload):
        assert payload["action"]=="prepare-awg"
        return manager.generate_awg(payload["config"])
    def backpack_endpoint_dispatch(self,payload):
        return self.call("local",payload)
    def server_remote(self,server,payload):
        return self.call(server["id"],payload)
    def call(self,sid,payload):
        self.calls.append((sid,payload["action"]))
        assert payload["op"]=="backpack"
        action=payload["action"]
        if action in ("validate","create"):
            cfg=payload["config"]
            manager.validate("trial",cfg,availability=False)
            assert payload["owner"]==cfg["owner"]
            if action=="create":self.entries[sid]=copy.deepcopy(cfg)
        if action=="rollback":
            entry=self.entries.get(sid)
            if entry and entry["owner"]==payload["owner"]:self.entries.pop(sid)
        if sid==self.failed and action==self.fail_action:
            return {"ok":False,"error":"test second-node failure"}
        return {"ok":True}


REQUEST=dict(id="trial",server_a="local",server_b="edge",direction="reverse",
             host_a="198.51.100.40",host_b="198.51.100.41",backpack_carrier="tcpmux")


class TestBackPack(unittest.TestCase):
    def test_create_and_render_independent_roles(self):
        for direction,listen in (("reverse","local"),("direct","edge")):
            with self.subTest(direction=direction):
                fixture=Fixture()
                response=pair.create(fixture,REQUEST|{"direction":direction})
                other=next(s for s in ("local","edge") if s!=listen)
                self.assertEqual(fixture.calls,[(listen,"validate"),(other,"validate"),(listen,"create"),(other,"create")])
                srv,cli=(fixture.entries[s] for s in (listen,other))
                cfg1,args1=manager.render(srv,pathlib.Path("/tmp/fixture"))
                cfg2,args2=manager.render(cli,pathlib.Path("/tmp/fixture"))
                d1,d2=tomllib.loads(cfg1)["server"],tomllib.loads(cfg2)["client"]
                self.assertEqual(d1["token"],d2["token"])
                self.assertEqual(d1["peer_auth"],"required")
                self.assertTrue(d1["skip_optz"] and d2["skip_optz"])
                self.assertEqual(d2["peer_auth"],"required")
                self.assertEqual(d1["ports"],[f"127.0.0.1:{srv['loop_port']}=127.0.0.1:{cli['target_port']}"])
                self.assertIn("dial",args1)
                self.assertIn("listen",args2)
                self.assertNotEqual(cli["cert"],srv["cert"])
                self.assertNotEqual(cli["key"],srv["key"])
                self.assertEqual(cli["ca"],srv["ca"])
                self.assertEqual(response["health"],"unverified")
                for c in response["configs"].values():
                    self.assertFalse({"key","cert","ca","token","owner"} & c.keys())

    def test_rollback_on_ambiguous_second_side(self):
        fixture=Fixture()
        fixture.failed="edge"
        with self.assertRaisesRegex(RuntimeError,"second-node"):
            pair.create(fixture,REQUEST)
        self.assertEqual(fixture.entries,{})
        self.assertEqual(fixture.calls[-2:],[("edge","rollback"),("local","rollback")])

    def test_no_write_when_precheck_or_conflict_fails(self):
        fixture=Fixture()
        fixture.failed="edge"
        fixture.fail_action="validate"
        with self.assertRaisesRegex(RuntimeError,"second-node"):
            pair.create(fixture,REQUEST)
        self.assertTrue(all(action=="validate" for _,action in fixture.calls))
        fixture=Fixture()
        fixture.existing=True
        with self.assertRaisesRegex(ValueError,"already exists"):
            pair.create(fixture,REQUEST)
        self.assertEqual(fixture.calls,[])
        for bad in ({"backpack_carrier":"udp","mtu":1280},{"backpack_carrier":"vision"},{"backpack_carrier":"direct-spoof"},{"action":"update"},{"listen_port":True},{"server_b":"local"}):
            with self.assertRaises(ValueError):
                pair.create(Fixture(),REQUEST|bad)

    def test_manager_config_rejects_unmanaged_inputs(self):
        fixture=Fixture()
        pair.create(fixture,REQUEST)
        valid=fixture.entries["edge"]
        for bad in ({"exec":"anything"},{"tun_name":"eth0"},{"tun_remote":"192.168.4.4/30"},
                    {"loop_port":80},{"host":"localhost"},{"token":"token\nports = []"}):
            with self.assertRaises(ValueError):
                manager.validate("trial",valid|bad,availability=False)
        self.assertFalse(payload_is_read_only({"op":"backpack","action":"create"}))
        self.assertTrue(payload_is_read_only({"op":"backpack","action":"validate"}))

    def test_raw_source_is_rechecked_before_start(self):
        fixture=Fixture()
        pair.create(fixture, REQUEST | {"backpack_carrier":"direct-spoof",
                    "source_a":"198.51.100.146","source_b":"198.51.100.147"})
        cfg=fixture.entries["edge"]
        with (patch.object(manager,"read_state",return_value=cfg),
              patch.object(manager,"core_check"),
              patch.object(manager,"assigned_ips",return_value={cfg["local_host"]}),
              patch.object(manager.subprocess,"Popen") as process):
            self.assertEqual(manager.run("trial"),1)
            process.assert_not_called()
        self.assertNotIn("source_ip",pair.metadata(cfg))
        rendered,_=manager.render(cfg,pathlib.Path("/tmp/fixture"))
        parsed=tomllib.loads(rendered)["l3"]
        self.assertEqual(parsed["spoof_src_ip"],cfg["source_ip"])
        self.assertEqual(parsed["spoof_peer_src_ip"],cfg["peer_source_ip"])
        self.assertNotIn("spoof_src_pool",parsed)

    def test_form_catalog_matches_backend_capabilities(self):
        html=(pathlib.Path(__file__).resolve().parents[1]/"web/index.html").read_text()
        select=html.split('id="backpackMode">',1)[1].split("</select>",1)[0]
        options=dict(re.findall(r'<option value="([^"]+)"([^>]*)>',select))
        self.assertEqual(set(options),set(MODES))
        for mode,row in MODES.items():
            self.assertEqual("disabled" in options[mode],not row[2])
            self.assertEqual('data-plain="true"' in options[mode],unencrypted(row))

    @unittest.skipUnless(os.environ.get("AVAMESH_BACKPACK_TEST_CORE"),"optional native BackPack binary")
    def test_real_native_core_accepts_both_generated_configs(self):
        import json
        with tempfile.TemporaryDirectory() as root:
            with patch.object(manager,"CORE",pathlib.Path(os.environ["AVAMESH_BACKPACK_TEST_CORE"]).resolve()), patch.object(manager,"core_check"):
                for mode,row in MODES.items():
                    if not row[2]:continue
                    with self.subTest(mode=mode):
                        fixture=Fixture()
                        request=REQUEST|{"backpack_carrier":mode,"allow_unencrypted":unencrypted(row),"sni_domain":"pilot.example.test"}
                        if mode=="udp":request["mtu"]=1120
                        if mode=="direct-spoof":request.update(source_a="198.51.100.146",source_b="198.51.100.147")
                        if mode=="vision":request["cover_authorized"]=True
                        if row[0]=="helpers" and not os.environ.get("AVAMESH_BACKPACK_TEST_HELPERS"):
                            continue
                        if row[0]=="helpers":
                            prefix=pathlib.Path(os.environ["AVAMESH_BACKPACK_TEST_HELPERS"])
                            paths={"sing-box":next(prefix.glob("sing-box-*/sing-box")),
                                   "naive":next(prefix.glob("naiveproxy-*/naive")),"xray":prefix/"xray"}
                            original=manager.helper_binary
                            if not getattr(original,"_fixture",False):
                                with_patch=patch.object(manager,"helper_binary",lambda c,m:paths[(
                                    "sing-box" if m=="server" else "naive") if c=="native" else "xray"])
                                fn=with_patch.start()
                                fn._fixture=True
                                self.addCleanup(with_patch.stop)

                        if mode=="ip6gre":
                            request["host_a"]="2001:db8::40"
                            fixture.server_rows=lambda:[{"id":"edge","host":"2001:db8::41"}]
                        result=pair.create(fixture,request)
                        for sid,c in fixture.entries.items():
                            base=pathlib.Path(root)/f"{mode}-{sid}"
                            base.mkdir()
                            if mode in {"xdirvs","direct-xdi","direct-sni","direct-spoof","gre","ip6gre","pck","direct-pck"} and os.geteuid()!=0:
                                body,args=manager.render(c,base)
                                (base/"tunnel.toml").write_text(body)
                                tomllib.loads(body)
                                engine=subprocess.run([manager.CORE,"check","--json","-c",base/"tunnel.toml"],
                                                    text=True,capture_output=True,timeout=10)
                                if engine.returncode:
                                    problems=json.loads(engine.stdout)["problems"]
                                    self.assertTrue(problems and all("requires root" in p or "needs root" in p for p in problems),problems)
                            else:
                                manager.stage_files(c,base)
                        for cfg in result["configs"].values():
                            self.assertFalse({"key","cert","ca","token","owner","awg_config","outer_key","outer_cert","helper","source_ip"} & cfg.keys())


if __name__=="__main__":
    unittest.main()
