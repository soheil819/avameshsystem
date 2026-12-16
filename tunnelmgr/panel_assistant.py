"""Authenticated panel assistant using an OpenAI-compatible provider."""
from hashlib import sha256
from http.cookies import SimpleCookie
import http.client
import json
import re
import secrets
import socket
import sqlite3
import ssl
import threading
import time
from urllib.parse import urlsplit

import ai_access as ai
from credential_store import CredentialStore
import panel_assistant_tunnels as tunnel_ops

PREFIX = "/api/v1/admin/assistant"
API_MODES = ("chat_completions", "responses")
OPS = ("tunnel.create", "haproxy.forward.set", "haproxy.forward.delete") + tunnel_ops.OPERATIONS
OP_FIELDS = {**ai.OPS, "tunnel.rebuild": ai.OPS["tunnel.delete"]}
SECRET = re.compile(r"(?i)(?:[\w+.-]+://|gsk_[\w-]+|ava_ai_[\w.-]+|sk-[\w-]{8,}|\bbearer\s+\S+|-----BEGIN|(?:password|api[_ -]?key|token|رمز|توکن)\s*[:=]\s*\S+|\b[^\s@]+@[^\s@]+\.[^\s@]+)")
IP = re.compile(r"(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])|\b[\da-fA-F]{0,4}(?::[\da-fA-F]{0,4}){2,}\b")
SLOTS = threading.BoundedSemaphore(4)
LIMIT = ai.rate_limits()
LOCK = threading.Lock()
PENDING = {}
TTL = 180
HISTORY_TTL = 7 * 24 * 60 * 60
HISTORY_PAGE = 40


def migrate(conn):
    conn.execute("""CREATE TABLE IF NOT EXISTS panel_assistant_compatible_keys (
                    owner TEXT PRIMARY KEY, model TEXT NOT NULL, base_url TEXT NOT NULL,
                    api_mode TEXT NOT NULL, encrypted BLOB NOT NULL)""")
    conn.execute("""CREATE TRIGGER IF NOT EXISTS clear_panel_assistant_compatible_account
                  AFTER DELETE ON accounts BEGIN DELETE FROM panel_assistant_compatible_keys WHERE owner=OLD.name; END""")
    conn.execute("""CREATE TABLE IF NOT EXISTS panel_assistant_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL,
                    created INTEGER NOT NULL, encrypted BLOB NOT NULL)""")
    conn.execute("""CREATE INDEX IF NOT EXISTS panel_assistant_history_owner_id
                    ON panel_assistant_history(owner,id)""")
    conn.execute("""CREATE INDEX IF NOT EXISTS panel_assistant_history_created
                    ON panel_assistant_history(created)""")
    conn.execute("""CREATE TRIGGER IF NOT EXISTS clear_panel_assistant_history_account
                  AFTER DELETE ON accounts BEGIN DELETE FROM panel_assistant_history WHERE owner=OLD.name; END""")



def config(p, owner):
    with p.db() as c:
        return c.execute("SELECT owner,model,base_url,api_mode,encrypted FROM panel_assistant_compatible_keys WHERE owner=?", (owner,)).fetchone()


def info(row):
    return {"configured":bool(row), "model":row["model"] if row else "",
            "base_url":row["base_url"] if row else "",
            "api_mode":row["api_mode"] if row else API_MODES[0]}


def cipher(p, create=False):
    store = CredentialStore(p.BASE, "assistant-compatible-private")
    store._directory(create=create)
    return store.wrapping_cipher(create=create)


def history_cipher(p, create=False):
    store = CredentialStore(p.BASE, "assistant-history-private")
    store._directory(create=create)
    return store.wrapping_cipher(create=create)


def purge_history(p, now=None):
    if now is None:
        now = int(time.time())
    with p.db() as c:
        c.execute("DELETE FROM panel_assistant_history WHERE created<=?", (now-HISTORY_TTL,))


