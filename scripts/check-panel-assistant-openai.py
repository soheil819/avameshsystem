#!/usr/bin/env python3
"""Verify compatible API modes, approved destinations, and the HTTPS wire requests."""
import json
import ssl
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
import ai_access
import panel_assistant as assistant

BASE = "https://router.example/api/v1"
KEY = "omni-fixture-only-value"
MODEL = "codex/example"


class Provider(unittest.TestCase):
    def make_reply(self, value=None, *, phase="final_answer"):
        text = json.dumps(value or {"reply":"ok","proposal":None})
        return {"type":"message","role":"assistant","status":"completed","phase":phase,
                "content":[{"type":"output_text","text":text}]}

    def call(self,mode,session):
        with patch.object(assistant,"PublicRouterHTTPS",return_value=session) as connect:
            out=assistant.completion(KEY,MODEL,[{"role":"user","content":"fixture"}],
                                     base_url=BASE,api_mode=mode)
        args,kwargs=connect.call_args
        self.assertEqual(args,("router.example",443))
        self.assertTrue(kwargs["context"].check_hostname)
        self.assertEqual(kwargs["context"].verify_mode,ssl.CERT_REQUIRED)
        method,path,body,headers=session.request.call_args.args
        self.assertEqual(method,"POST")
        self.assertEqual(headers["Authorization"],"Bearer "+KEY)
        self.assertNotIn(KEY,body)
        self.assertEqual(json.loads(body)["model"],MODEL)
        self.assertNotIn("tools",json.loads(body))
        session.close.assert_called_once()
        return out,path,json.loads(body)

    def test_chat_completions_gateway(self):
        session=Mock()
        response=session.getresponse.return_value
        response.status=200
        response.read.return_value=json.dumps({"choices":[{"finish_reason":"stop",
            "message":{"content":'{"reply":"ok","proposal":null}'}}]}).encode()
        out,path,body=self.call("chat_completions",session)
        self.assertEqual((out,path),({"reply":"ok","proposal":None},"/api/v1/chat/completions"))
        self.assertFalse(body["stream"])
        self.assertEqual(body["messages"][0]["content"],"fixture")

    def test_responses_gateway_in_codex_mode(self):
        session=Mock()
        response=session.getresponse.return_value
        response.status=200
        response.read.return_value=json.dumps({"status":"completed","output":[
            {"type":"reasoning","summary":[]},self.make_reply()]}).encode()
        out,path,body=self.call("responses",session)
        self.assertEqual((out,path),({"reply":"ok","proposal":None},"/api/v1/responses"))
        self.assertIs(body["store"],False)
        self.assertEqual(body["input"][0]["content"],"fixture")
        self.assertTrue(body["text"]["format"]["strict"])

    def test_discovery_uses_same_origin_models_get_and_limits_output(self):
        session=Mock()
        response=session.getresponse.return_value
        response.status=200
        response.read.return_value=json.dumps({"data":[
            {"id":"vendor/zeta","authorization":KEY},{"id":"codex/alpha"},{"id":"codex/alpha"},
            {"id":KEY},{"id":"vendor/secret-"+KEY},{"id":"<img>"},{"id":"https://other.invalid"},3,
        ]}).encode()
        with patch.object(assistant,"PublicRouterHTTPS",return_value=session) as connect:
            self.assertEqual(assistant.list_models(KEY,BASE),
                             {"models":["codex/alpha","vendor/zeta"],"truncated":False})
        args, kwargs = connect.call_args
        self.assertEqual(args,("router.example",443))
        self.assertTrue(kwargs["context"].check_hostname)
        session.request.assert_called_once_with("GET","/api/v1/models",headers={
            "Authorization":"Bearer "+KEY,"Accept":"application/json"})
        session.close.assert_called_once()
        response.status=302
        response.reset_mock(); session.request.reset_mock()
        with patch.object(assistant,"PublicRouterHTTPS",return_value=session) as connect:
            with self.assertRaises(ai_access.Invalid):
                assistant.list_models(KEY,BASE)
            connect.assert_called_once()
            session.request.assert_called_once()
            response.read.assert_not_called()

    def test_redirect_is_never_followed_or_echoed(self):
        for status, expected in ((302,502),(401,403),(403,403),(404,502),(429,429)):
            with self.subTest(status=status):
                session=Mock()
                res=session.getresponse.return_value
                res.status=status
                res.read.return_value=b'{"error":"should never echo"}'
                with patch.object(assistant,"PublicRouterHTTPS",return_value=session) as connect:
                    with self.assertRaises(ai_access.Invalid) as rejection:
                        assistant.completion(KEY,MODEL,[{"role":"user","content":"fixture"}],
                                             base_url=BASE,api_mode="chat_completions")
                    self.assertEqual(rejection.exception.status,expected)
                    connect.assert_called_once()
                    session.request.assert_called_once()
                    res.read.assert_not_called()
                    session.close.assert_called_once()

    def test_router_address_validation_and_ip_pinning(self):
        self.assertEqual(assistant.normalize_base("HTTPS://ROUTER.EXAMPLE:443/api/v1/"),BASE)
        for blocked in ("http://router.example/v1","https://127.0.0.1/v1","https://localhost/v1",
                        "https://router.example:80/v1","https://user@router.example/v1",
                        "https://router.example/v1?key=test","https://router.example/v1/chat/completions",
                        "https://router.example/../v1","https://router.example/%2f/v1",
                        "https://router.example/secret/sk-fixture/v1"):
            with self.subTest(blocked=blocked), self.assertRaises(ai_access.Invalid):
                assistant.normalize_base(blocked)
        tls, raw = Mock(),Mock()
        with patch.object(assistant.ai,"pinned_outbound_ip",return_value="8.8.4.4") as checked,              patch.object(assistant.socket,"socket",return_value=raw):
            conn=assistant.PublicRouterHTTPS("router.example",443,context=ssl.create_default_context())
            conn._context=tls
            conn.connect()
            checked.assert_called_once_with("router.example",443)
            raw.connect.assert_called_once_with(("8.8.4.4",443))
            tls.wrap_socket.assert_called_once_with(raw,server_hostname="router.example")
        with patch.object(assistant.ai,"pinned_outbound_ip",side_effect=ai_access.Invalid(409,"public_outbound_target_required")),              patch.object(assistant.socket,"socket") as blocked:
            conn=assistant.PublicRouterHTTPS("router.example",443,context=ssl.create_default_context())
            with self.assertRaises(ai_access.Invalid):
                conn.connect()
            blocked.assert_not_called()

    def test_parser_disallows_unrequested_tools_or_incomplete_responses(self):
        good=self.make_reply()
        self.assertEqual(assistant.response_message({"status":"completed","output":[
            self.make_reply(phase="commentary"),good]}),{"reply":"ok","proposal":None})
        refusal={**good,"content":[{"type":"refusal","refusal":"fixture"}]}
        for value in ({"status":"incomplete","output":[good]},
                      {"status":"completed","output":[{"type":"function_call"},good]},
                      {"status":"completed","output":[good,good]},
                      {"status":"completed","output":[refusal]}):
            with self.subTest(value=value),self.assertRaises(ai_access.Invalid):
                assistant.response_message(value)
        with self.assertRaises(ai_access.Invalid):
            assistant.chat_message({"choices":[{"message":{"content":'{"reply":"ok","proposal":null}',
                                                            "tool_calls":[{"id":"fixture"}]}}]})

if __name__ == "__main__":
    unittest.main(verbosity=2)
