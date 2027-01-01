"""Least-privilege AvaMesh tokens. Proposals are inert; explicitly granted execution is separate."""
import hashlib
import hmac
import ipaddress
import json
import re
import secrets
import socket
import sqlite3
import threading
import time
from urllib.parse import urlsplit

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
    "xray.outbound.import": "id link",
}
FORWARD_GRANTS = ("haproxy.forward.set", "haproxy.forward.delete")
_EXEC_LOCK = threading.Lock()
TRANSPORTS = frozenset("ipip gre gretap geneve vxlan sit-6to4 sit-isatap gre-fou ipip-fou sit-fou l2tpv3 ipsec-ikev2 ipsec-esp-udp esp backhaul pango wireguard openvpn".split())
TUNNEL_GRANTS = tuple("tunnel.create:" + transport for transport in sorted(TRANSPORTS))
OUTBOUND_IMPORT = "xray.outbound.import"
OUTBOUND_GRANTS = ("xray.outbound.set", "xray.outbound.delete", OUTBOUND_IMPORT)
ISSUABLE = (*TUNNEL_GRANTS, *FORWARD_GRANTS, *OUTBOUND_GRANTS)


def action_allowed(grants, op, params):
    if op != "tunnel.create":
        return op in grants
    kind = params["transport"]
    # Preserve the exact capabilities of tokens issued by the previous build.
    return ("tunnel.create:" + kind in grants
            or ("tunnel.create" in grants and kind in ("ipip", "gre")))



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
    if "execute" not in {row[1] for row in conn.execute("PRAGMA table_info(ai_access_tokens)")}:
        conn.execute("ALTER TABLE ai_access_tokens ADD COLUMN execute TEXT NOT NULL DEFAULT '[]'")
    if "outbound_refs" not in {row[1] for row in conn.execute("PRAGMA table_info(ai_access_tokens)")}:
        conn.execute("ALTER TABLE ai_access_tokens ADD COLUMN outbound_refs TEXT NOT NULL DEFAULT '{}'")
    if "outbound_targets" not in {row[1] for row in conn.execute("PRAGMA table_info(ai_access_tokens)")}:
        conn.execute("ALTER TABLE ai_access_tokens ADD COLUMN outbound_targets TEXT NOT NULL DEFAULT '[]'")
    conn.execute("""CREATE TABLE IF NOT EXISTS ai_access_actions (
        token_id TEXT NOT NULL, request_id TEXT NOT NULL, request_hash TEXT NOT NULL,
        operation TEXT NOT NULL, state TEXT NOT NULL, started INTEGER NOT NULL,
        PRIMARY KEY(token_id,request_id))""")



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
            "can_plan": bool(row["plan"]), "execute": json.loads(row["execute"]),
            "outbound_refs": sorted(json.loads(row["outbound_refs"])),
            "outbound_targets": json.loads(row["outbound_targets"]), "expires_at": row["expires"]}


def public_outbound_ip(value):
    addr = ipaddress.ip_address(value)
    if not (addr.is_global and not addr.is_multicast and not addr.is_reserved):
        return False
    if addr.version == 6:
        return (addr in ipaddress.IPv6Network("2000::/3") and addr.scope_id is None
                and not (addr.ipv4_mapped or addr.sixtofour or addr.teredo))
    return True


def target_key(host, port):
    return f"[{host}]:{port}" if ":" in host else f"{host}:{port}"


def approved_targets(values):
    from xray_profiles import _safe_host
    require(type(values) is list and len(values) <= 16, "invalid_outbound_targets")
    targets = []
    for value in values:
        require(type(value) is str and 1 <= len(value) <= 260 and value.isascii()
                and not any(c.isspace() or c in '/?#@%\\' for c in value), "invalid_outbound_targets")
        try:
            parts = urlsplit("//" + value)
            normalized = _safe_host(parts.hostname)
            port = parts.port
            require(port and parts.netloc == value and not parts.path, "invalid_outbound_targets")
            try:
                addr = ipaddress.ip_address(normalized)
            except ValueError:
                addr = None
            require(addr is None or public_outbound_ip(addr), "public_outbound_target_required")
        except Invalid:
            raise
        except (ValueError, TypeError):
            raise Invalid(400, "invalid_outbound_targets") from None
        targets.append(target_key(normalized, port))
    require(len(targets) == len(set(targets)), "duplicate_outbound_targets")
    return sorted(targets)