def history_sweep(p, stop=None):
    stop = stop or threading.Event()
    while not stop.is_set():
        try:
            purge_history(p)
        except (OSError, sqlite3.Error):
            # A brief database lock must not stop scheduled cleanup.
            pass
        stop.wait(60)


def history_page(p, owner, before=None):
    now = int(time.time())
    base = "SELECT id,created,encrypted FROM panel_assistant_history WHERE owner=? AND created>?"
    args = [owner,now-HISTORY_TTL]
    if before is not None:
        base += " AND id<?"
        args.append(before)
    with p.db() as c:
        rows = c.execute(base+" ORDER BY id DESC LIMIT ?", (*args,HISTORY_PAGE+1)).fetchall()
    if not rows:
        return {"entries":[],"before":None}
    from cryptography.fernet import InvalidToken
    key = history_cipher(p)
    entries = []
    for row in reversed(rows[:HISTORY_PAGE]):
        try:
            item = json.loads(key.decrypt_at_time(row["encrypted"],HISTORY_TTL,now))
            if item.get("owner")!=owner or item.get("created")!=row["created"]:
                continue
            entries.append({"created":row["created"],"message":safe(item["message"],1600),
                            "reply":safe(item["reply"],2400)})
        except (InvalidToken, ValueError, TypeError, KeyError, AttributeError):
            continue
    return {"entries":entries,"before":rows[HISTORY_PAGE-1]["id"] if len(rows)>HISTORY_PAGE else None}


def remember_chat(p, owner, configured_row, message, result):
    # Store only plain conversation text. Never store approval IDs, proposals,
    # separate transport payloads, provider credentials, or private Outbound URLs.
    now = int(time.time())
    reply = ("پنل پیش‌نمایش موقت ساخت. تأییدهای قبلی از تاریخچه قابل اجرا نیستند."
             if "proposal" in result else result["reply"])
    item = {"owner":owner,"created":now,"message":safe(message,1600),"reply":safe(reply,2400)}
    try:
        encrypted = history_cipher(p,True).encrypt_at_time(json.dumps(item,ensure_ascii=False).encode(),now)
        with p.db() as c:
            saved = c.execute("""INSERT INTO panel_assistant_history(owner,created,encrypted)
                                 SELECT a.name,?,? FROM accounts a
                                 JOIN panel_assistant_compatible_keys k ON k.owner=a.name
                                 WHERE a.name=? AND a.role='admin' AND k.encrypted=?""",
                              (now,encrypted,owner,configured_row["encrypted"]))
            if not saved.rowcount:
                return {**result,"history_saved":False}
    except (OSError, RuntimeError, sqlite3.Error):
        # Do not lose a live chat response or reissue a preview if persistence fails.
        return {**result,"history_saved":False}
    return result


def normalize_base(value):
    ai.require(type(value) is str and 0 < len(value) <= 512 and value.isascii()
               and not any(ch.isspace() or ch in "?#%@\\" for ch in value),
               "invalid_provider_base_url")
    try:
        parts = urlsplit(value)
        host = parts.hostname or ""
        path = parts.path.rstrip("/")
        # The supplied host is an ordinary public HTTPS DNS name, not a local
        # address or numeric lookup. Recheck all its addresses when dialing.
        dns_name = re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}",host)
        segments = path.split("/")[1:]
        ai.require(parts.scheme == "https" and dns_name and len(host) <= 253 and parts.port in (None,443)
                   and bool(re.fullmatch(r"(?:/[A-Za-z0-9._~-]{1,48}){1,8}",path))
                   and segments[-1] == "v1" and not any(x in (".","..") for x in segments)
                   and not re.search(r"(?i)(?:gsk_|sk-|ava_ai_)",path),
                   "invalid_provider_base_url")
        return "https://" + host + path
    except (ValueError,TypeError):
        raise ai.Invalid(400,"invalid_provider_base_url") from None


