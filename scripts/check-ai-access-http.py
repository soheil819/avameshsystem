#!/usr/bin/env python3
"""Exercise scoped access through the actual API on an isolated local panel."""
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
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tunnelmgr"))
import ai_access
import tunnelctl as panel

running_panel = runpy.run_path(str(ROOT / "scripts/check-panel-auth-policy.py"))["running_panel"]
ORIGIN = "https://panel.test:8765"


class Access(unittest.TestCase):
    def test_scoped_tokens_and_proposals_on_tls(self):
        with tempfile.TemporaryDirectory() as d, contextlib.ExitStack() as stack:
            root = Path(d)
            for name, value in (("BASE", root), ("DB", root/"db"), ("PANEL_TLS_DIR", root), ("SESSIONS", {})):
                stack.enter_context(patch.object(panel, name, value))
            subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                            "-subj", "/CN=panel.test", "-keyout", str(root/"privkey.pem"),
                            "-out", str(root/"fullchain.pem")], check=True, capture_output=True)
            with panel.db() as c:
                for name, role in (("admin", "admin"), ("viewer", "viewer")):
                    c.execute("INSERT INTO accounts(name,role,digest) VALUES(?,?,?)",
                              (name, role, panel.password_digest("fixture-password")))
            admin = panel._new_session("admin", "admin")
            viewer = panel._new_session("viewer", "viewer")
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
                self.assertEqual(send("/ai-integrations", session=admin)[1]["Location"], "/#settings")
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
                mutate.return_value = {"ok": True, "secret": "fixture-must-not-leak"}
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
                self.assertEqual(send(prefix + "/" + execution["id"] + "/revoke",
                                      session=admin, body={})[0], 200)
                self.assertEqual(send(actions, token=writer, body=action)[0], 401)

                others.return_value[0]["host"] = "192.0.2.3"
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
                        page.goto(host + "/ai-integrations")
                        self.assertTrue(page.url.endswith("/#settings"))
                        card = page.locator("#app [data-page-view=settings] #aiTokensCard")
                        card.wait_for(state="visible")
                        self.assertTrue(page.locator("#nav").is_visible())
                        self.assertNotEqual(card.evaluate("node => getComputedStyle(node).backgroundColor"), "rgba(0, 0, 0, 0)")
                        card.locator('[name=nodes][value="local"]').check()
                        card.locator('input[name="label"]').fill("browser-fixture")
                        card.locator('[data-ai="submit"]').click()
                        card.locator('[data-ai="reveal"]').wait_for(state="visible")
                        once = card.locator('[data-ai="token"]').input_value()
                        self.assertTrue(ai_access.TOKEN.fullmatch(once))
                        page.locator('#nav [data-page="overview"]').click()
                        self.assertEqual(card.locator('[data-ai="token"]').input_value(), "")
                        page.locator('#nav [data-page="settings"]').click()
                        card.locator('[data-ai="tokens"] li').filter(has_text="browser-fixture").wait_for()
                        self.assertEqual(card.locator('[data-ai="token"]').input_value(), "")
                        self.assertFalse(page.evaluate("(token) => JSON.stringify(localStorage).includes(token)", once))
                        page.once("dialog", lambda dialog: dialog.accept())
                        card.locator('[data-ai="tokens"] li').filter(has_text="browser-fixture").get_by_role("button").click()
                        card.locator('[data-ai="tokens"] li').filter(has_text="browser-fixture").wait_for(state="detached")
                        self.assertEqual(send(top, token=once)[0], 401)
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