def pinned_outbound_ip(host, port):
    # Only approved hostnames reach resolution. Pin the destination in Xray's
    # dial address so it cannot later resolve to a private/rebound address.
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        try:
            answers = socket.getaddrinfo(host + ".", port, type=socket.SOCK_STREAM)
            addresses = [ipaddress.ip_address(item[4][0]) for item in answers]
        except (OSError, ValueError, IndexError):
            raise Invalid(409, "outbound_dns_unavailable") from None
        require(addresses and all(public_outbound_ip(a) for a in addresses),
                "public_outbound_target_required", 409)
        address = addresses[0]
    require(public_outbound_ip(address), "public_outbound_target_required", 409)
    return str(address)


def prepare_import(ident, link, targets):
    from xray_profiles import parse_link
    try:
        line = parse_link(ident, link)
    except (ValueError, TypeError, UnicodeError, RecursionError):
        raise Invalid(400, "invalid_outbound_link") from None
    return prepare_import_profile(line, targets)


def prepare_import_profile(line, targets):
    host, port = line["address"], line["port"]
    require(target_key(host, port) in targets, "outbound_target_out_of_scope", 403)
    stream = line["outbound"]["streamSettings"]
    tls = stream.get("tlsSettings")
    require(not (tls and tls.get("allowInsecure")), "outbound_tls_verification_required")
    dial_address = pinned_outbound_ip(host, port)
    if dial_address != host:
        # Continue verifying/routing the original virtual host, not the pinned IP.
        if tls is not None:
            tls.setdefault("serverName", host)
        if "wsSettings" in stream:
            stream["wsSettings"].setdefault("headers", {}).setdefault("Host", host)
        for option in ("httpupgradeSettings", "xhttpSettings"):
            if option in stream:
                stream[option].setdefault("host", host)
        if "grpcSettings" in stream:
            stream["grpcSettings"].setdefault("authority", host)
    line["outbound"]["settings"]["address"] = dial_address
    line["label"] = line["id"]  # User-controlled fragments may contain secrets.
    return line


def outbound_catalog(conn):
    from xray_profiles import management_only
    candidates = []
    for row in conn.execute("SELECT id,metadata FROM proxy_lines ORDER BY id"):
        if not ID.fullmatch(row["id"]):
            continue
        try:
            meta = json.loads(row["metadata"])
            if isinstance(meta, dict) and "ai_owner" not in meta and meta.get("id") == row["id"] and not management_only(meta):
                candidates.append(row["id"])
        except (ValueError, TypeError):
            continue
    return candidates


def outbound_profile(panel, ref):
    from xray_profiles import management_only
    try:
        source = panel.proxy_line(ref)
    except (OSError, RuntimeError, ValueError, KeyError):
        raise Invalid(409, "outbound_source_unavailable") from None
    require(source.get("id") == ref and "ai_owner" not in source
            and isinstance(source.get("outbound"), dict) and not management_only(source), "outbound_source_unavailable", 409)
    return source


def outbound_pin(source):
    # Digests are private and bind grants to the exact approved profile/version.
    return digest(json.dumps(source, sort_keys=True, separators=(",", ":")))