def source_key(p,row):
    item=json.loads(cipher(p).decrypt(row["encrypted"]))
    ai.require(type(item) is dict and item.get("base_url")==row["base_url"] and item.get("owner")==row["owner"]
               and type(item.get("key")) is str and re.fullmatch(r"[!-~]{8,512}",item["key"]),
               "provider_config_integrity",409)
    return item["key"]


def invalidate(owner):
    with LOCK:
        for ident in [i for i, x in PENDING.items() if x["binding"][0] == owner]:
            del PENDING[ident]


def settings(p, owner, body):
    if body == {"action":"clear"}:
        with p.db() as c:
            c.execute("DELETE FROM panel_assistant_compatible_keys WHERE owner=?", (owner,))
        invalidate(owner)
        return info(None)
    required = {"action","model","base_url","api_mode"}
    ai.require(set(body) in (required,required | {"api_key"}) and body.get("action")=="save")
    model,mode = body["model"],body["api_mode"]
    ai.require(type(model) is str and bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,127}",model))
               and not SECRET.search(model), "invalid_model")
    ai.require(type(mode) is str and mode in API_MODES,"invalid_api_mode")
    base = normalize_base(body["base_url"])
    if "api_key" in body:
        key = body["api_key"]
        ai.require(type(key) is str and bool(re.fullmatch(r"[!-~]{8,512}", key)), "invalid_api_key")
        ai.require(key not in base and key not in model, "sensitive_chat_content")
        val = cipher(p, True).encrypt(json.dumps({"owner":owner,"base_url":base,"key":key}).encode("ascii"))
        with p.db() as c:
            c.execute("""INSERT INTO panel_assistant_compatible_keys(owner,model,base_url,api_mode,encrypted)
                       VALUES(?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET model=excluded.model,
                       base_url=excluded.base_url,api_mode=excluded.api_mode,encrypted=excluded.encrypted""",
                      (owner,model,base,mode,val))
    else:
        with p.db() as c:
            ai.require(c.execute("""UPDATE panel_assistant_compatible_keys SET model=?,api_mode=?
                                   WHERE owner=? AND base_url=?""",(model,mode,owner,base)).rowcount,
                       "provider_new_key_required",400)
    invalidate(owner)
    return info(config(p, owner))


def _object(properties):
    return {"type":"object","properties":properties,"required":list(properties),"additionalProperties":False}


def _response_format():
    choices = [{"type":"null"}]
    for operation in OPS:
        parameters = {}
        for field in OP_FIELDS[operation].split():
            spec = {"type":"integer"} if field.endswith("_port") else {"type":"string"}
            if field == "transport":
                spec["enum"] = sorted(ai.TRANSPORTS)
            parameters[field] = spec
        choices.append(_object({"operation":{"type":"string","enum":[operation]},
                                "parameters":_object(parameters)}))
    return {"type":"json_schema","name":"avamesh_assistant_reply","strict":True,
            "schema":_object({"reply":{"type":"string"},"proposal":{"anyOf":choices}})}


def response_message(data):
    ai.require(type(data) is dict and data.get("status") == "completed",
               "provider_incomplete_response", 502)
    items = data.get("output")
    ai.require(type(items) is list and 0 < len(items) <= 16, "invalid_provider_response", 502)
    messages = []
    for item in items:
        ai.require(type(item) is dict, "invalid_provider_response", 502)
        kind = item.get("type")
        if kind == "reasoning":
            continue
        ai.require(kind == "message" and item.get("role") == "assistant"
                   and item.get("status") == "completed", "invalid_provider_response", 502)
        content = item.get("content")
        ai.require(type(content) is list and len(content) == 1 and type(content[0]) is dict,
                   "invalid_provider_response", 502)
        ai.require(content[0].get("type") != "refusal", "provider_refused", 422)
        ai.require(content[0].get("type") == "output_text"
                   and type(content[0].get("text")) is str
                   and 0 < len(content[0]["text"]) <= 5000, "invalid_provider_response", 502)
        messages.append((item.get("phase"), content[0]["text"]))
    final = [text for phase,text in messages if phase == "final_answer"]
    compatible = final or ([messages[0][1]] if len(messages) == 1 and messages[0][0] != "commentary" else [])
    ai.require(len(compatible) == 1, "invalid_provider_response", 502)
    return reply_text(compatible[0])


