"""Least-privilege AvaMesh tokens. AI proposals never execute network changes."""
import hashlib
import hmac
import json
import re
import secrets
import sqlite3
import threading
import time

ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}")
HEX = re.compile(r"[a-f0-9]{24}")
TOKEN = re.compile(r"ava_ai_([a-f0-9]{24})\.([A-Za-z0-9_-]{43})")
OPS = {
    "tunnel.create": "id node_a node_b transport",
    "tunnel.delete": "id node_a node_b",
    "haproxy.forward.set": "id node target_node listen_port target_port",
    "haproxy.forward.delete": "id node",
    "mesh.setup": "nodes",
    "mesh.reconcile": "nodes",
    "xray.outbound.set": "id outbound_ref",
    "xray.outbound.delete": "id",
}
TRANSPORTS = frozenset("ipip gre gretap geneve vxlan sit-6to4 sit-isatap gre-fou ipip-fou sit-fou l2tpv3 ipsec-ikev2 ipsec-esp-udp esp backhaul pango wireguard openvpn".split())


class Invalid(ValueError):
    def __init__(self, status, code):
        super().__init__(code)
        self.status, self.code = status, code


def migrate(conn):
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_access_tokens (
        id TEXT PRIMARY KEY, digest TEXT NOT NULL, owner TEXT NOT NULL, label TEXT NOT NULL,
        binding TEXT NOT NULL, plan INTEGER NOT NULL, expires INTEGER NOT NULL)""")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_access_proposals (
        id TEXT PRIMARY KEY, token_id TEXT NOT NULL, body TEXT NOT NULL, expires INTEGER NOT NULL)""")
    conn.execute("CREATE INDEX IF NOT EXISTS ai_access_proposals_token ON ai_access_proposals(token_id)")


def require(ok, code="invalid_request", status=400):
    if not ok:
        raise Invalid(status, code)


def nodes(value):
    require(type(value) is list and 1 <= len(value) <= 32)
    require(all(type(x) is str and ID.fullmatch(x) for x in value))
    require(len(value) == len(set(value)))
    return sorted(value)


def digest(value):
    return hashlib.sha256(value.encode("ascii")).hexdigest()


def public(row):
    return {"id": row["id"], "label": row["label"], "nodes": sorted(json.loads(row["binding"])),
            "can_plan": bool(row["plan"]), "expires_at": row["expires"]}


def issue(conn, owner, body, registry, now):
    require(set(body) == {"label", "nodes", "can_plan", "hours"})
    label, hours = body["label"], body["hours"]
    require(type(label) is str and 0 < len(label.strip()) <= 60 and label.isprintable())
    require(type(hours) is int and 1 <= hours <= 168 and type(body["can_plan"]) is bool)
    scope = nodes(body["nodes"])
    require(set(scope) <= set(registry), "node_not_registered")
    conn.execute("DELETE FROM ai_access_proposals WHERE expires<=?", (now,))
    conn.execute("DELETE FROM ai_access_tokens WHERE expires<=?", (now,))
    require(conn.execute("SELECT COUNT(*) FROM ai_access_tokens").fetchone()[0] < 12, "token_limit", 409)
    ident = secrets.token_hex(12)
    secret = f"ava_ai_{ident}.{secrets.token_urlsafe(32)}"
    expires = now + hours * 3600
    conn.execute("INSERT INTO ai_access_tokens VALUES (?,?,?,?,?,?,?)", (
        ident, digest(secret), owner, label.strip(), json.dumps({n: registry[n] for n in scope}), body["can_plan"], expires))
    return {"id": ident, "token": secret, "expires_at": expires}