def issue(conn, owner, body, registry, now, panel=None):
    required = {"label", "nodes", "can_plan", "hours"}
    require(required <= set(body) <= required | {"execute", "outbound_refs", "outbound_targets"})
    grant = body.get("execute", [])
    require(type(grant) is list and len(grant) <= len(ISSUABLE) + 1
            and all(type(op) is str and op in (*ISSUABLE, "tunnel.create") for op in grant)
            and len(set(grant)) == len(grant), "invalid_operation_permissions")
    label, hours = body["label"], body["hours"]
    require(type(label) is str and 0 < len(label.strip()) <= 60 and label.isprintable())
    require(type(hours) is int and 1 <= hours <= 168 and type(body["can_plan"]) is bool)
    scope = nodes(body["nodes"])
    require(set(scope) <= set(registry), "node_not_registered")
    refs = body.get("outbound_refs", [])
    require(type(refs) is list and len(refs) <= 32
            and all(type(ref) is str and ID.fullmatch(ref) for ref in refs)
            and len(refs) == len(set(refs)), "invalid_outbound_refs")
    require(not set(grant) & set(OUTBOUND_GRANTS) or "local" in scope, "outbound_requires_core")
    require(bool(refs) == ("xray.outbound.set" in grant), "outbound_source_selection_required")
    targets = approved_targets(body.get("outbound_targets", []))
    require(bool(targets) == (OUTBOUND_IMPORT in grant), "outbound_target_selection_required")
    pins = {ref: outbound_pin(outbound_profile(panel, ref)) for ref in refs}
    conn.execute("DELETE FROM ai_access_proposals WHERE expires<=?", (now,))
    conn.execute("DELETE FROM ai_access_tokens WHERE expires<=?", (now,))
    require(conn.execute("SELECT COUNT(*) FROM ai_access_tokens").fetchone()[0] < 12, "token_limit", 409)
    ident = secrets.token_hex(12)
    secret = f"ava_ai_{ident}.{secrets.token_urlsafe(32)}"
    expires = now + hours * 3600
    conn.execute("INSERT INTO ai_access_tokens(id,digest,owner,label,binding,plan,expires,execute,outbound_refs,outbound_targets) VALUES (?,?,?,?,?,?,?,?,?,?)", (
        ident, digest(secret), owner, label.strip(), json.dumps({n: registry[n] for n in scope}), body["can_plan"], expires,
        json.dumps(grant), json.dumps(pins), json.dumps(targets)))
    return {"id": ident, "token": secret, "expires_at": expires}


def authorize(conn, auth, registry, now):
    match = TOKEN.fullmatch(auth[7:]) if auth.startswith("Bearer ") and len(auth) < 90 else None
    require(match, "invalid_token", 401)
    row = conn.execute("SELECT t.* FROM ai_access_tokens t JOIN accounts a ON t.owner=a.name "
                       "WHERE t.id=? AND t.expires>? AND a.role='admin'", (match[1], now)).fetchone()
    require(hmac.compare_digest(digest(auth[7:]), row["digest"] if row else "0" * 64) and row,
            "invalid_token", 401)
    actor = public(row)
    actor["owner"] = row["owner"]
    actor["source_pins"] = json.loads(row["outbound_refs"])
    actor["nodes"] = [nid for nid, pin in json.loads(row["binding"]).items() if registry.get(nid) == pin]
    require(actor["nodes"], "invalid_token", 401)
    return actor


def revoke(conn, ident):
    require(bool(HEX.fullmatch(ident)))
    conn.execute("DELETE FROM ai_access_tokens WHERE id=?", (ident,))
    conn.execute("DELETE FROM ai_access_proposals WHERE token_id=?", (ident,))


def validate(body, allowed, registry, *, allow_import=False):
    require(set(body) == {"operation", "parameters"})
    op, params = body["operation"], body["parameters"]
    require(type(op) is str and op in OPS and type(params) is dict and set(params) == set(OPS[op].split()))
    require(op != OUTBOUND_IMPORT or allow_import, "outbound_link_not_allowed_in_plan", 400)
    targets = set()
    for key, value in params.items():
        if key == "link" and op == OUTBOUND_IMPORT:
            require(type(value) is str and 1 <= len(value) <= 16384 and value.isprintable(), "invalid_outbound_link")
        elif key == "nodes":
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