def reply_text(text):
    ai.require(type(text) is str and 0 < len(text) <= 5000,"invalid_provider_response",502)
    text = text.strip()
    # Some gateways return an otherwise valid object in one JSON fence.
    fence = re.fullmatch(r"```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```",text,re.IGNORECASE)
    out = json.loads(fence[1] if fence else text)
    ai.require(type(out) is dict and set(out)=={"reply","proposal"},"invalid_provider_response",502)
    return out


def chat_message(data):
    choices = data.get("choices") if isinstance(data,dict) else None
    ai.require(type(choices) is list and len(choices)==1 and type(choices[0]) is dict,
               "invalid_provider_response",502)
    choice = choices[0]
    ai.require(choice.get("finish_reason") in (None,"stop"),"provider_incomplete_response",502)
    message = choice.get("message")
    ai.require(type(message) is dict and not message.get("tool_calls") and not message.get("function_call"),
               "invalid_provider_response",502)
    ai.require(not message.get("refusal"),"provider_refused",422)
    return reply_text(message.get("content"))


class PublicRouterHTTPS(http.client.HTTPSConnection):
    """Connect to a checked numeric IP, but verify TLS for the configured DNS name."""
    def connect(self):
        target = ai.pinned_outbound_ip(self.host,self.port)
        family = socket.AF_INET6 if ":" in target else socket.AF_INET
        raw = socket.socket(family,socket.SOCK_STREAM,socket.IPPROTO_TCP)
        try:
            raw.settimeout(self.timeout)
            raw.connect((target,self.port,0,0) if family==socket.AF_INET6 else (target,self.port))
            self.sock = self._context.wrap_socket(raw,server_hostname=self.host)
        except BaseException:
            raw.close()
            raise


def provider_status(response, *, models=False):
    failures = {401:(403,"provider_key_or_access"),403:(403,"provider_key_or_access"),
                404:(502,"provider_models_unavailable" if models else "provider_endpoint_or_model"),
                405:(502,"provider_models_unavailable"),429:(429,"provider_rate_limited")}
    status,code = failures.get(response.status,(502,"provider_unavailable"))
    ai.require(response.status==200,code,status)


def list_models(key, base_url):
    base = urlsplit(normalize_base(base_url))
    conn = PublicRouterHTTPS(base.hostname,443,timeout=10,context=ssl.create_default_context())
    try:
        # Never follow redirects. Discovery uses exactly the same public DNS
        # pinning and verified TLS as chat, without sending prompts or running completions.
        conn.request("GET",base.path+"/models",headers={
            "Authorization":"Bearer "+key,"Accept":"application/json"})
        response = conn.getresponse()
        provider_status(response,models=True)
        data = response.read(2*1024*1024+1)
        ai.require(len(data)<=2*1024*1024,"provider_models_too_large",502)
        document = json.loads(data)
        rows = document.get("data") if isinstance(document,dict) else None
        ai.require(type(rows) is list,"provider_models_unavailable",502)
        ids = set()
        for row in rows:
            model = row.get("id") if isinstance(row,dict) else None
            if (isinstance(model,str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,127}",model)
                    and not SECRET.search(model) and key not in model):
                ids.add(model)
        ordered=sorted(ids,key=lambda name:(name.casefold(),name))
        return {"models":ordered[:512],"truncated":len(ordered)>512}
    except ai.Invalid:
        raise
    except (OSError,ValueError,TypeError,KeyError,IndexError,http.client.HTTPException,RecursionError):
        raise ai.Invalid(502,"provider_models_unavailable") from None
    finally:
        conn.close()


