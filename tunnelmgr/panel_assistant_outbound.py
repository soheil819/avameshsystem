"""Private, explicitly confirmed Outbound import outside model conversation."""
import ipaddress

import ai_access
from xray_profiles import parse_link


def prepare(body):
    """Return (safe preview parameters, private parsed profile).

    The caller stores the second value solely in its bounded, session-owned
    pending approval map, never in the browser response or provider messages.
    This does no network I/O; DNS and mutation happen only after confirmation.
    """
    ai_access.require(type(body) is dict and set(body) in ({"id", "link"}, {"id", "link", "server_id"}))
    ai_access.require(body.get("server_id","local") == "local", "outbound_remote_unsupported", 409)
    ident, link = body["id"], body["link"]
    ai_access.require(type(ident) is str and ai_access.ID.fullmatch(ident), "invalid_outbound_id")
    ai_access.require(type(link) is str and 0 < len(link) <= 16384 and link.isprintable(),
                      "invalid_outbound_link")
    try:
        private = parse_link(ident, link)
    except (ValueError, TypeError, RecursionError):
        raise ai_access.Invalid(400, "invalid_outbound_link") from None
    private["label"] = ident  # Never persist arbitrary URL fragments in public metadata.
    host, port = private["address"], private["port"]
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None
    if literal is not None:
        ai_access.require(ai_access.public_outbound_ip(literal), "public_outbound_target_required")
    tls = private["outbound"]["streamSettings"].get("tlsSettings", {})
    ai_access.require(not tls.get("allowInsecure"), "outbound_tls_verification_required")
    params = {"id": ident, "target": ai_access.target_key(host, port), "protocol": private["protocol"]}
    if "server_id" in body:
        params["server_id"] = "local"
    return params, private


def apply(panel, owner, private, preview):
    """Apply just the previously confirmed private profile with the panel lock."""
    ident = private["id"]
    approved = ai_access.target_key(private["address"], private["port"])
    expected = {"id": ident, "target": approved, "protocol": private["protocol"]}
    if "server_id" in preview:
        expected["server_id"] = "local"
    ai_access.require(preview == expected,
                      "outbound_preview_changed", 409)
    profile = ai_access.prepare_import_profile(private, [approved])
    with panel.PROXY_LOCK:
        with panel.db() as conn:
            existing = conn.execute("SELECT 1 FROM proxy_lines WHERE id=?", (ident,)).fetchone()
        ai_access.require(not existing, "outbound_already_exists", 409)
        result = panel.import_ai_proxy_line(profile, owner)
    if not isinstance(result, dict) or result.get("ok") is not True:
        raise RuntimeError("Xray did not confirm Outbound import")
    return None