def bounded_json(headers, stream, *, limit=4096):
    lengths = headers.get_all("Content-Length", [])
    require(not headers.get_all("Transfer-Encoding") and len(lengths) == 1
            and re.fullmatch(r"[0-9]{1,5}", lengths[0]), "invalid_framing")
    size = int(lengths[0])
    require(1 <= size <= limit and headers.get_content_type() == "application/json", "bounded_json_required")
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


def ipv4(host):
    try:
        addr = ipaddress.IPv4Address(host)
    except (ValueError, TypeError):
        raise Invalid(409, "registered_ipv4_required") from None
    require(not (addr.is_loopback or addr.is_unspecified or addr.is_multicast or
                 addr.is_link_local or addr.is_reserved), "registered_ipv4_required", 409)
    return str(addr)


def inventory(panel):
    servers = {row["id"]: row for row in panel.server_rows() if row["id"] != "local"}
    aliases = {"local": "controller"}
    for nid, row in servers.items():
        fields = ("id", "host", "user", "identity", "proxy_server_id", "proxy_line_id", "proxy_host", "proxy_port")
        aliases[nid] = hashlib.sha256(json.dumps([row.get(k) for k in fields], separators=(",", ":")).encode()).hexdigest()
    return aliases, servers


def create_tunnel(p, ident, params, servers, aliases):
    a, b = params["node_a"], params["node_b"]
    kind = params["transport"]
    require(kind in TRANSPORTS, "unsupported_transport")
    require(a in servers and b in servers, "registered_endpoints_required", 409)
    require(len(ident) <= (48 if kind in ("backhaul", "pango") else 41), "tunnel_id_too_long")
    ha, hb = ipv4(servers[a].get("host")), ipv4(servers[b].get("host"))
    require(ha != hb, "distinct_registered_addresses_required", 409)
    expected = {a: servers[a], b: servers[b]}
    require(inventory(p)[0] == aliases, "inventory_changed", 409)
    request = {"id": ident, "action": "create", "server_a": a, "server_b": b}
    if kind == "pango":
        result = p.create_pango_pair({**request, "host_a": ha, "host_b": hb,
                                    "pango_type": "tun", "pango_transport": "tcp"}, expected_servers=expected)
    elif kind == "backhaul":
        result = p.create_backhaul_pair({"id": ident, "servers": [a, b], "configs": {
            a: {"mode": "client", "carrier": "tun"},
            b: {"mode": "server", "carrier": "tun"},
        }}, expected_servers=expected, provision_token=True)
    elif kind in ("wireguard", "openvpn"):
        with p.NATIVE_PAIR_LOCK:
            snapshots = [p.allocation_snapshot(sid, expected, include_network_profiles=True) for sid in (a, b)]
            interface, local, peer = p.allocate_pair_resources(snapshots, prefix="vp")
            ports = set(range(22000, 22128))
            for sid in ((a, b) if kind == "wireguard" else (b,)):
                ports &= p.available_udp_ports(sid, sorted(ports), expected)
                if not ports:
                    raise RuntimeError("No UDP listener port available")
            data = {**request, "host_a": ha, "host_b": hb, "inner_local": local, "inner_peer": peer,
                    "interface": interface, "peer_interface": interface, "port": min(ports), "mtu": 1400}
            fn = p.create_wireguard_pair if kind == "wireguard" else p.create_openvpn_pair
            result = fn(data, expected_servers=expected)
    else:
        common = {"id": ident, "transport": kind, "mtu": 1400}
        if kind in ("gre", "gretap", "gre-fou"):
            common["key"] = secrets.randbelow(2**32-1) + 1
        if kind.endswith("-fou"):
            common["fou_port"] = 5555
        cfg_a = {**common, "mode": "client", "outer_local": ha, "outer_peer": hb}
        cfg_b = {**common, "mode": "server", "outer_local": hb, "outer_peer": ha}
        if kind in ("ipsec-ikev2", "ipsec-esp-udp"):
            cfg_a["role"], cfg_b["role"] = "client", "server"
        if kind == "esp":
            spi_a = 256 + secrets.randbelow(2**32-256)
            spi_b = 256 + ((spi_a-256+1+secrets.randbelow(2**32-257)) % (2**32-256))
            enc_a, auth_a, enc_b, auth_b = (secrets.token_hex(32) for _ in range(4))
            cfg_a.update(spi=spi_a, peer_spi=spi_b, enc_key=enc_a, auth_key=auth_a,
                         peer_enc_key=enc_b, peer_auth_key=auth_b)
            cfg_b.update(spi=spi_b, peer_spi=spi_a, enc_key=enc_b, auth_key=auth_b,
                         peer_enc_key=enc_a, peer_auth_key=auth_a)
        result = p.create_native_pair({**request, "transport": kind, "config_a": cfg_a, "config_b": cfg_b},
                                      expected_servers=expected, allocate_sit_fou=(kind == "sit-fou"))
    if not isinstance(result, dict) or result.get("ok", True) is not True or result.get("id") != ident:
        raise RuntimeError("mutation did not confirm")


