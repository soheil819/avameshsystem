#!/usr/bin/env python3
"""Exercise the actual panel HTTP boundary without managed hosts or network writes."""
import contextlib
import http.client
import json
from pathlib import Path
import runpy
import ssl
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tunnelmgr"))
import mesh_wg_profile
import tunnelctl as panel

running_panel=runpy.run_path(str(ROOT/"scripts/check-panel-auth-policy.py"))["running_panel"]
PATH="/api/v1/mesh/routed-wireguard-apply"
STANDARD="/api/v1/mesh/routed-apply"
DELETE="/api/v1/mesh/routed-delete"
MIGRATION="/api/v1/mesh/routed-wireguard-migration-stage"
PAUSE="/api/v1/mesh/routed-wireguard-migration-pause"


def send(port,root,path,token=None,origin="https://panel.test:8765",body=None):
    tls=ssl.create_default_context(cafile=str(root/"fullchain.pem"))
    tls.check_hostname=False
    tls.verify_flags&=~getattr(ssl,"VERIFY_X509_STRICT",0)
    headers={"Host":"panel.test:8765","Content-Type":"application/json","Origin":origin}
    if token:
        headers["Cookie"]="tunnelmgr_session="+token
    client=http.client.HTTPSConnection("127.0.0.1",port,context=tls,timeout=5)
    try:
        client.request("POST",path,json.dumps(body if body is not None else {}),headers)
        res=client.getresponse()
        return res.status,json.loads(res.read())
    finally:
        client.close()