def discover_models(p, owner, body):
    ai.require(set(body) in ({"base_url"},{"base_url","api_key"}))
    base = normalize_base(body["base_url"])
    if "api_key" in body:
        key=body["api_key"]
        ai.require(type(key) is str and bool(re.fullmatch(r"[!-~]{8,512}",key)), "invalid_api_key")
        ai.require(key not in base,"sensitive_chat_content")
    else:
        row=config(p,owner)
        ai.require(row and row["base_url"]==base,"provider_new_key_required")
        key=source_key(p,row)
    return list_models(key,base)


def completion(key,model,messages,*,base_url,api_mode,budget=1800):
    base = urlsplit(normalize_base(base_url))
    ai.require(api_mode in API_MODES,"invalid_api_mode")
    conn = PublicRouterHTTPS(base.hostname,443,timeout=18,context=ssl.create_default_context())
    try:
        if api_mode=="responses":
            route = "/responses"
            payload = {"model":model,"input":messages,"max_output_tokens":budget,
                       "store":False,"text":{"format":_response_format()}}
            parse = response_message
        else:
            route = "/chat/completions"
            payload = {"model":model,"messages":messages,"max_completion_tokens":budget,"stream":False}
            parse = chat_message
        # Never follow redirects, forward a credential across origins, or expose
        # subprocesses, shell or other tools to the model.
        conn.request("POST",base.path+route,json.dumps(payload),
                     {"Authorization":"Bearer "+key,"Content-Type":"application/json"})
        response = conn.getresponse()
        provider_status(response)
        data = response.read(65537)
        ai.require(len(data)<=65536,"provider_response_too_large",502)
        return parse(json.loads(data))
    except ai.Invalid:
        raise
    except (OSError,ValueError,TypeError,KeyError,IndexError,http.client.HTTPException,RecursionError):
        raise ai.Invalid(502,"invalid_provider_response") from None
    finally:
        conn.close()


def safe(value, size):
    ai.require(type(value) is str and 0<len(value.strip())<=size and len(value)<=size, "invalid_chat")
    ai.require(not SECRET.search(value) and not IP.search(value), "sensitive_chat_content")
    return value


def current(p):
    aliases, servers = ai.inventory(p)
    # Forward fingerprints remain local and bind confirmation to the reviewed rules.
    forwards = p.forward_rows()
    pin = sha256(json.dumps([aliases, forwards], sort_keys=True, separators=(",",":")).encode()).hexdigest()
    def public_id(value):
        return isinstance(value,str) and ai.ID.fullmatch(value) and not SECRET.search(value) and not IP.search(value)

    permitted = {n for n in aliases if public_id(n)}
    health_keys = {"up","down","online","offline","degraded","monitor-only","unknown","inactive"}
    with p.MONITOR_LOCK:
        registered = [(row["id"], row.get("reachable") is True,list(row.get("tunnels",[]) or []))
                      for row in p.MONITOR_SERVERS if row.get("id") in permitted]
        local_health = dict(p.MONITOR_TUNNELS)
    online = {**{n:up for n,up,_ in registered},"local":True}
    tunnels = []
    for node,_,items in [("local",True,p.rows()),*registered]:
        for item in items or []:
            if not isinstance(item,dict) or not public_id(item.get("id")):
                continue
            metadata = item.get("metadata") or {}
            transport = metadata.get("transport") if isinstance(metadata,dict) else None
            if not isinstance(transport,str) or transport not in ai.TRANSPORTS:
                continue
            ident = item["id"]
            health = local_health.get(ident) if node=="local" else item.get("health")
            state = health.get("state") if isinstance(health,dict) else health
            tunnels.append({"id":ident,"node":node,"transport":transport,
                            "state":state if isinstance(state,str) and state in health_keys else "unknown"})
            if len(tunnels)>=32:
                break
        if len(tunnels)>=32:
            break
    mesh = p.routed_mesh_status_snapshot(trigger_stale_refresh=False)
    mesh_links = [{"a":x["a"],"b":x["b"],"active":x.get("active") is True}
                  for x in (mesh.get("status") or {}).get("links",[])
                  if isinstance(x,dict) and x.get("a") in permitted and x.get("b") in permitted][:24]
    fids = [r["id"] for r in forwards if public_id(r.get("id")) and r.get("server_id","local") in permitted][:32]
    return aliases, servers, pin, permitted, {
        "nodes":[{"id":n,"online":online.get(n)} for n in sorted(permitted)[:48]],
        "tunnels":tunnels, "mesh":{"stale":mesh.get("stale") is not False,"links":mesh_links},
        "forward_ids":fids,
    }