def authorize(conn, auth, registry, now):
    match = TOKEN.fullmatch(auth[7:]) if auth.startswith("Bearer ") and len(auth) < 90 else None
    require(match, "invalid_token", 401)
    row = conn.execute("SELECT t.* FROM ai_access_tokens t JOIN accounts a ON t.owner=a.name "
                       "WHERE t.id=? AND t.expires>? AND a.role='admin'", (match[1], now)).fetchone()
    require(hmac.compare_digest(digest(auth[7:]), row["digest"] if row else "0" * 64) and row,
            "invalid_token", 401)
    actor = public(row)
    actor["nodes"] = [nid for nid, pin in json.loads(row["binding"]).items() if registry.get(nid) == pin]
    require(actor["nodes"], "invalid_token", 401)
    return actor


def revoke(conn, ident):
    require(bool(HEX.fullmatch(ident)))
    conn.execute("DELETE FROM ai_access_tokens WHERE id=?", (ident,))
    conn.execute("DELETE FROM ai_access_proposals WHERE token_id=?", (ident,))


def validate(body, allowed, registry):
    require(set(body) == {"operation", "parameters"})
    op, params = body["operation"], body["parameters"]
    require(type(op) is str and op in OPS and type(params) is dict and set(params) == set(OPS[op].split()))
    targets = set()
    for key, value in params.items():
        if key == "nodes":
            targets.update(nodes(value))
        elif key.endswith("_port"):
            require(type(value) is int and 1 <= value <= 65535)
        elif key == "transport":
            require(type(value) is str and value in TRANSPORTS, "unsupported_transport")
        else:
            require(type(value) is str and ID.fullmatch(value))
            if key in {"node", "target_node", "node_a", "node_b"}:
                targets.add(value)
    if op.startswith("tunnel."):
        require(params["node_a"] != params["node_b"], "choose_two_distinct_nodes")
    if op.startswith("xray."):
        targets.add("local")
    if op.startswith("mesh."):
        require(len(targets) >= 2 and targets == set(registry), "requires_current_mesh_roster", 409)
    require(bool(targets) and targets <= set(allowed) & set(registry), "node_out_of_scope", 403)
    return {"operation": op, "parameters": params, "nodes": sorted(targets)}


def describe(row):
    return {"id": row["id"], **json.loads(row["body"]), "expires_at": row["expires"], "state": "proposal_only"}


def submit(conn, actor, registry, body, now):
    require(actor["can_plan"], "proposal_scope_required", 403)
    proposal = json.dumps(validate(body, actor["nodes"], registry), sort_keys=True, separators=(",", ":"))
    conn.execute("DELETE FROM ai_access_proposals WHERE expires<=?", (now,))
    prior = conn.execute("SELECT * FROM ai_access_proposals WHERE token_id=?", (actor["id"],)).fetchall()
    for row in prior:
        if row["body"] == proposal:
            return describe(row)
    require(len(prior) < 30, "proposal_limit", 429)
    ident = secrets.token_hex(12)
    expires = min(now + 900, actor["expires_at"])
    conn.execute("INSERT INTO ai_access_proposals VALUES (?,?,?,?)", (ident, actor["id"], proposal, expires))
    return describe({"id": ident, "body": proposal, "expires": expires})