def run_outbound(p, op, params, actor):
    ident = params["id"]
    # Resolve only after checking the token scope; do not hold the shared
    # Xray lock across DNS, or delay an administrator's local operations.
    line = prepare_import(ident, params["link"], actor["outbound_targets"]) if op == OUTBOUND_IMPORT else None
    with p.PROXY_LOCK:
        with p.db() as c:
            existing = c.execute("SELECT metadata FROM proxy_lines WHERE id=?", (ident,)).fetchone()
        if op == OUTBOUND_IMPORT:
            require(not existing, "outbound_already_exists", 409)
            result = p.import_ai_proxy_line(line, actor["owner"])
        elif op == "xray.outbound.set":
            ref = params["outbound_ref"]
            pin = actor["source_pins"].get(ref)
            require(pin is not None, "outbound_source_out_of_scope", 403)
            require(not existing, "outbound_already_exists", 409)
            source = outbound_profile(p, ref)
            require(hmac.compare_digest(pin, outbound_pin(source)), "outbound_source_changed", 409)
            result = p.create_ai_proxy_line(ident, source, actor["owner"])
        else:
            require(existing and json.loads(existing["metadata"]).get("ai_owner") == actor["owner"],
                    "managed_outbound_not_found", 404)
            require(not any(s.get("proxy_line_id") == ident for s in p.server_rows())
                    and not any(f.get("line_id") == ident for f in p.proxy_forward_rows()),
                    "outbound_in_use", 409)
            result = p.delete_proxy_line(ident)
        if not isinstance(result, dict) or result.get("ok") is not True:
            raise RuntimeError("Xray did not confirm the operation")