def valid_action(raw, aliases, allowed):
    ai.require(type(raw) is dict and type(raw.get("operation")) is str and raw["operation"] in OPS,
               "unsupported_assistant_operation")
    if raw["operation"] in tunnel_ops.OPERATIONS:
        return tunnel_ops.validate(raw, aliases, allowed)
    return ai.validate(raw, allowed, aliases)


def prune():
    now = time.time()
    for i in [i for i,x in PENDING.items() if x["preview"]["expires_at"]<=now]:
        del PENDING[i]


# A complete, explicit command prepares the same guarded preview even when the
# configured language model produces prose instead of a structured proposal.
_REBUILD_PART = r"`?([a-z0-9][a-z0-9_-]{0,47})`?"
_REBUILD_REQUEST = re.compile(
    rf"(?:تونل )?{_REBUILD_PART} (?:رو |را )?بین {_REBUILD_PART} و {_REBUILD_PART} "
    r"(?:(?:رو|را) )?با تنظیمات فعلی بازسازی کن[.!؟]?"
)
_REBUILD_NORMALIZE = str.maketrans({
    "ي": "ی", "ك": "ک", "–": "-", "—": "-", "‑": "-", "\u200c": "",
    **dict.fromkeys("\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069", ""),
})


def explicit_rebuild(message):
    match = _REBUILD_REQUEST.fullmatch(" ".join(message.translate(_REBUILD_NORMALIZE).split()))
    if match is None:
        return None
    ident, a, b = match.groups()
    return {"operation":"tunnel.rebuild","parameters":{"id":ident,"node_a":a,"node_b":b}}


def chat(p, binding, row, key, body):
    ai.require(set(body)=={"message","history"})
    ai.require(type(body["history"]) is list and len(body["history"])<=8, "invalid_history")
    message = safe(body["message"], 1600)
    ai.require(key not in message,"sensitive_chat_content")
    history = []
    for item in body["history"]:
        ai.require(type(item) is dict and set(item)=={"role","content"} and item["role"] in ("user","assistant"),
                   "invalid_history")
        content = safe(item["content"],1200)
        ai.require(key not in content,"sensitive_chat_content")
        history.append({"role":item["role"],"content":content})
    aliases, servers, pin, allowed, status = current(p)
    explicit = explicit_rebuild(message)
    if explicit is not None:
        action = valid_action(explicit,aliases,allowed)
        parameters,private = tunnel_ops.prepare(p,action,servers)
        preview = publish(binding,row,pin,{"operation":action["operation"],"parameters":parameters},private)
        return {"reply":"پیش‌نمایش آماده است. برای اجرا، دکمهٔ «تأیید و بازسازی» را بزن.","proposal":preview}
    instructions = (
        "You are AvaMesh's admin assistant. Reply in the user's language. Use the provided read-only status; "
        "never ask for tokens, passwords, URLs or IPs. Always return a JSON object with both reply (string) and proposal. "
        "Set proposal to null unless the user explicitly asks for a supported change; otherwise include exactly operation and parameters. Ask about ambiguous IDs. "
        "Do not claim a change was executed; only a human can confirm. Allowed operations: "
        + json.dumps({op:OP_FIELDS[op] for op in OPS})
        + ". For tunnel.create transport use one of " + ", ".join(sorted(ai.TRANSPORTS))
        + ". For 'حذف و دوباره ساختن' or 'recreate with the same config', prefer tunnel.rebuild, "
          "not a delete followed by another action. Rebuild uses the saved pair, not new values. "
          "For permanent delete, propose tunnel.delete only on an explicit delete request with two named endpoints. "
          "Never chain a delete and create, guess a second node, or claim a result from a preview. "
          "Mesh changes are not enabled through chat; private Outbound links are handled in the composer separately. Inventory: "
        + json.dumps(status)
    )
    out = completion(key,row["model"],[{"role":"system","content":instructions},*history,{"role":"user","content":message}],
                     base_url=row["base_url"],api_mode=row["api_mode"])
    ai.require(set(out)<={"reply","proposal"} and "reply" in out,"invalid_provider_response",502)
    reply = safe(out["reply"],2400)
    ai.require(key not in reply,"sensitive_chat_content")
    if out.get("proposal") is None:
        return {"reply":reply}
    action = valid_action(out["proposal"],aliases,allowed)
    # Do not let the provider introduce secrets in identifiers shown in preview.
    for value in action["parameters"].values():
        if isinstance(value,str):
            safe(value,64)
            ai.require(key not in value,"sensitive_chat_content")
    if action["operation"] in tunnel_ops.OPERATIONS:
        parameters,private = tunnel_ops.prepare(p,action,servers)
        preview = publish(binding,row,pin,{"operation":action["operation"],"parameters":parameters},private)
    else:
        preview = publish(binding,row,pin,action)
    return {"reply":reply,"proposal":preview}