class ApplyEndpoint(unittest.TestCase):
    def test_only_opted_in_same_origin_web_admin_can_start_lab_job(self):
        with tempfile.TemporaryDirectory() as d, contextlib.ExitStack() as stack:
            root=Path(d)
            for name,value in (("BASE",root),("DB",root/"test.sqlite"),("PANEL_TLS_DIR",root),("SESSIONS",{})):
                stack.enter_context(patch.object(panel,name,value))
            subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj",
                            "/CN=panel.test","-keyout",str(root/"privkey.pem"),"-out",str(root/"fullchain.pem")],
                           check=True,capture_output=True)
            with panel.db() as db:
                for user,role in (("admin","admin"),("reader","viewer")):
                    db.execute("INSERT INTO accounts(name,role,digest) VALUES(?,?,?)",
                               (user,role,panel.password_digest("fixture-password")))
            admin=panel._new_session("admin","admin")
            reader=panel._new_session("reader","viewer")
            mobile=panel._new_session("admin","admin")
            panel.SESSIONS[mobile]["device_hash"]="fixture"
            stack.enter_context(patch.object(panel,"_device_account",
                                 return_value={"role":"admin","totp_enabled":0}))
            job=Mock()
            job.start.return_value={"id":"fixture-job","state":"queued"}
            job.status.return_value={"id":"fixture-job","state":"completed"}
            stack.enter_context(patch.object(panel,"ROUTED_MESH_WG_LAB_OPERATION",job))
            standard=Mock()
            standard.start.return_value={"id":"standard-fixture","state":"queued"}
            standard.status.return_value={"id":"standard-fixture","state":"completed"}
            standard.cancel.return_value={"id":"standard-fixture","cancel_requested":True}
            stack.enter_context(patch.object(panel,"ROUTED_MESH_APPLY_OPERATION",standard))
            old_delete=stack.enter_context(patch.object(panel,"ROUTED_MESH_DELETE_OPERATION",Mock()))
            migration=Mock()
            migration.start.return_value={"id":"migration-fixture","state":"queued"}
            migration.status.return_value={"id":"migration-fixture","state":"completed"}
            stack.enter_context(patch.object(panel,"ROUTED_MESH_WG_MIGRATION_OPERATION",migration))
            stack.enter_context(patch.object(mesh_wg_profile,"_MIGRATION_GATE",root/"no-migration"))
            pause=Mock()
            pause.start.return_value={"id":"pause-fixture","state":"queued"}
            stack.enter_context(patch.object(panel,"ROUTED_MESH_WG_PAUSE_LEGACY_OPERATION",pause))
            stack.enter_context(patch.object(mesh_wg_profile,"_PAUSE_GATE",root/"no-legacy-pause"))
            stack.enter_context(patch.object(mesh_wg_profile,"_GATE",root/"not-enabled"))
            with running_panel(https="0",force_totp="0",remote=False) as port:
                self.assertEqual(send(port,root,PATH)[0],401)
                self.assertEqual(send(port,root,PATH,reader)[0],403)
                self.assertEqual(send(port,root,PATH,mobile)[0],403)
                self.assertEqual(send(port,root,PATH,admin,origin="https://other.invalid")[0],403)
                disabled=send(port,root,PATH,admin)
                self.assertGreaterEqual(disabled[0],400)
                self.assertIn("not enabled",disabled[1]["error"])
                job.start.assert_not_called()
                self.assertEqual(send(port,root,STANDARD)[0],401)
                self.assertEqual(send(port,root,STANDARD,reader)[0],403)
                self.assertEqual(send(port,root,STANDARD,mobile)[0],403)
                self.assertEqual(send(port,root,STANDARD,admin,origin="https://other.invalid")[0],403)
                for path in (STANDARD, "/api/v1/mesh/routed-wireguard-preflight"):
                    code, result = send(port,root,path,admin)
                    self.assertEqual(code,400)
                    self.assertIn("Core (local)",result["error"])
                    self.assertIn("ساخت/اعمال Mesh",result["error"])
                standard.start.assert_not_called()
                self.assertEqual(send(port,root,DELETE,admin)[0],409)
                old_delete.start.assert_not_called()
                with patch.object(mesh_wg_profile,"require_lab_opt_in"):
                    self.assertEqual(send(port,root,PATH,admin,body={"nodes":["anything"]})[0],400)
                    job.start.assert_not_called()
                    self.assertEqual(send(port,root,STANDARD,admin,body={"backend":"ipsec"})[0],400)
                    standard.start.assert_not_called()
                    self.assertEqual(send(port,root,STANDARD,admin)[0],400)
                    standard.start.assert_not_called()
                    self.assertEqual(send(port,root,STANDARD+"-status",admin,body={"id":"standard-fixture"}),
                                     (200,{"id":"standard-fixture","state":"completed"}))
                    self.assertEqual(send(port,root,STANDARD+"-cancel",admin,body={"id":"standard-fixture"}),
                                     (200,{"id":"standard-fixture","cancel_requested":True}))
                    self.assertEqual(send(port,root,PATH,admin)[0],409)
                    self.assertEqual(send(port,root,PATH+"-status",admin,body={"id":"fixture-job"}),
                                     (200,{"id":"fixture-job","state":"completed"}))
                    denied=send(port,root,MIGRATION,admin)
                    self.assertGreaterEqual(denied[0],400)
                    self.assertIn("migration staging is not enabled",denied[1]["error"])
                    migration.start.assert_not_called()
                    with patch.object(mesh_wg_profile,"require_migration_opt_in"):
                        blocked=send(port,root,PAUSE,admin)
                        self.assertGreaterEqual(blocked[0],400)
                        self.assertIn("routing service is not enabled",blocked[1]["error"])
                        pause.start.assert_not_called()
                        with patch.object(mesh_wg_profile,"require_legacy_pause_opt_in"):
                            self.assertEqual(send(port,root,PAUSE,reader)[0],403)
                            self.assertEqual(send(port,root,PAUSE,admin,body={"unit":"bird.service"})[0],400)
                            self.assertEqual(send(port,root,PAUSE,admin),
                                             (202,{"id":"pause-fixture","state":"queued"}))
                        self.assertEqual(send(port,root,MIGRATION,reader)[0],403)
                        self.assertEqual(send(port,root,MIGRATION,admin,body={"mesh_ip":"10.1.1.1"})[0],400)
                        self.assertEqual(send(port,root,MIGRATION,admin),
                                         (202,{"id":"migration-fixture","state":"queued"}))
                        self.assertEqual(send(port,root,MIGRATION+"-status",admin,body={"id":"migration-fixture"}),
                                         (200,{"id":"migration-fixture","state":"completed"}))
            job.start.assert_not_called()
            standard.start.assert_not_called()
            migration.start.assert_called_once_with("admin")
            pause.start.assert_called_once_with("admin")


if __name__=="__main__":
    unittest.main()