def run_action(p, action, servers, aliases, allowed, actor=None):
    op, params = action["operation"], action["parameters"]
    ident = params["id"]
    if op == "tunnel.create":
        create_tunnel(p, ident, params, servers, aliases)
    elif op in OUTBOUND_GRANTS:
        run_outbound(p, op, params, actor)
    elif op.startswith("haproxy.forward."):
        node = params["node"]
        with p.FORWARD_LOCK:
            require(inventory(p)[0] == aliases, "inventory_changed", 409)
            view = p.routed_mesh_status_snapshot(trigger_stale_refresh=False)
            require(view.get("stale") is False, "fresh_mesh_status_required", 409)
            mesh = p.mesh_address_nodes(view["status"])
            require(node in mesh, "mesh_address_required", 409)
            listener = ipaddress.IPv4Address(mesh[node]["mesh_ip"])
            subnet = ipaddress.IPv4Network("10.252.0.0/16")
            require(listener in subnet, "mesh_address_required", 409)
            current = p.forward_rows()
            existing = next((row for row in current if row["id"] == ident), None)
            rules = [row for row in current if row.get("server_id","local") == node]
            if op == "haproxy.forward.delete":
                require(existing and existing.get("server_id","local") == node
                        and existing.get("listen_ip") == str(listener) and existing["listen_port"] >= 1024
                        and existing.get("backends"), "scoped_forward_not_found", 404)
                for backend in existing["backends"]:
                    target = backend.get("node_id")
                    require(backend.get("target_type") == "mesh" and target in allowed and target in mesh
                            and backend.get("address") == mesh[target]["mesh_ip"]
                            and ipaddress.IPv4Address(backend["address"]) in subnet, "forward_out_of_scope", 403)
                p.apply_forward_set(node, [r for r in rules if r["id"] != ident], strict_rule_ids=[],
                                    expected_server=servers.get(node))
                with p.db() as c:
                    c.execute("DELETE FROM port_forwards WHERE id=?", (ident,))
                return
            target = params["target_node"]
            require(target in mesh and target != node and params["listen_port"] >= 1024, "invalid_mesh_forward", 409)
            backend = ipaddress.IPv4Address(mesh[target]["mesh_ip"])
            require(backend in subnet and listener != backend, "mesh_address_required", 409)
            data = {"id": ident, "listen_ip": str(listener), "listen_port": params["listen_port"],
                    "backend_port": params["target_port"], "backends": [{"target_type": "mesh", "node_id": target,
                    "address": mesh[target]["mesh_ip"]}]}
            require(existing is None, "forward_already_exists", 409)
            config = p.normalize_forward(data, node)
            p.apply_forward_set(node, rules + [config], strict_rule_ids=[ident], expected_server=servers.get(node))
            with p.db() as c:
                c.execute("INSERT INTO port_forwards(id,config) VALUES(?,?)", (ident, json.dumps(config)))


def execute(p, credential, body):
    require(set(body) == {"request_id", "operation", "parameters"})
    request_id = body["request_id"]
    require(type(request_id) is str and HEX.fullmatch(request_id), "invalid_request_id")
    aliases, servers = inventory(p)
    now = int(time.time())
    with p.db() as c:
        c.execute("BEGIN IMMEDIATE")
        actor = authorize(c, credential, aliases, now)
        action = validate({key: body[key] for key in ("operation", "parameters")}, actor["nodes"], aliases,
                          allow_import=True)
        op = action["operation"]
        require(action_allowed(actor["execute"], op, action["parameters"]), "execution_scope_required", 403)
        serialized = json.dumps(action, sort_keys=True, separators=(",", ":"))
        # The import link may contain credentials. Key the fingerprint with
        # this request's bearer, which is never stored as plaintext.
        fingerprint = (hmac.new(credential.encode("ascii"), serialized.encode("ascii"), hashlib.sha256).hexdigest()
                       if op == OUTBOUND_IMPORT else digest(serialized))
        prior = c.execute("SELECT state,request_hash FROM ai_access_actions WHERE token_id=? AND request_id=?",
                          (actor["id"], request_id)).fetchone()
        if prior:
            require(prior["request_hash"] == fingerprint, "request_id_conflict", 409)
            return {"request_id": request_id, "operation": op, "state": prior["state"]}
        c.execute("DELETE FROM ai_access_actions WHERE started<?", (now - 30*86400,))
        count = c.execute("SELECT COUNT(*) FROM ai_access_actions WHERE token_id=?", (actor["id"],)).fetchone()[0]
        require(count < 30, "execution_limit", 429)
        c.execute("INSERT INTO ai_access_actions VALUES (?,?,?,?,?,?)",
                  (actor["id"], request_id, fingerprint, op, "running", now))
    rejection = None
    try:
        run_action(p, action, servers, aliases, actor["nodes"], actor)
        state = "applied"
    except Invalid as error:
        state, rejection = "rejected", error
    except Exception:
        # A network or process failure may come after side effects. Do not retry
        # the same action automatically and do not return exception details.
        state = "needs_verification"
    with p.db() as c:
        c.execute("UPDATE ai_access_actions SET state=? WHERE token_id=? AND request_id=?",
                  (state, actor["id"], request_id))
    if rejection:
        raise rejection
    return {"request_id": request_id, "operation": op, "state": state}


