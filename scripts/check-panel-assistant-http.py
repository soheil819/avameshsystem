#!/usr/bin/env python3
"""Exercise the browser session assistant over an isolated local TLS server."""
import contextlib
import http.client
import json
from pathlib import Path
import runpy
import ssl
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tunnelmgr"))
import ai_access as ai
import panel_assistant as assistant
import tunnelctl as panel

test = runpy.run_path(str(ROOT/"scripts/check-panel-auth-policy.py"))["running_panel"]
ORIGIN="https://panel.test:8765"
KEY="omni-synthetic-only-test-credential"
BASE_URL="https://router.example/api/v1"
MODEL="codex/fixture"
base=assistant.PREFIX

with tempfile.TemporaryDirectory() as tmp, contextlib.ExitStack() as stack:
    root=Path(tmp)
    for k,v in (("BASE",root),("DB",root/"db"),("PANEL_TLS_DIR",root),("SESSIONS",{})):
        stack.enter_context(patch.object(panel,k,v))
    stack.enter_context(patch.object(assistant,"PENDING",{}))
    stack.enter_context(patch.object(assistant,"LIMIT",ai.rate_limits()))
    servers=[{"id":"test-a","host":"192.0.2.1"},{"id":"test-b","host":"192.0.2.2"}]
    stack.enter_context(patch.object(panel,"server_rows",return_value=servers))
    mutate=stack.enter_context(patch.object(ai,"run_action"))
    action={"operation":"tunnel.create","parameters":{"id":"fixture-pair","node_a":"test-a","node_b":"test-b","transport":"ipip"}}
    provider=stack.enter_context(patch.object(assistant,"completion",return_value={"reply":"درخواست آماده است.","proposal":action}))
    subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=panel.test",
                   "-keyout",str(root/"privkey.pem"),"-out",str(root/"fullchain.pem")],check=True,capture_output=True)
    with panel.db() as c:
        for name,role in (("admin","admin"),("second","admin"),("viewer","viewer")):
            c.execute("INSERT INTO accounts(name,role,digest) VALUES(?,?,?)",(name,role,"fixture-"+name))
        c.execute("DROP TRIGGER clear_panel_assistant_compatible_account")
        c.execute("DROP TABLE panel_assistant_compatible_keys")
        c.execute("CREATE TABLE panel_assistant_openai_keys (owner TEXT PRIMARY KEY, model TEXT NOT NULL, encrypted BLOB NOT NULL)")
        c.execute("INSERT INTO panel_assistant_openai_keys VALUES('admin','gpt-6.2-sol',x'43')")
        c.execute("PRAGMA user_version=21")
        old_grants=json.dumps(["xray.outbound.import"])
        old_targets=json.dumps(["fixture.example:443"])
        c.execute("""INSERT INTO ai_access_tokens
                  (id,digest,owner,label,binding,plan,expires,execute,outbound_targets)
                  VALUES('old-fixture','digest','admin','fixture','{}',0,9999999999,?,?)""",
                  (old_grants,old_targets))
    with panel.db() as c:
        assert c.execute("PRAGMA user_version").fetchone()[0]==23
        stored=c.execute("SELECT execute,outbound_targets FROM ai_access_tokens WHERE id='old-fixture'").fetchone()
        assert tuple(stored)==(old_grants,old_targets)
        assert c.execute("SELECT encrypted FROM panel_assistant_openai_keys").fetchone()[0]==b"C"
        assert not c.execute("SELECT 1 FROM panel_assistant_compatible_keys").fetchone()
    admin=panel._new_session("admin","admin")
    another=panel._new_session("admin","admin")
    second=panel._new_session("second","admin")
    viewer=panel._new_session("viewer","viewer")
    tls=ssl.create_default_context(cafile=str(root/"fullchain.pem"))
    tls.check_hostname=False
    tls.verify_flags &= ~getattr(ssl,"VERIFY_X509_STRICT",0)
    with test(https="0",force_totp="0",remote=False) as port:
        def request(route,body=None,who=admin,origin=ORIGIN,auth=None):
            h={"Host":"panel.test:8765","Content-Type":"application/json","Origin":origin}
            if who: h["Cookie"]="tunnelmgr_session="+who
            if auth: h["Authorization"]=auth
            c=http.client.HTTPSConnection("127.0.0.1",port,context=tls,timeout=5)
            try:
                c.request("POST" if body is not None else "GET",base+route,
                          json.dumps(body) if body is not None else None,h)
                out=c.getresponse()
                raw=out.read()
                assert KEY.encode() not in raw
                assert out.getheader("Cache-Control")=="no-store"
                return out.status,json.loads(raw)
            finally: c.close()
        discovered=stack.enter_context(patch.object(assistant,"list_models",return_value={
            "models":["codex/model-a","provider/model-b"],"truncated":False}))
        assert request("/models",{"base_url":BASE_URL,"api_key":KEY},who=viewer)[0]==403
        assert request("/models",{"base_url":BASE_URL,"api_key":KEY},origin="https://other.invalid")[0]==403
        assert request("/models",{"base_url":BASE_URL})[0]==400
        assert request("/models",{"base_url":"https://127.0.0.1/v1","api_key":KEY})[0]==400
        discovered.assert_not_called()
        assert request("/models",{"base_url":BASE_URL,"api_key":KEY})[1]["models"]==["codex/model-a","provider/model-b"]
        discovered.assert_called_once_with(KEY,BASE_URL)
        assert not request("/settings")[1]["configured"]
        assert request("/settings",who=None)[0]==403
        assert request("/settings",who=viewer)[0]==403
        assert request("/settings",auth="Bearer synthetic")[0]==403
        route={"action":"save","model":MODEL,"base_url":BASE_URL,"api_mode":"chat_completions"}
        save={**route,"api_key":KEY}
        assert not request("/settings")[1]["configured"]
        assert request("/test",{})[0]==409
        assert request("/settings",{**save,"base_url":"http://router.example/v1"})[0]==400
        assert request("/settings",{**save,"model":"https://other.invalid"})[0]==400
        assert request("/settings",{**save,"api_mode":"unknown"})[0]==400
        provider.assert_not_called()

        assert request("/settings",save,origin="https://other.invalid")[0]==403
        assert request("/settings",save)[1]=={"configured":True,"model":MODEL,
                                              "base_url":BASE_URL,"api_mode":"chat_completions"}
        code,error=request("/settings",{**route,"base_url":"https://other.example/v1"})
        assert (code,error.get("error"))==(400,"provider_new_key_required")
        assert request("/settings")[1]["base_url"]==BASE_URL
        assert request("/models",{"base_url":BASE_URL})[1]["models"]==["codex/model-a","provider/model-b"]
        assert request("/models",{"base_url":"https://other.example/v1"})[0]==400
        assert request("/models",{"base_url":BASE_URL},who=second)[0]==400
        assert request("/models",{"base_url":BASE_URL,"api_key":"another-draft-key"})[0]==200
        assert discovered.call_args.args==("another-draft-key",BASE_URL)
        assert request("/models",{"base_url":BASE_URL})[0]==200
        assert discovered.call_args.args==(KEY,BASE_URL)

        assert not request("/settings",who=second)[1]["configured"]
        with panel.db() as c:
            encrypted=c.execute("SELECT encrypted FROM panel_assistant_compatible_keys").fetchone()[0]
            assert KEY.encode() not in encrypted
        assert request("/test",{})[1]=={"ok":True}
        assert provider.call_args.kwargs["base_url"]==BASE_URL
        assert provider.call_args.kwargs["api_mode"]=="chat_completions"
        body={"message":"بین test-a و test-b تونل بساز","history":[]}
        for secret in (KEY,"trojan://synthetic","password: secret","192.0.2.1"):
            assert request("/chat",{**body,"message":secret})[0]==400
        status,result=request("/chat",body)
        assert status==200,result
        proposal=result["proposal"]
        assert proposal["parameters"]==action["parameters"]
        assert "192.0.2." not in json.dumps(provider.call_args.args[2])
        mutate.assert_not_called()
        confirmation={"id":proposal["id"]}
        assert request("/apply",confirmation,who=another)[0]==404
        assert request("/apply",{**confirmation,"parameters":{"id":"modified"}})[0]==400
        assert request("/apply",confirmation)[1]=={"state":"applied"}
        assert request("/apply",confirmation)[0]==404
        mutate.assert_called_once()
        p2=request("/chat",body)[1]["proposal"]
        assert request("/cancel",{"id":p2["id"]})[1]=={"ok":True}
        assert request("/apply",{"id":p2["id"]})[0]==404
        p3=request("/chat",body)[1]["proposal"]
        servers[1]["host"]="192.0.2.3"
        assert request("/apply",{"id":p3["id"]})[0]==409
        mutate.assert_called_once()
        imported=stack.enter_context(patch.object(panel,"import_ai_proxy_line",return_value={"ok":True}))
        before=provider.call_count
        link="trojan://synthetic-outbound-secret@8.8.4.4:443?security=tls"
        code,item=request("/outbound",{"id":"new-line","link":link})
        assert code==200 and "synthetic-outbound-secret" not in json.dumps(item)
        assert item["proposal"]["parameters"]=={"id":"new-line","target":"8.8.4.4:443","protocol":"trojan"}
        imported.assert_not_called()
        op={"id":item["proposal"]["id"]}
        assert request("/apply",op,who=second)[0]==404
        assert request("/apply",op)[1]=={"state":"applied"}
        assert request("/apply",op)[0]==404
        imported.assert_called_once()
        assert provider.call_count==before
        with patch.object(assistant,"LIMIT",ai.rate_limits()):
            action={"operation":"tunnel.delete","parameters":{"id":"fixture-pair","node_a":"test-a","node_b":"test-b"}}
            provider.return_value={"reply":"درخواست حذف آماده است.","proposal":action}
            parameters={**action["parameters"],"transport":"l2tpv3"}
            private={"operation":"tunnel.delete","signature":"fixture","parameters":action["parameters"]}
            with patch.object(assistant.tunnel_ops,"prepare",return_value=(parameters,private)) as prepare, \
                 patch.object(assistant.tunnel_ops,"apply") as delete:
                code,out=request("/chat",body)
                assert code==200 and out["proposal"]["operation"]=="tunnel.delete"
                assert out["proposal"]["parameters"]==parameters and "signature" not in json.dumps(out)
                prepare.assert_called_once()
                delete.assert_not_called()
                approval={"id":out["proposal"]["id"]}
                assert request("/apply",approval,who=another)[0]==404
                assert request("/apply",approval,who=viewer)[0]==403
                delete.assert_not_called()
                assert request("/apply",approval)[1]=={"state":"applied"}
                delete.assert_called_once()
                assert request("/apply",approval)[0]==404
        with patch.object(assistant,"LIMIT",ai.rate_limits()):
            command={"message":"fixture-pair بین test–a و test-b رو با تنظیمات فعلی بازسازی کن","history":[]}
            expected={"operation":"tunnel.rebuild","parameters":{"id":"fixture-pair","node_a":"test-a","node_b":"test-b"}}
            params={**expected["parameters"],"transport":"l2tpv3"}
            private={"operation":"tunnel.rebuild","signature":"fixture","parameters":expected["parameters"]}
            provider.return_value={"reply":"بازسازی پیشنهاد می‌شود.","proposal":None}
            provider.reset_mock()
            with patch.object(assistant.tunnel_ops,"prepare",return_value=(params,private)) as prepare, \
                 patch.object(assistant.tunnel_ops,"apply") as rebuild:
                assert request("/chat",command,who=viewer)[0]==403
                assert request("/chat",command,origin="https://other.invalid")[0]==403
                code,out=request("/chat",command)
                assert code==200 and out["proposal"]["operation"]=="tunnel.rebuild"
                assert out["proposal"]["parameters"]==params
                assert "تأیید و بازسازی" in out["reply"]
                prepare.assert_called_once()
                assert prepare.call_args.args[1]=={**expected,"nodes":["test-a","test-b"]}
                provider.assert_not_called()
                rebuild.assert_not_called()
                approval={"id":out["proposal"]["id"]}
                assert request("/apply",approval,who=another)[0]==404
                rebuild.side_effect=assistant.tunnel_ops.PreviewBusy(409,"tunnel_change_busy")
                assert request("/apply",approval)==(409,{"error":"tunnel_change_busy"})
                assert assistant.PENDING[approval["id"]]["preview"]["expires_at"]==out["proposal"]["expires_at"]
                assert not assistant.PENDING[approval["id"]].get("running")
                assert request("/apply",approval,who=another)[0]==404
                rebuild.reset_mock(side_effect=True)
                assert request("/apply",approval)[1]=={"state":"applied"}
                rebuild.assert_called_once()
                assert request("/apply",approval)[0]==404
                for text in ("آیا "+command["message"], command["message"]+" یا حذف کن", command["message"].replace(" و test-b","")):
                    assert "proposal" not in request("/chat",{"message":text,"history":[]})[1]
                assert prepare.call_count==1 and rebuild.call_count==1
        with patch.object(assistant,"LIMIT",ai.rate_limits()), patch.object(assistant,"HISTORY_PAGE",2):
            provider.return_value={"reply":"پاسخ محفوظ","proposal":None}
            assert request("/history",who=viewer)[0]==403
            assert request("/history",who=None)[0]==403
            assert request("/history",auth="Bearer synthetic")[0]==403
            assert request("/history",{"before":0})[0]==400
            assert request("/history",{"before":1},origin="https://other.invalid")[0]==403
            assert request("/history",who=second)[1]["entries"]==[]
            before_calls=provider.call_count
            for message in ("saved-chat-a","saved-chat-b","saved-chat-c"):
                assert request("/chat",{"message":message,"history":[]})[0]==200
            assert request("/chat",{"message":KEY,"history":[]})[0]==400
            code,latest=request("/history",who=another)
            assert code==200 and latest["settings"]["configured"]
            assert [x["message"] for x in latest["entries"]]==["saved-chat-b","saved-chat-c"]
            assert latest["entries"][-1]["reply"]=="پاسخ محفوظ"
            assert request("/history",{"before":latest["before"]},who=second)[1]["entries"]==[]
            code,older=request("/history",{"before":latest["before"]})
            assert code==200 and older["entries"][-1]["message"]=="saved-chat-a"
            assert "proposal" not in json.dumps(older) and link not in json.dumps(older)
            assert provider.call_count==before_calls+3
            with panel.db() as c:
                row=c.execute("SELECT id,encrypted FROM panel_assistant_history ORDER BY id DESC LIMIT 1").fetchone()
                assert b"saved-chat-c" not in row["encrypted"] and KEY.encode() not in row["encrypted"]
                c.execute("UPDATE panel_assistant_history SET created=? WHERE id=?",
                          (int(time.time())-assistant.HISTORY_TTL,row["id"]))
            assert all(x["message"]!="saved-chat-c" for x in request("/history")[1]["entries"])
            assistant.purge_history(panel)
            with panel.db() as c:
                assert not c.execute("SELECT 1 FROM panel_assistant_history WHERE id=?",(row["id"],)).fetchone()
            with panel.db() as c:
                c.execute("INSERT INTO panel_assistant_history(owner,created,encrypted) VALUES('second',?,x'78')",(int(time.time()),))
                c.execute("DELETE FROM accounts WHERE name='second'")
                assert not c.execute("SELECT 1 FROM panel_assistant_history WHERE owner='second'").fetchone()
        assert request("/settings",{"action":"clear"})[1]["configured"] is False
        assert request("/chat",body)[0]==409
# Direct migration from the current Groq-only Core schema, without using
# the intermediate OpenAI-only release. Neither old key type is imported.
with tempfile.TemporaryDirectory() as tmp, contextlib.ExitStack() as stack:
    root=Path(tmp)
    for k,v in (("BASE",root),("DB",root/"db")):
        stack.enter_context(patch.object(panel,k,v))
    with panel.db() as c:
        c.execute("DROP TRIGGER clear_panel_assistant_compatible_account")
        c.execute("DROP TABLE panel_assistant_compatible_keys")
        c.execute("CREATE TABLE panel_assistant_keys (owner TEXT PRIMARY KEY, model TEXT NOT NULL, encrypted BLOB NOT NULL)")
        c.execute("INSERT INTO panel_assistant_keys VALUES('admin','openai/gpt-oss-120b',x'43')")
        c.execute("PRAGMA user_version=20")
    with panel.db() as c:
        assert c.execute("PRAGMA user_version").fetchone()[0]==23
        assert c.execute("SELECT encrypted FROM panel_assistant_keys").fetchone()[0]==b"C"
    assert assistant.config(panel,"admin") is None
print("Panel assistant HTTPS session authorization, key isolation, redaction and one-use previews passed.")