def publish(binding,row,pin,action,private=None):
    preview = {"id":secrets.token_hex(16),"operation":action["operation"],"parameters":action["parameters"],
               "expires_at":int(time.time())+TTL}
    with LOCK:
        prune()
        ai.require(len(PENDING)<64 and sum(x["binding"]==binding for x in PENDING.values())<8,
                   "too_many_proposals",429)
        PENDING[preview["id"]]={"binding":binding,"pin":pin,"encrypted":row["encrypted"],"model":row["model"],
                               "preview":preview,"private":private,"base_url":row["base_url"],"api_mode":row["api_mode"]}
    return preview


def conditional(p, h, binding, body, apply):
    ident = body.get("id")
    ai.require(set(body)=={"id"} and type(ident) is str and bool(re.fullmatch("[a-f0-9]{32}",ident)))
    with LOCK:
        prune()
        pending = PENDING.get(ident)
        ai.require(pending and pending["binding"]==binding, "proposal_not_found",404)
        if not apply:
            ai.require(not pending.get("running"),"execution_busy",409)
            del PENDING[ident]
            return {"ok":True}
    ai.require(ai._EXEC_LOCK.acquire(blocking=False), "execution_busy",409)
    claimed = retryable = False
    try:
        with LOCK:
            ai.require(pending is PENDING.get(ident) and pending["preview"]["expires_at"]>time.time(),"proposal_not_found",404)
            pending["running"] = claimed = True
        ai.require(h.secure_web_admin(h.role()),"web_admin_required",403)
        row = config(p,binding[0])
        ai.require(row and all(row[k]==pending[k] for k in ("encrypted","model","base_url","api_mode")),"assistant_settings_changed",409)
        aliases,servers,pin,allowed,_ = current(p)
        ai.require(pin==pending["pin"],"assistant_inventory_changed",409)
        if pending["preview"]["operation"]=="xray.outbound.import" and pending["private"] is not None:
            from panel_assistant_outbound import apply as apply_outbound
            try:
                apply_outbound(p,binding[0],pending["private"],pending["preview"]["parameters"])
                return {"state":"applied"}
            except ai.Invalid:
                raise
            except Exception:
                return {"state":"needs_verification"}
        if pending["preview"]["operation"] in tunnel_ops.OPERATIONS:
            ai.require(type(pending["private"]) is dict,"tunnel_preview_changed",409)
            try:
                tunnel_ops.apply(p,pending["preview"],pending["private"],aliases)
                return {"state":"applied"}
            except tunnel_ops.PreviewBusy:
                retryable = True
                raise
            except ai.Invalid:
                raise
            except Exception:
                return {"state":"needs_verification"}
        action = valid_action({k:pending["preview"][k] for k in ("operation","parameters")},aliases,allowed)
        try:
            ai.run_action(p,action,servers,aliases,allowed)
        except ai.Invalid:
            raise
        except Exception:
            return {"state":"needs_verification"}
        return {"state":"applied"}
    finally:
        # Keep the original deadline and session binding only if no network
        # operation could have started. An unknown outcome is never retried.
        if claimed:
            with LOCK:
                if PENDING.get(ident) is pending:
                    if retryable and pending["preview"]["expires_at"]>time.time():
                        pending.pop("running",None)
                    else:
                        del PENDING[ident]
        ai._EXEC_LOCK.release()