def approve_mcp_tunnel(p, ident, owner):
    # This entry point is called only after same-origin HTTPS web-admin auth.
    # The request carries no mutable action fields: approve the stored proposal.
    aliases, servers = inventory(p)
    now = int(time.time())
    with p.db() as c:
        c.execute("BEGIN IMMEDIATE")
        row = c.execute(
            "SELECT p.*, t.binding FROM ai_access_proposals p "
            "JOIN ai_access_tokens t ON t.id=p.token_id JOIN accounts a ON a.name=t.owner "
            "WHERE p.id=? AND t.owner=? AND p.expires>? AND t.expires>? "
            "AND t.plan=1 AND a.role='admin'", (ident, owner, now, now)).fetchone()
        require(row, "plan_not_found", 404)
        stored = json.loads(row["body"])
        require(stored.get("operation") == "tunnel.create", "approval_not_supported", 409)
        allowed = visible_nodes(aliases, row["binding"])
        action = validate({key: stored[key] for key in ("operation", "parameters")}, allowed, aliases)
        require(set(action["nodes"]) <= set(servers), "registered_endpoints_required", 409)
        token_id = row["token_id"]
        # Keep the approval separate from bearer request IDs so a client
        # cannot reserve or collide with the web approval's execution record.
        request_id = "web:" + ident
        prior = c.execute("SELECT state FROM ai_access_actions WHERE token_id=? AND request_id=?",
                          (token_id, request_id)).fetchone()
        if prior:
            return {"id": ident, "state": prior["state"]}
        fingerprint = digest(json.dumps(action, sort_keys=True, separators=(",", ":")))
        c.execute("INSERT INTO ai_access_actions VALUES (?,?,?,?,?,?)",
                  (token_id, request_id, fingerprint, "tunnel.create", "running", now))
    rejection = None
    try:
        run_action(p, action, servers, aliases, allowed)
        state = "applied"
    except Invalid as error:
        state, rejection = "rejected", error
    except Exception:
        state = "needs_verification"
    with p.db() as c:
        c.execute("UPDATE ai_access_actions SET state=? WHERE token_id=? AND request_id=?",
                  (state, token_id, request_id))
    if rejection:
        raise rejection
    return {"id": ident, "state": state}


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
    admin = route.startswith("/api/v1/admin/ai/") or route == "/ai-integrations"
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
            body = bounded_json(h.headers, h.rfile, limit=20000 if route == "/api/v1/ai/actions" else 4096)
        aliases, servers = inventory(p)
        now = int(time.time())
        if admin:
            require(not h.headers.get_all("Authorization") and h.secure_web_admin(h.role()), "web_admin_required", 403)
            require(not post or h.same_origin_https(), "same_origin_required", 403)
            if not post and route == "/ai-integrations":
                h.send_response(302)
                h.send_header("Location", "/#mcp")
                h.send_header("Cache-Control", "no-store")
                h.send_header("Content-Length", "0")
                h.send_hsts()
                h.end_headers()
                return
            if route == "/api/v1/admin/ai/tokens":
                if not post:
                    with p.db() as c:
                        items = [public(r) for r in c.execute("SELECT * FROM ai_access_tokens WHERE expires>? ORDER BY expires", (now,))]
                        outbound_refs = outbound_catalog(c)
                    return h.send(200, {"items": items, "nodes": sorted(aliases), "execute": ISSUABLE,
                                        "outbound_refs": outbound_refs})
                with p.PROXY_LOCK, p.db() as c:
                    c.execute("BEGIN IMMEDIATE")
                    answer = issue(c, h.session()["name"], body, aliases, now, p)
                return h.send(201, answer)
            if route == "/api/v1/admin/ai/proposals" and not post:
                with p.db() as c:
                    candidates = c.execute("SELECT p.*, t.binding, t.owner, ac.state AS approval_state FROM ai_access_proposals p "
                                           "JOIN ai_access_tokens t ON t.id=p.token_id JOIN accounts a ON a.name=t.owner "
                                           "LEFT JOIN ai_access_actions ac ON ac.token_id=p.token_id "
                                           "AND ac.request_id='web:' || p.id "
                                           "WHERE p.expires>? AND t.expires>? AND a.role='admin' ORDER BY p.expires DESC LIMIT 100",
                                           (now, now))
                    items = []
                    for row in candidates:
                        proposal = describe(row)
                        if set(proposal["nodes"]) <= set(visible_nodes(aliases, row["binding"])):
                            proposal["can_approve"] = (row["owner"] == h.session()["name"]
                                                       and proposal["operation"] == "tunnel.create"
                                                       and set(proposal["nodes"]) <= set(servers)
                                                       and row["approval_state"] is None)
                            if row["approval_state"]:
                                proposal["state"] = row["approval_state"]
                            items.append(proposal)
                return h.send(200, {"items": items})
            match = re.fullmatch(r"/api/v1/admin/ai/proposals/([a-f0-9]{24})/approve", route)
            if post and match:
                require(not body, "expected_empty_object")
                require(_EXEC_LOCK.acquire(blocking=False), "execution_busy", 409)
                try:
                    result = approve_mcp_tunnel(p, match[1], h.session()["name"])
                finally:
                    _EXEC_LOCK.release()
                return h.send(200 if result["state"] == "applied" else 409, result)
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
            outbounds, managed = [], []
            if "local" in actor["nodes"]:
                with p.db() as c:
                    for row in c.execute("SELECT id,metadata FROM proxy_lines ORDER BY id"):
                        outbounds.append({"id": row["id"]})
                        if ("xray.outbound.delete" in actor["execute"]
                                and json.loads(row["metadata"]).get("ai_owner") == actor["owner"]):
                            managed.append(row["id"])
            view = scoped_snapshot(actor["nodes"], status, tunnels,
                p.routed_mesh_status_snapshot(trigger_stale_refresh=False), p.forward_rows(), outbounds)
            if "local" in actor["nodes"] and set(actor["execute"]) & set(OUTBOUND_GRANTS):
                view["outbound_permissions"] = {
                    "source_refs": sorted(actor["source_pins"]),
                    "managed_ids": managed,
                }
                if OUTBOUND_IMPORT in actor["execute"]:
                    view["outbound_permissions"]["can_import"] = True
            return h.send(200, view)
        if post and route == "/api/v1/ai/actions":
            require(bool(actor["execute"]), "execution_scope_required", 403)
            require(_EXEC_LOCK.acquire(blocking=False), "execution_busy", 409)
            try:
                result = execute(p, authorization[0], body)
            finally:
                _EXEC_LOCK.release()
            return h.send(200 if result["state"] == "applied" else 409, result)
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
                row = c.execute("SELECT p.*, ac.state AS approval_state FROM ai_access_proposals p "
                                "LEFT JOIN ai_access_actions ac ON ac.token_id=p.token_id "
                                "AND ac.request_id='web:' || p.id "
                                "WHERE p.id=? AND p.token_id=? AND p.expires>?",
                                (match[1], actor["id"], now)).fetchone()
            require(bool(row), "plan_not_found", 404)
            answer = describe(row)
            if row["approval_state"]:
                answer["state"] = row["approval_state"]
            require(set(answer["nodes"]) <= set(actor["nodes"]), "plan_not_found", 404)
            return h.send(200, answer)
        raise Invalid(404, "route_not_found")
    except Invalid as error:
        return h.send(error.status, {"error": error.code})
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error):
        return h.send(503, {"error": "ai_api_unavailable"})
