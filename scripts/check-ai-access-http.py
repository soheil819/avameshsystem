#!/usr/bin/env python3
"""Exercise scoped access through the actual API on an isolated local panel."""
import base64
import contextlib
import http.client
import json
import os
from pathlib import Path
import runpy
import ssl
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tunnelmgr"))
import ai_access
import tunnelctl as panel

running_panel = runpy.run_path(str(ROOT / "scripts/check-panel-auth-policy.py"))["running_panel"]
ORIGIN = "https://panel.test:8765"


class Access(unittest.TestCase):
    def test_outbound_actions_use_approved_refs_and_preserve_private_config(self):
        with tempfile.TemporaryDirectory() as d, contextlib.ExitStack() as stack:
            root = Path(d)
            for name, value in (("BASE", root), ("DB", root/"db"), ("PANEL_TLS_DIR", root), ("SESSIONS", {})):
                stack.enter_context(patch.object(panel, name, value))
            servers = [{"id":"test-a","host":"192.0.2.1"}]
            stack.enter_context(patch.object(panel, "server_rows", return_value=servers))
            stack.enter_context(patch.object(ai_access, "_ADMIN_LIMITS", ai_access.rate_limits()))
            stack.enter_context(patch.object(ai_access, "_PUBLIC_LIMITS", ai_access.rate_limits()))
            runtime = stack.enter_context(patch.object(panel, "privileged", return_value={"ok":True}))
            subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1",
                            "-subj","/CN=panel.test","-keyout",str(root/"privkey.pem"),
                            "-out",str(root/"fullchain.pem")], check=True, capture_output=True)
            with panel.db() as c:
                for name, role in (("admin","admin"),("admin-other","admin"),("viewer","viewer")):
                    c.execute("INSERT INTO accounts(name,role,digest) VALUES(?,?,?)",(name,role,"fixture-"+name))
            admin = panel._new_session("admin","admin")
            other = panel._new_session("admin-other","admin")
            viewer = panel._new_session("viewer","viewer")
            private_password = "synthetic-outbound-password"
            private_host = "synthetic-upstream.example"
            link = f"trojan://{private_password}@{private_host}:443?security=tls#fixture"
            panel.create_proxy_line("approved",link)
            panel.create_proxy_line("not-approved",link)
            runtime.reset_mock()
            tls = ssl.create_default_context(cafile=str(root/"fullchain.pem"))
            tls.check_hostname = False
            tls.verify_flags &= ~getattr(ssl,"VERIFY_X509_STRICT",0)
            prefix = "/api/v1/admin/ai/tokens"
            actions = "/api/v1/ai/actions"

            def send(route, *, session=None, token=None, body=None, origin=ORIGIN):
                headers = {"Host":"panel.test:8765","Origin":origin,"Content-Type":"application/json"}
                if session: headers["Cookie"] = "tunnelmgr_session=" + session
                if token: headers["Authorization"] = "Bearer " + token
                client = http.client.HTTPSConnection("127.0.0.1",port,context=tls,timeout=5)
                try:
                    client.request("POST" if body is not None else "GET",route,
                                   json.dumps(body) if body is not None else None,headers)
                    reply = client.getresponse()
                    raw = reply.read()
                    self.assertNotIn(private_password.encode(),raw)
                    self.assertNotIn(private_host.encode(),raw)
                    return reply.status,json.loads(raw)
                finally: client.close()

            def do(op, n, token, **params):
                return send(actions,token=token,body={"operation":"xray.outbound."+op,
                            "request_id":f"{n:024x}","parameters":params})

            def mint(session, *, execute, refs=(), scope=("local",)):
                return send(prefix,session=session,body={"label":"outbound fixture","nodes":scope,
                            "can_plan":True,"hours":1,"execute":execute,"outbound_refs":refs})

            with running_panel(https="0",force_totp="0",remote=False) as port:
                status, catalog = send(prefix,session=admin)
                self.assertEqual(status,200)
                self.assertEqual(catalog["outbound_refs"],["approved","not-approved"])
                self.assertEqual(mint(viewer,execute=["xray.outbound.set"],refs=["approved"])[0],403)
                self.assertEqual(mint(admin,execute=["xray.outbound.set"])[0],400)
                self.assertEqual(mint(admin,execute=["xray.outbound.set"],refs=["approved"],scope=["test-a"])[0],400)
                self.assertEqual(mint(admin,execute=["xray.outbound.set"],refs=["missing"])[0],409)
                status, issued = mint(admin,execute=["xray.outbound.set"],refs=["approved"])
                self.assertEqual(status,201)
                writer = issued["token"]
                _, issued_delete = mint(admin,execute=["xray.outbound.delete"])
                _, outsider = mint(other,execute=["xray.outbound.delete"])
                delete = issued_delete["token"]
                self.assertEqual(do("set",1,None,id="made",outbound_ref="approved")[0],401)
                self.assertEqual(do("set",2,delete,id="made",outbound_ref="approved")[0],403)
                self.assertEqual(do("set",3,writer,id="made",outbound_ref="not-approved")[0],403)
                self.assertEqual(do("set",4,writer,id="made",outbound_ref="approved",link=link)[0],400)
                self.assertEqual(do("set",5,writer,id="approved",outbound_ref="approved")[0],409)
                runtime.assert_not_called()
                status, created = do("set",6,writer,id="made",outbound_ref="approved")
                self.assertEqual((status,created["state"]),(200,"applied"))
                self.assertEqual(do("set",6,writer,id="made",outbound_ref="approved"),(status,created))
                self.assertEqual(runtime.call_count,1)
                config = runtime.call_args.args[0]["config"]
                self.assertTrue(all(i["listen"]=="127.0.0.1" for i in config["inbounds"]))
                original = panel.proxy_line("approved")
                made = panel.proxy_line("made")
                self.assertEqual(made["outbound"],{**original["outbound"],"tag":"line_made"})
                self.assertNotEqual(made["socks_port"],original["socks_port"])
                self.assertEqual(panel.proxy_line_path("made").stat().st_mode & 0o777,0o600)
                self.assertEqual(do("delete",7,writer,id="made")[0],403)
                self.assertEqual(do("delete",8,outsider["token"],id="made")[0],404)
                self.assertEqual(do("delete",9,delete,id="approved")[0],404)
                self.assertEqual(send("/api/v1/ai/topology",token=delete)[1]["outbound_permissions"],
                                 {"source_refs":[],"managed_ids":["made"]})
                self.assertNotIn("made",send(prefix,session=admin)[1]["outbound_refs"])
                with self.assertRaises(ValueError):
                    panel.delete_proxy_line("approved")
                with panel.db() as c:
                    c.execute("INSERT INTO proxy_forwards(id,config) VALUES(?,?)",
                              ("dependency",json.dumps({"id":"dependency","line_id":"made"})))
                self.assertEqual(do("delete",10,delete,id="made")[0],409)
                with panel.db() as c:
                    c.execute("DELETE FROM proxy_forwards WHERE id='dependency'")
                servers[0]["proxy_line_id"] = "made"
                self.assertEqual(do("delete",11,delete,id="made")[0],409)
                del servers[0]["proxy_line_id"]
                runtime.return_value = {"ok":False,"error":private_password}
                self.assertEqual(do("delete",12,delete,id="made")[1]["state"],"needs_verification")
                self.assertEqual(panel.proxy_line("made"),made)
                self.assertEqual(do("set",13,writer,id="failed",outbound_ref="approved")[1]["state"],"needs_verification")
                self.assertFalse(panel.proxy_line_path("failed").exists())
                with panel.db() as c:
                    self.assertIsNone(c.execute("SELECT id FROM proxy_lines WHERE id='failed'").fetchone())
                runtime.return_value = {"ok":True}
                self.assertEqual(do("delete",14,delete,id="made")[1]["state"],"applied")
                self.assertFalse(panel.proxy_line_path("made").exists())
                panel.delete_proxy_line("approved")
                panel.create_proxy_line("approved",link.replace(private_password,"new-synthetic-secret"))
                runtime.reset_mock()
                self.assertEqual(do("set",15,writer,id="other",outbound_ref="approved")[0],409)
                self.assertEqual(send(prefix+"/"+issued["id"]+"/revoke",session=admin,body={})[0],200)
                self.assertEqual(do("set",16,writer,id="other",outbound_ref="approved")[0],401)
                runtime.assert_not_called()

    def test_import_parses_three_supported_link_formats(self):
        vmess = base64.b64encode(json.dumps({"add":"8.8.4.4","port":"443",
            "id":"01234567-89ab-4cde-8123-456789abcdef","tls":"tls"}).encode()).decode()
        profiles = (
            ("vmess", "vmess://"+vmess),
            ("vless", "vless://01234567-89ab-4cde-8123-456789abcdef@8.8.4.4:443?security=tls"),
            ("trojan", "trojan://test-credential@8.8.4.4:443?security=tls"),
        )
        for protocol, link in profiles:
            with self.subTest(protocol=protocol):
                profile = ai_access.prepare_import("fixture",link,["8.8.4.4:443"])
                self.assertEqual(profile["outbound"]["protocol"],protocol)
                self.assertEqual(profile["outbound"]["settings"]["address"],"8.8.4.4")
                self.assertEqual(profile["label"],"fixture")

    def test_bearer_imports_new_link_only_to_admin_approved_public_destination(self):
        with tempfile.TemporaryDirectory() as d, contextlib.ExitStack() as stack:
            root = Path(d)
            for name, value in (("BASE", root), ("DB", root/"db"), ("PANEL_TLS_DIR", root), ("SESSIONS", {})):
                stack.enter_context(patch.object(panel, name, value))
            stack.enter_context(patch.object(panel, "server_rows", return_value=[{"id":"test-a","host":"192.0.2.1"}]))
            stack.enter_context(patch.object(ai_access, "_ADMIN_LIMITS", ai_access.rate_limits()))
            stack.enter_context(patch.object(ai_access, "_PUBLIC_LIMITS", ai_access.rate_limits()))
            runtime = stack.enter_context(patch.object(panel, "privileged", return_value={"ok":True}))
            dns = {"fresh-provider.example.":["8.8.4.4"],"mixed-provider.example.":["8.8.4.4","192.168.0.2"]}
            lookups = []

            def resolve(host, port, *, type):
                lookups.append((host,port))
                return [(0,type,0,"",(address,port)) for address in dns[host]]

            stack.enter_context(patch.object(ai_access, "socket", SimpleNamespace(getaddrinfo=resolve,SOCK_STREAM=1)))
            subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1",
                            "-subj","/CN=panel.test","-keyout",str(root/"privkey.pem"),
                            "-out",str(root/"fullchain.pem")], check=True, capture_output=True)
            with panel.db() as c:
                c.execute("INSERT INTO accounts(name,role,digest) VALUES('admin','admin','fixture')")
            admin = panel._new_session("admin","admin")
            tls = ssl.create_default_context(cafile=str(root/"fullchain.pem"))
            tls.check_hostname = False
            tls.verify_flags &= ~getattr(ssl,"VERIFY_X509_STRICT",0)
            prefix = "/api/v1/admin/ai/tokens"
            actions = "/api/v1/ai/actions"
            scheme_link = "trojan://fresh-synthetic-credential@fresh-provider.example:443?security=tls&type=ws#fresh-synthetic-credential"
            raw_secret = "fresh-synthetic-credential"

            def send(route, *, session=None, token=None, body=None):
                headers = {"Host":"panel.test:8765","Origin":ORIGIN,"Content-Type":"application/json"}
                if session: headers["Cookie"] = "tunnelmgr_session=" + session
                if token: headers["Authorization"] = "Bearer " + token
                client = http.client.HTTPSConnection("127.0.0.1",port,context=tls,timeout=5)
                try:
                    client.request("POST" if body is not None else "GET",route,
                                   json.dumps(body) if body is not None else None,headers)
                    reply = client.getresponse()
                    raw = reply.read()
                    self.assertNotIn(raw_secret.encode(),raw)
                    return reply.status,json.loads(raw)
                finally: client.close()

            def action(n, link=scheme_link, ident="imported"):
                return {"operation":"xray.outbound.import","request_id":f"{n:024x}",
                        "parameters":{"id":ident,"link":link}}

            with running_panel(https="0",force_totp="0",remote=False) as port:
                issue = {"label":"import fixture","nodes":["local"],"can_plan":True,"hours":1,
                         "execute":["xray.outbound.import","xray.outbound.delete"]}
                for target in ("192.168.0.3:443","127.0.0.1:443","[::1]:443","[64:ff9b::a00:1]:443",
                               "https://fresh-provider.example:443","user@fresh-provider.example:443",
                               "fresh-provider.example","fresh-provider.example:0"):
                    self.assertEqual(send(prefix,session=admin,body={**issue,"outbound_targets":[target]})[0],400)
                self.assertEqual(send(prefix,session=admin,body=issue)[0],400)
                targets = ["FRESH-provider.example:443","mixed-provider.example:443"]
                status, issued = send(prefix,session=admin,body={**issue,"outbound_targets":targets})
                self.assertEqual(status,201)
                writer = issued["token"]
                other = send(prefix,session=admin,body={**issue,"execute":[]})[1]["token"]
                self.assertEqual(send(actions,body=action(1))[0],401)
                self.assertEqual(send(actions,token=other,body=action(1))[0],403)
                self.assertEqual(send(actions,token=writer,session=admin,body=action(1))[0],401)
                proposal = {k: action(1)[k] for k in ("operation","parameters")}
                self.assertEqual(send("/api/v1/ai/plans",token=writer,body=proposal)[0],400)
                for n, link in enumerate((scheme_link.replace("fresh-provider","other-provider"),
                                          scheme_link.replace(":443",":444")),2):
                    self.assertEqual(send(actions,token=writer,body=action(n,link))[0],403)
                self.assertFalse(lookups)
                self.assertEqual(send(actions,token=writer,body=action(4,scheme_link.replace("fresh-provider","mixed-provider")))[0],409)
                insecure = scheme_link.replace("security=tls","security=tls&allowInsecure=1")
                self.assertEqual(send(actions,token=writer,body=action(5,insecure))[0],400)
                runtime.assert_not_called()
                self.assertEqual(send(actions,token=writer,body=action(6))[1]["state"],"applied")
                self.assertEqual(send(actions,token=writer,body=action(6))[1]["state"],"applied")
                runtime.assert_called_once()
                self.assertEqual(send(actions,token=writer,body=action(6,scheme_link.replace("trojan:","vless:")))[0],409)
                config = runtime.call_args.args[0]["config"]
                self.assertEqual(config["inbounds"][0]["listen"],"127.0.0.1")
                line = panel.proxy_line("imported")
                self.assertEqual(line["address"],"fresh-provider.example")
                self.assertEqual(line["outbound"]["settings"]["address"],"8.8.4.4")
                stream = line["outbound"]["streamSettings"]
                self.assertEqual(stream["tlsSettings"]["serverName"],"fresh-provider.example")
                self.assertEqual(stream["wsSettings"]["headers"]["Host"],"fresh-provider.example")
                self.assertNotIn(raw_secret,str(panel.proxy_line_summaries()))
                self.assertEqual(lookups,[("mixed-provider.example.",443),("fresh-provider.example.",443)])
                with panel.db() as c:
                    self.assertEqual(c.execute("SELECT COUNT(*) FROM ai_access_proposals").fetchone()[0],0)
                    for table in ("ai_access_actions","proxy_lines","ai_access_tokens"):
                        self.assertNotIn(raw_secret,json.dumps([dict(row) for row in c.execute("SELECT * FROM "+table)]))
                self.assertEqual(send("/api/v1/ai/topology",token=writer)[1]["outbound_permissions"]["can_import"],True)
                delete = {"operation":"xray.outbound.delete","request_id":"a"*24,"parameters":{"id":"imported"}}
                self.assertEqual(send(actions,token=writer,body=delete)[1]["state"],"applied")
                self.assertFalse(panel.proxy_line_path("imported").exists())

    def test_scoped_tokens_and_proposals_on_tls(self):
        with tempfile.TemporaryDirectory() as d, contextlib.ExitStack() as stack:
            root = Path(d)
            for name, value in (("BASE", root), ("DB", root/"db"), ("PANEL_TLS_DIR", root), ("SESSIONS", {})):
                stack.enter_context(patch.object(panel, name, value))
            subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                            "-subj", "/CN=panel.test", "-keyout", str(root/"privkey.pem"),
                            "-out", str(root/"fullchain.pem")], check=True, capture_output=True)
            with panel.db() as c:
                for name, role in (("admin", "admin"), ("other", "admin"), ("viewer", "viewer")):
                    c.execute("INSERT INTO accounts(name,role,digest) VALUES(?,?,?)",
                              (name, role, panel.password_digest("fixture-password")))
            admin = panel._new_session("admin", "admin")
            viewer = panel._new_session("viewer", "viewer")
            other = panel._new_session("other", "admin")
            others = stack.enter_context(patch.object(panel, "server_rows", return_value=[
                {"id": "test-a", "host": "192.0.2.1"}, {"id": "test-b", "host": "192.0.2.2"}]))
            stack.enter_context(patch.object(panel, "MONITOR_SERVERS", [
                {"id": "test-a", "reachable": True, "host": "sensitive-host"},
                {"id": "test-b", "reachable": True, "host": "sensitive-host-b"},
            ]))
            mutate = stack.enter_context(patch.object(panel, "create_native_pair"))
            tls = ssl.create_default_context(cafile=str(root/"fullchain.pem"))
            tls.check_hostname = False
            tls.verify_flags &= ~getattr(ssl, "VERIFY_X509_STRICT", 0)

            def send(route, *, origin=ORIGIN, session=None, token=None, body=None, raw=None):
                headers = {"Host": "panel.test:8765", "Origin": origin}
                if session: headers["Cookie"] = "tunnelmgr_session=" + session
                if token: headers["Authorization"] = "Bearer " + token
                request = raw if raw is not None else (json.dumps(body) if body is not None else None)
                if request is not None: headers["Content-Type"] = "application/json"
                client = http.client.HTTPSConnection("127.0.0.1", port, context=tls, timeout=5)
                try:
                    client.request("POST" if request is not None else "GET", route, request, headers)
                    response = client.getresponse()
                    result = response.read()
                    return response.status, response.headers, result
                finally: client.close()

            prefix = "/api/v1/admin/ai/tokens"
            top = "/api/v1/ai/topology"
            plans = "/api/v1/ai/plans"
            with running_panel(https="0", force_totp="0", remote=False) as port:
                self.assertEqual(send(top)[0], 401)
                self.assertEqual(send(prefix, session=viewer)[0], 403)
                self.assertEqual(send(prefix, session=admin, origin="https://other.invalid", body={})[0], 403)
                self.assertEqual(send("/ai-integrations", session=admin)[0], 302)
                self.assertEqual(send("/ai-integrations", session=admin)[1]["Location"], "/#mcp")
                self.assertEqual(send("/ai-integrations", session=admin)[1]["Cache-Control"], "no-store")
                body = {"label": "fixture", "nodes": ["local", "test-a"], "can_plan": True, "hours": 1}
                status, headers, raw = send(prefix, session=admin, body=body)
                self.assertEqual(status, 201)
                self.assertEqual(headers["Cache-Control"], "no-store")
                token, ident = (json.loads(raw)[k] for k in ("token", "id"))
                self.assertNotIn(token.encode(), send(prefix, session=admin)[2])
                with panel.db() as c:
                    digest = c.execute("SELECT digest FROM ai_access_tokens WHERE id=?", (ident,)).fetchone()[0]
                    self.assertNotEqual(digest, token)
                    self.assertEqual(len(digest), 64)
                self.assertEqual(send(prefix, token=token)[0], 403)
                self.assertEqual(send(top, token=token, session=admin)[0], 401)
                status, _, raw = send(top, token=token)
                self.assertEqual(status, 200)
                self.assertNotIn(b"sensitive-host", raw)
                self.assertNotIn(b"test-b", raw)
                body = {"operation": "tunnel.create", "parameters": {
                    "id": "candidate", "node_a": "local", "node_b": "test-b", "transport": "ipip"}}
                self.assertEqual(send(plans, token=token, body=body)[0], 403)
                body["parameters"]["node_b"] = "test-a"
                self.assertEqual(send(plans, token=token, raw='{"operation":"one","operation":"two"}')[0], 400)
                status, _, raw = send(plans, token=token, body=body)
                self.assertEqual(status, 202)
                proposal = json.loads(raw)
                self.assertEqual(proposal["state"], "proposal_only")
                self.assertEqual(json.loads(send(plans, token=token, body=body)[2])["id"], proposal["id"])
                self.assertEqual(send(plans + "/" + proposal["id"] + "/apply", token=token, body={})[0], 404)
                self.assertGreaterEqual(send("/api/v1/tunnels/native-pair", token=token, raw="")[0], 400)
                mutate.assert_not_called()
                actions = "/api/v1/ai/actions"
                action = {**body, "request_id": "a" * 24}
                self.assertEqual(send(actions, body=action)[0], 401)
                self.assertEqual(send(actions, token=token, body=action)[0], 403)
                status, _, raw = send(prefix, session=admin, body={
                    "label": "executor-fixture", "nodes": ["test-a", "test-b"],
                    "can_plan": False, "hours": 1, "execute": ["tunnel.create"]})
                self.assertEqual(status, 201)
                execution = json.loads(raw)
                writer = execution["token"]
                self.assertEqual(send(actions, token=writer, body=action)[0], 403)
                action["parameters"] = {"id": "candidate", "node_a": "test-a", "node_b": "test-b",
                                        "transport": "ipip"}
                self.assertEqual(send(actions, token=writer, body={**action, "parameters": {
                    **action["parameters"], "outer_peer": "0.0.0.0"}})[0], 400)
                mutate.assert_not_called()
                mutate.return_value = {"ok": True, "id": "candidate", "secret": "fixture-must-not-leak"}
                status, _, raw = send(actions, token=writer, body=action)
                self.assertEqual(status, 200)
                self.assertEqual(json.loads(raw)["state"], "applied")
                self.assertNotIn(b"fixture-must-not-leak", raw)
                self.assertEqual(send(actions, token=writer, body=action)[0], 200)
                mutate.assert_called_once()
                self.assertEqual(mutate.call_args.args[0]["config_a"]["outer_peer"], "192.0.2.2")
                self.assertEqual(send(actions, token=writer, body={**action, "parameters": {
                    **action["parameters"], "transport": "gre"}})[0], 409)
                self.assertEqual(send(actions, token=writer, body={
                    "request_id": "b" * 24, "operation": "mesh.setup",
                    "parameters": {"nodes": ["test-a", "test-b", "local"]}})[0], 403)
                status, _, raw = send(prefix, session=admin, body={
                    "label": "typed-fixture", "nodes": ["test-a", "test-b"],
                    "can_plan": False, "hours": 1, "execute": ["tunnel.create:vxlan"]})
                self.assertEqual(status, 201)
                typed = json.loads(raw)["token"]
                new_action = {**action, "request_id": "c" * 24, "parameters": {
                    **action["parameters"], "transport": "vxlan"}}
                self.assertEqual(send(actions, token=writer, body=new_action)[0], 403)
                self.assertEqual(send(actions, token=typed, body=action)[0], 403)
                self.assertEqual(send(actions, token=typed, body=new_action)[0], 200)
                self.assertEqual(mutate.call_args.args[0]["transport"], "vxlan")
                self.assertEqual(send(prefix + "/" + execution["id"] + "/revoke",
                                      session=admin, body={})[0], 200)
                self.assertEqual(send(actions, token=writer, body=action)[0], 401)

                # MCP can request creation, but only the issuer's HTTPS
                # browser session may run the exact saved action.
                status, _, raw = send(prefix, session=admin, body={
                    "label": "mcp-fixture", "nodes": ["test-a", "test-b"],
                    "can_plan": True, "hours": 1})
                self.assertEqual(status, 201)
                mcp_token = json.loads(raw)["token"]
                mcp_plan = {"operation": "tunnel.create", "parameters": {
                    "id": "mcp-new", "node_a": "test-a", "node_b": "test-b", "transport": "ipip"}}
                status, _, raw = send(plans, token=mcp_token, body=mcp_plan)
                self.assertEqual(status, 202)
                mcp_id = json.loads(raw)["id"]
                proposal_route = "/api/v1/admin/ai/proposals/" + mcp_id + "/approve"
                mutate.reset_mock()
                mutate.side_effect = lambda request, **_: {"ok": True, "id": request["id"]}
                self.assertEqual(send(proposal_route, token=mcp_token, body={})[0], 403)
                self.assertEqual(send(proposal_route, session=viewer, body={})[0], 403)
                self.assertEqual(send(proposal_route, session=other, body={})[0], 404)
                self.assertEqual(send(proposal_route, session=admin, origin="https://other.invalid", body={})[0], 403)
                self.assertEqual(send(proposal_route, session=admin, body={"transport": "gre"})[0], 400)
                mutate.assert_not_called()
                listing = json.loads(send("/api/v1/admin/ai/proposals", session=admin)[2])
                self.assertTrue(next(x for x in listing["items"] if x["id"] == mcp_id)["can_approve"])
                self.assertEqual(send("/assets/avamesh-mcp.py", session=viewer)[0], 403)
                asset = send("/assets/avamesh-mcp.py", session=admin)
                self.assertEqual(asset[0], 200)
                self.assertIn(b"avamesh_propose_tunnel", asset[2])
                self.assertEqual(send(proposal_route, session=admin, body={})[0], 200)
                self.assertEqual(send(proposal_route, session=admin, body={})[0], 200)
                mutate.assert_called_once()
                self.assertEqual(mutate.call_args.args[0]["id"], "mcp-new")
                status, _, raw = send(plans + "/" + mcp_id, token=mcp_token)
                self.assertEqual((status, json.loads(raw)["state"]), (200, "applied"))
                self.assertEqual(send(actions, token=mcp_token,
                                      body={**mcp_plan, "request_id": "d" * 24})[0], 403)
                status, _, raw = send(plans, token=mcp_token, body={
                    **mcp_plan, "parameters": {**mcp_plan["parameters"], "id": "mcp-rebind"}})
                self.assertEqual(status, 202)
                second_id = json.loads(raw)["id"]

                others.return_value[0]["host"] = "192.0.2.3"
                blocked = "/api/v1/admin/ai/proposals/" + second_id + "/approve"
                self.assertEqual(send(blocked, session=admin, body={})[0], 403)
                mutate.assert_called_once()
                self.assertNotIn(b"test-a", send(top, token=token)[2])
                self.assertEqual(send(plans + "/" + proposal["id"], token=token)[0], 404)
                self.assertEqual(send(prefix + "/" + ident + "/revoke", session=admin, body={})[0], 200)
                self.assertEqual(send(top, token=token)[0], 401)
                if os.environ.get("AVAMESH_AI_BROWSER") == "1":
                    from playwright.sync_api import sync_playwright
                    with sync_playwright() as pw:
                        browser = pw.chromium.launch(executable_path=os.environ.get("AVAMESH_CHROMIUM"),
                                                     args=["--no-sandbox"])
                        context = browser.new_context(ignore_https_errors=True)
                        host = f"https://127.0.0.1:{port}"
                        context.add_cookies([{"name":"tunnelmgr_session","value":admin,"url":host,"secure":True,
                                              "httpOnly":True,"sameSite":"Strict"}])
                        page = context.new_page()
                        page.set_default_timeout(7000)
                        page.goto(host + "/ai-integrations", wait_until="domcontentloaded")
                        page.wait_for_url("**/#mcp")
                        card = page.locator("#app [data-page-view=mcp] #aiTokensCard")
                        card.wait_for(state="visible")
                        self.assertTrue(page.locator("#nav").is_visible())
                        self.assertEqual(page.locator('[data-page=mcp]').get_attribute("aria-current"), "page")
                        self.assertTrue(page.locator('#mcpGuideTitle').is_visible())
                        self.assertEqual(page.locator('a[download="avamesh-mcp.py"]').count(), 1)
                        page.evaluate("window.avatunLanguage.set('en')")
                        self.assertIn("Connect Codex", page.locator("#mcpGuideTitle").inner_text())
                        page.set_viewport_size({"width": 390, "height": 844})
                        self.assertTrue(page.locator("#mcpGuideTitle").is_visible())
                        page.evaluate("window.avatunLanguage.set('fa')")
                        page.set_viewport_size({"width": 1280, "height": 800})
                        self.assertNotEqual(card.evaluate("node => getComputedStyle(node).backgroundColor"), "rgba(0, 0, 0, 0)")
                        card.locator('[name=nodes][value="local"]').check()
                        tunnel_opts = card.locator('[data-ai="tunnels"] input')
                        self.assertEqual(tunnel_opts.count(), 18)
                        self.assertEqual(card.locator('[data-ai="tunnels"] input:checked').count(), 0)
                        card.locator('[data-ai="tunnel-all"]').click()
                        self.assertEqual(card.locator('[data-ai="tunnels"] input:checked').count(), 18)
                        card.locator('[data-ai="tunnel-all"]').click()
                        tunnel_opts.first.check()
                        card.locator('input[name="label"]').fill("browser-fixture")
                        card.locator('[data-ai="submit"]').click()
                        card.locator('[data-ai="reveal"]').wait_for(state="visible")
                        once = card.locator('[data-ai="token"]').input_value()
                        self.assertTrue(ai_access.TOKEN.fullmatch(once))
                        page.locator('#nav [data-page="overview"]').click()
                        self.assertEqual(card.locator('[data-ai="token"]').input_value(), "")
                        page.locator('#nav [data-page="mcp"]').click()
                        card.locator('[data-ai="tokens"] li').filter(has_text="browser-fixture").wait_for()
                        self.assertEqual(card.locator('[data-ai="token"]').input_value(), "")
                        self.assertFalse(page.evaluate("(token) => JSON.stringify(localStorage).includes(token)", once))
                        page.once("dialog", lambda dialog: dialog.accept())
                        card.locator('[data-ai="tokens"] li').filter(has_text="browser-fixture").get_by_role("button").click()
                        card.locator('[data-ai="tokens"] li').filter(has_text="browser-fixture").wait_for(state="detached")
                        self.assertEqual(send(top, token=once)[0], 401)
                        # A real click in the browser must run only after the
                        # modal is accepted, with the original stored action.
                        status, _, raw = send(prefix, session=admin, body={
                            "label": "mcp-browser", "nodes": ["test-a", "test-b"],
                            "can_plan": True, "hours": 1})
                        self.assertEqual(status, 201)
                        browser_token = json.loads(raw)["token"]
                        status, _, raw = send(plans, token=browser_token, body={
                            **mcp_plan, "parameters": {**mcp_plan["parameters"], "id": "mcp-browser-pair"}})
                        self.assertEqual(status, 202)
                        browser_plan = json.loads(raw)["id"]
                        card.locator('[data-ai="reload"]').click()
                        entry = card.locator('[data-ai="proposals"] li').filter(has_text="mcp-browser-pair")
                        apply = entry.get_by_role("button")
                        mutate.reset_mock()
                        page.once("dialog", lambda dialog: dialog.dismiss())
                        apply.click()
                        mutate.assert_not_called()
                        page.once("dialog", lambda dialog: dialog.accept())
                        apply.click()
                        apply.wait_for(state="detached")
                        mutate.assert_called_once()
                        self.assertEqual(json.loads(send(plans + "/" + browser_plan, token=browser_token)[2])["state"], "applied")
                        browser.close()

    def test_forward_mutation_only_for_bound_mesh_nodes(self):
        from unittest.mock import Mock
        import sqlite3
        from threading import RLock
        p = Mock()
        p.FORWARD_LOCK = RLock()
        p.server_rows.return_value = [{"id": "test-a", "host": "192.0.2.1"}]
        p.mesh_address_nodes = panel.mesh_address_nodes
        p.routed_mesh_status_snapshot.return_value = {"stale": False, "status": {"nodes": [
            {"id": "local", "mesh_ip": "10.252.0.2"}, {"id": "test-a", "mesh_ip": "10.252.0.3"}]}}
        conn = sqlite3.connect(":memory:")
        self.addCleanup(conn.close)
        conn.execute("CREATE TABLE port_forwards(id TEXT PRIMARY KEY, config TEXT)")
        p.db.return_value = conn
        p.forward_rows.side_effect = lambda: [
            json.loads(row[0]) for row in conn.execute("SELECT config FROM port_forwards")]
        p.normalize_forward.side_effect = lambda data, server: {**data, "server_id": server,
            "backends": [{**data["backends"][0]}]}
        aliases, servers = ai_access.inventory(p)
        create = {"operation": "haproxy.forward.set", "parameters": {
            "id": "fixture", "node": "local", "target_node": "test-a", "listen_port": 8443, "target_port": 443}}
        delete = {"operation": "haproxy.forward.delete", "parameters": {"id": "fixture", "node": "local"}}
        ai_access.run_action(p, create, servers, aliases, aliases)
        self.assertEqual(p.forward_rows()[0]["listen_ip"], "10.252.0.2")
        with self.assertRaises(ai_access.Invalid):
            ai_access.run_action(p, create, servers, aliases, aliases)
        with self.assertRaises(ai_access.Invalid):
            ai_access.run_action(p, delete, servers, aliases, ["local"])
        self.assertEqual(p.apply_forward_set.call_count, 1)
        ai_access.run_action(p, delete, servers, aliases, aliases)
        self.assertEqual(p.forward_rows(), [])
        p.routed_mesh_status_snapshot.return_value["stale"] = True
        with self.assertRaises(ai_access.Invalid):
            ai_access.run_action(p, create, servers, aliases, aliases)
        self.assertEqual(p.apply_forward_set.call_count, 2)

    def test_tunnel_menu_has_only_one_ui_only_mode_and_selects_ai_builders(self):
        import re
        import threading
        from unittest.mock import Mock
        html = (ROOT / "web/index.html").read_text()
        menu = re.search(r'<select[^>]*name="transport"[^>]*>(.*?)</select>', html, re.S)[1]
        menu_types = set(re.findall(r'<option[^>]*value="([^"]+)', menu))
        # BackPack requires parameters and consent from the panel; publishing
        # its menu entry must not grant an AI token another tunnel operation.
        self.assertEqual(menu_types, ai_access.TRANSPORTS | {"backpack"})
        self.assertEqual(len(ai_access.TRANSPORTS), 18)
        self.assertNotIn("tunnel.create:backpack",ai_access.ISSUABLE)
        p = Mock()
        p.NATIVE_PAIR_LOCK = threading.RLock()
        p.server_rows.return_value = [{"id": "test-a", "host": "192.0.2.1"}, {"id": "test-b", "host": "192.0.2.2"}]
        p.allocate_pair_resources.return_value = ("vp-fixture", "192.168.241.1/30", "192.168.241.2/30")
        p.available_udp_ports.return_value = {22000}
        aliases, servers = ai_access.inventory(p)
        builders = {name: getattr(p, "create_" + name + "_pair") for name in
                    ("native", "backhaul", "pango", "wireguard", "openvpn")}
        for fn in builders.values():
            fn.return_value = {"id": "fixture-pair", "ok": True}
        with self.assertRaisesRegex(ai_access.Invalid,"unsupported_transport"):
            ai_access.create_tunnel(p, "fixture-pair", {
                "node_a":"test-a","node_b":"test-b","transport":"backpack"}, servers, aliases)
        self.assertEqual(sum(f.call_count for f in builders.values()),0)
        for kind in sorted(ai_access.TRANSPORTS):
            with self.subTest(kind=kind):
                params = {"id": "fixture-pair", "node_a": "test-a", "node_b": "test-b", "transport": kind}
                self.assertTrue(ai_access.action_allowed([f"tunnel.create:{kind}"], "tunnel.create", params))
                self.assertEqual(ai_access.action_allowed(["tunnel.create"], "tunnel.create", params),
                                 kind in ("gre","ipip"))
                fn = builders[kind] if kind in builders else builders["native"]
                p.reset_mock()
                ai_access.create_tunnel(p, "fixture-pair", params, servers, aliases)
                fn.assert_called_once()
                self.assertEqual(sum(f.call_count for f in builders.values()), 1)
                data = fn.call_args.args[0]
                self.assertEqual(fn.call_args.kwargs["expected_servers"], servers)
                if fn is builders["native"]:
                    a, b = data["config_a"], data["config_b"]
                    self.assertEqual((a["outer_local"], a["outer_peer"]), (b["outer_peer"], b["outer_local"]))
                    if kind.endswith("-fou"):
                        self.assertEqual(a["fou_port"], 5555)
                    if kind == "esp":
                        self.assertNotEqual(a["spi"], b["spi"])
                        self.assertEqual(a["enc_key"], b["peer_enc_key"])
                    if kind.startswith("ipsec-"):
                        self.assertEqual((a["role"], b["role"]), ("client","server"))
                if kind in ("wireguard", "openvpn"):
                    self.assertEqual(data["port"], 22000)
                    self.assertNotIn("private_key", data)
                if kind == "backhaul":
                    self.assertTrue(fn.call_args.kwargs["provision_token"])

    def test_native_variants_pass_installed_profile_validation(self):
        import profiles
        servers = [{"id": "test-a", "host": "192.0.2.1"}, {"id": "test-b", "host": "192.0.2.2"}]
        network = {"interfaces": [], "networks": [], "ipv6_networks": [],
                   "udp_inventory_ok": True, "fou_inventory_ok": True, "udp_ports": [], "fou_listeners": []}
        dataset = {"items": [], "network": network, "network_profiles": [], "l2tp_profiles": []}
        created = []
        def remote(server, data):
            if data["op"] == "ike-capability":
                return {"isolated_ike_version": 1}
            if data["op"] == "ike-verify":
                return {"ok": True}
            if data["op"] == "create":
                cfg = {key: value for key, value in data["data"].items()
                       if key not in ("id", "transport", "mode", "ike_creation_id")}
                cfg["kind"] = data["data"]["transport"]
                profiles.validate("network", cfg)
                created.append(server["id"])
                return {"ok": True}
            raise AssertionError("Unexpected remote operation: " + data["op"])
        with patch.object(panel, "server_rows", return_value=servers), \
                patch.object(panel, "allocation_snapshot", return_value=dataset), \
                patch.object(panel, "available_udp_ports", side_effect=lambda sid, ports, lookup: set(ports)), \
                patch.object(panel, "server_remote", side_effect=remote):
            aliases, lookup = ai_access.inventory(panel)
            for kind in sorted(ai_access.TRANSPORTS - {"backhaul", "pango", "wireguard", "openvpn"}):
                with self.subTest(kind=kind):
                    created.clear()
                    ai_access.create_tunnel(panel, "fixture", {
                        "node_a": "test-a", "node_b": "test-b", "transport": kind}, lookup, aliases)
                    self.assertCountEqual(created, ["test-a", "test-b"])

    def test_backhaul_managed_secret_rolls_back_without_overwrite(self):
        servers = [{"id": "test-a", "host": "192.0.2.1"}, {"id": "test-b", "host": "192.0.2.2"}]
        configs = {"test-a": {"mode": "client", "carrier": "tun"}, "test-b": {"mode": "server", "carrier": "tun"}}
        args = {"id": "fixture", "servers": ["test-a", "test-b"], "configs": configs}
        calls = []
        def remote(server, data):
            calls.append((server["id"], data))
            if server["id"] == "test-b" and data["op"] == "secret" and data["action"] == "create":
                return {"ok": False}
            return {"ok": True}
        with patch.object(panel, "server_rows", return_value=servers), \
                patch.object(panel, "allocation_snapshot", return_value={"items": []}), \
                patch.object(panel, "allocate_pair_resources", return_value=("bh-fixture","192.168.241.1/30","192.168.241.2/30")), \
                patch.object(panel, "allocate_backhaul_health_port", return_value=19080), \
                patch.object(panel, "_allocate_pango_listen_port", return_value=22000), \
                patch.object(panel, "server_remote", side_effect=remote):
            with self.assertRaises(RuntimeError):
                panel.create_backhaul_pair(args, expected_servers={s["id"]: s for s in servers},
                                           provision_token=True)
        self.assertEqual([(sid, data["op"], data["action"]) for sid, data in calls],
                         [("test-a","secret","create"), ("test-b","secret","create"), ("test-a","secret","delete")])
        self.assertTrue(calls[0][1]["value"] == calls[1][1]["value"])

    def test_operations_accept_only_scoped_intents(self):
        bases = ["local", "a"]
        cases = {
            "tunnel.delete":{"id":"t","node_a":"a","node_b":"local"},
            "haproxy.forward.set":{"id":"f","node":"local","target_node":"a","listen_port":1234,"target_port":443},
            "haproxy.forward.delete":{"id":"f","node":"a"},
            "mesh.setup":{"nodes":bases},
            "mesh.reconcile":{"nodes":bases},
            "xray.outbound.set":{"id":"x","outbound_ref":"saved"},
            "xray.outbound.delete":{"id":"x"},
        }
        for op, params in cases.items():
            body = {"operation": op, "parameters": params}
            self.assertEqual(ai_access.validate(body, bases, bases)["operation"], op)
            with self.assertRaises(ai_access.Invalid):
                ai_access.validate({**body,"parameters":{**params,"command":"not an allowed field"}}, bases, bases)


if __name__ == "__main__":
    unittest.main(verbosity=2)