def rate_limits():
    lock = threading.Lock()
    counts = {}
    window = -1
    def check(key, maximum):
        nonlocal window
        minute = int(time.monotonic() // 60)
        with lock:
            if window != minute:
                counts.clear()
                window = minute
            n = counts.get(key, 0)
            require(n < maximum and (key in counts or len(counts) < 300), "rate_limit", 429)
            counts[key] = n + 1
    return check


def bounded_json(headers, stream):
    lengths = headers.get_all("Content-Length", [])
    require(not headers.get_all("Transfer-Encoding") and len(lengths) == 1
            and re.fullmatch(r"[0-9]{1,4}", lengths[0]), "invalid_framing")
    size = int(lengths[0])
    require(1 <= size <= 4096 and headers.get_content_type() == "application/json", "bounded_json_required")
    raw = stream.read(size)
    require(len(raw) == size, "incomplete_body")
    def unique(pairs):
        obj = {}
        for key, value in pairs:
            require(key not in obj, "duplicate_key")
            obj[key] = value
        return obj
    try:
        body = json.loads(raw, object_pairs_hook=unique)
    except (ValueError, RecursionError):
        raise Invalid(400, "invalid_json") from None
    require(type(body) is dict)
    return body


def visible_nodes(registry, stored):
    return sorted(n for n, pin in json.loads(stored).items() if registry.get(n) == pin)


def scoped_snapshot(allowed, status, tunnels, mesh, forwards, outbounds):
    allowed = set(allowed)
    return {
        "nodes": [{"id": n, "online": status.get(n) is True} for n in sorted(allowed)],
        "tunnels": [{"id": row["id"], "node": n, "transport": row["metadata"]["transport"]}
                    for n, row in tunnels if n in allowed and isinstance(row, dict)
                    and ID.fullmatch(str(row.get("id", ""))) and isinstance(row.get("metadata"), dict)
                    and isinstance(row["metadata"].get("transport"), str)
                    and row["metadata"]["transport"] in TRANSPORTS],
        "mesh": {"stale": mesh.get("stale") is not False,
                 "links": [{"a": edge["a"], "b": edge["b"], "active": edge.get("active") is True}
                           for edge in (mesh.get("status") or {}).get("links", [])
                           if edge.get("a") in allowed and edge.get("b") in allowed]},
        "forwards": [{"id": row["id"], "node": row.get("server_id","local"),
                      "listen_port": row.get("listen_port"), "enabled": row.get("enabled") is not False}
                     for row in forwards if row.get("server_id", "local") in allowed],
        "outbounds": [{"id": row["id"]} for row in outbounds] if "local" in allowed else [],
    }


_ADMIN_LIMITS = rate_limits()
_PUBLIC_LIMITS = rate_limits()
_ADMIN_SLOTS = threading.BoundedSemaphore(4)
_PUBLIC_SLOTS = threading.BoundedSemaphore(12)


def handle(handler, panel, route, post):
    admin = route.startswith("/api/v1/admin/ai/") or route in ("/ai-integrations", "/ai-integrations.js")
    slots, rate = (_ADMIN_SLOTS, _ADMIN_LIMITS) if admin else (_PUBLIC_SLOTS, _PUBLIC_LIMITS)
    if post:
        handler.close_connection = True
    if not slots.acquire(blocking=False):
        return handler.send(503, {"error": "ai_api_busy"})
    try:
        return _handle(handler, panel, route, post, rate, admin)
    finally:
        slots.release()


def _handle(handler, panel, route, post, rate, admin):
    """Separate the browser's admin cookie from the agent's scoped bearer."""
    h, p = handler, panel
    try:
        require("?" not in h.path and h.is_secure(), "https_required", 403)
        rate(("ip", h.client_address[0]), 60)
        rate(("total",), 240)
        # Consume only bounded JSON, with a read deadline, before a response.
        # Otherwise a rejected POST can reset TLS while the body is unread.
        if post:
            h.connection.settimeout(5)
            body = bounded_json(h.headers, h.rfile)
        aliases = {"local": "controller"}
        for row in p.server_rows():
            payload = [row.get(k) for k in ("id", "host", "user", "identity", "proxy_server_id", "proxy_line_id", "proxy_host", "proxy_port")]
            aliases[row["id"]] = hashlib.sha256(json.dumps(payload, separators=(",", ":")).encode()).hexdigest()
        now = int(time.time())
        if admin:
            require(not h.headers.get_all("Authorization") and h.ava_service_admin(h.role()), "web_admin_required", 403)
            require(not post or h.same_origin_ava(), "same_origin_required", 403)
            if not post and route in ("/ai-integrations", "/ai-integrations.js"):
                from pathlib import Path
                web = Path(p.__file__).resolve().parents[1] / "web"
                page = route == "/ai-integrations"
                content = (web / ("ai-integrations.html" if page else "ai-integrations.js")).read_bytes()
                h.send_response(200)
                h.send_header("Content-Type", "text/html; charset=utf-8" if page else "text/javascript; charset=utf-8")
                h.send_header("Cache-Control", "no-store")
                h.send_header("X-Content-Type-Options", "nosniff")
                h.send_header("Referrer-Policy", "no-referrer")
                h.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
                h.send_header("Content-Length", str(len(content)))
                h.send_hsts()
                h.end_headers()
                h.wfile.write(content)
                return
            if route == "/api/v1/admin/ai/tokens":
                if not post:
                    with p.db() as c:
                        items = [public(r) for r in c.execute("SELECT * FROM ai_access_tokens WHERE expires>? ORDER BY expires", (now,))]
                    return h.send(200, {"items": items, "nodes": sorted(aliases)})
                with p.db() as c:
                    c.execute("BEGIN IMMEDIATE")
                    answer = issue(c, h.session()["name"], body, aliases, now)
                return h.send(201, answer)
            if route == "/api/v1/admin/ai/proposals" and not post:
                with p.db() as c:
                    candidates = c.execute("SELECT p.*, t.binding FROM ai_access_proposals p "
                                           "JOIN ai_access_tokens t ON t.id=p.token_id JOIN accounts a ON a.name=t.owner "
                                           "WHERE p.expires>? AND t.expires>? AND a.role='admin' ORDER BY p.expires DESC LIMIT 100",
                                           (now, now))
                    items = []
                    for row in candidates:
                        proposal = describe(row)
                        if set(proposal["nodes"]) <= set(visible_nodes(aliases, row["binding"])):
                            items.append(proposal)
                return h.send(200, {"items": items})
            match = re.fullmatch(r"/api/v1/admin/ai/tokens/([a-f0-9]{24})/revoke", route)
            if post and match:
                require(not body, "expected_empty_object")
                with p.db() as c:
                    c.execute("BEGIN IMMEDIATE")
                    revoke(c, match[1])
                return h.send(200, {"ok": True})
            raise Invalid(404, "route_not_found")
        authorization = h.headers.get_all("Authorization", [])
        require(len(authorization) == 1 and not h.headers.get_all("Cookie"), "bearer_token_required", 401)
        with p.db() as c:
            actor = authorize(c, authorization[0], aliases, now)
        rate(("token", actor["id"]), 30)
        if not post and route == "/api/v1/ai/topology":
            with p.MONITOR_LOCK:
                statuses = [(row["id"], row.get("reachable"), tuple(row.get("tunnels", []))) for row in p.MONITOR_SERVERS]
            status = {sid: online for sid, online, _ in statuses}
            status["local"] = True
            tunnels = [(sid, x) for sid, _, group in statuses if sid != "local" for x in group]
            tunnels.extend(("local", x) for x in p.rows())
            with p.db() as c:
                outbounds = [dict(row) for row in c.execute("SELECT id FROM proxy_lines ORDER BY id")]
            return h.send(200, scoped_snapshot(actor["nodes"], status, tunnels,
                p.routed_mesh_status_snapshot(trigger_stale_refresh=False), p.forward_rows(), outbounds))
        if post and route == "/api/v1/ai/plans":
            with p.db() as c:
                c.execute("BEGIN IMMEDIATE")
                now = int(time.time())
                # Revalidate under the same transaction so revoke wins before an unstarted request.
                actor = authorize(c, authorization[0], aliases, now)
                answer = submit(c, actor, aliases, body, now)
            return h.send(202, answer)
        match = re.fullmatch(r"/api/v1/ai/plans/([a-f0-9]{24})", route)
        if not post and match:
            with p.db() as c:
                row = c.execute("SELECT * FROM ai_access_proposals WHERE id=? AND token_id=? AND expires>?",
                                (match[1], actor["id"], now)).fetchone()
            require(bool(row), "plan_not_found", 404)
            answer = describe(row)
            require(set(answer["nodes"]) <= set(actor["nodes"]), "plan_not_found", 404)
            return h.send(200, answer)
        raise Invalid(404, "route_not_found")
    except Invalid as error:
        return h.send(error.status, {"error": error.code})
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error):
        return h.send(503, {"error": "ai_api_unavailable"})