def handle(h,p,route,post):
    h.close_connection = True
    if not SLOTS.acquire(blocking=False):
        return h.send(503,{"error":"assistant_busy"})
    try:
        body = {}
        if post:
            h.connection.settimeout(5)
            limit = {PREFIX+"/chat": 52000, PREFIX+"/outbound": 20000}.get(route,4096)
            body = ai.bounded_json(h.headers,h.rfile,limit=limit)
        ai.require(h.path==route and not h.headers.get_all("Authorization") and h.secure_web_admin(h.role()),
                   "web_admin_required",403)
        ai.require(not post or h.same_origin_https(),"same_origin_required",403)
        owner = h.session()["name"]
        token = SimpleCookie(h.headers.get("Cookie",""))["tunnelmgr_session"].value
        binding = (owner,sha256(token.encode()).hexdigest())
        step = route[len(PREFIX):]
        if step=="/models":
            LIMIT(("model_catalog",owner),8)
        else:
            LIMIT(("owner",owner),30)
        if step=="/settings":
            return h.send(200,settings(p,owner,body) if post else info(config(p,owner)))
        if step=="/history":
            before = None
            if post:
                before = body.get("before")
                ai.require(set(body)=={"before"} and type(before) is int and 0<before<2**63,
                           "invalid_history_cursor")
            result = history_page(p,owner,before)
            if not post:
                result["settings"] = info(config(p,owner))
            return h.send(200,result)
        ai.require(post and step in ("/models","/test","/chat","/apply","/cancel","/outbound"),"route_not_found",404)
        if step=="/models":
            return h.send(200,discover_models(p,owner,body))
        if step in ("/apply","/cancel"):
            return h.send(200,conditional(p,h,binding,body,step=="/apply"))
        row = config(p,owner)
        ai.require(row,"assistant_not_configured",409)
        if step=="/outbound":
            from panel_assistant_outbound import prepare
            parameters,private = prepare(body)
            _,_,pin,_,_ = current(p)
            action = {"operation":"xray.outbound.import","parameters":parameters}
            return h.send(200,{"proposal":publish(binding,row,pin,action,private)})
        key = source_key(p,row)
        if step=="/test":
            ai.require(not body)
            completion(key,row["model"],[{"role":"user","content":
                'Connectivity test only. Return a JSON object with reply "ok" and proposal null.'}],
                       base_url=row["base_url"],api_mode=row["api_mode"],budget=600)
            return h.send(200,{"ok":True})
        result = chat(p,binding,row,key,body)
        return h.send(200,remember_chat(p,owner,row,body["message"],result))
    except ai.Invalid as e:
        return h.send(e.status,{"error":e.code})
    except (OSError, ValueError, TypeError, KeyError, sqlite3.Error):
        return h.send(503,{"error":"assistant_unavailable"})
    except Exception:
        return h.send(503,{"error":"assistant_unavailable"})
    finally:
        SLOTS.release()
