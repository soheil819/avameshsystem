"""Telegram Mini App authentication helpers.

The Mini App is intentionally separate from the main panel UI.  Telegram's
signed init data is verified server-side before a normal avaTUN session is
issued, so the Mini App can reuse the existing permission checks and API.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import pathlib
import re
import time
import urllib.parse


def config_path():
    return pathlib.Path(os.environ.get("AVATUN_TELEGRAM_CONFIG", "/etc/avatun/telegram.json"))


def load_config(path=None):
    path = pathlib.Path(path or config_path())
    data = json.loads(path.read_text())
    if not isinstance(data, dict) or not isinstance(data.get("bot_token"), str) or not data["bot_token"]:
        raise ValueError("Telegram bot configuration is incomplete")
    return data


def verify_init_data(init_data, bot_token, now=None, max_age=86400):
    """Return Telegram init-data fields after authenticating the signature."""
    if not isinstance(init_data, str) or len(init_data.encode("utf-8")) > 8192:
        raise ValueError("Telegram init data is invalid")
    fields = urllib.parse.parse_qs(init_data, keep_blank_values=True, strict_parsing=True)
    hashes = fields.pop("hash", [])
    if len(hashes) != 1 or not re.fullmatch(r"[a-fA-F0-9]{64}", hashes[0]):
        raise ValueError("Telegram init data signature is missing or invalid")
    supplied = hashes[0]
    pairs = []
    for key, values in fields.items():
        if len(values) != 1:
            raise ValueError("Telegram init data contains duplicate fields")
        pairs.append((key, values[0]))
    check = "\n".join(f"{key}={value}" for key, value in sorted(pairs))
    secret = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    expected = hmac.new(secret, check.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(supplied, expected):
        raise ValueError("Telegram init data signature is invalid")
    try:
        auth_date = int(fields.get("auth_date", [""])[0])
        user_values = fields.get("user", ["{}"])
        user = json.loads(user_values[0])
        user_id = int(user["id"])
    except (ValueError, TypeError, KeyError, json.JSONDecodeError) as error:
        raise ValueError("Telegram init data user is invalid") from error
    now = int(time.time() if now is None else now)
    if auth_date > now + 60 or now - auth_date > max_age:
        raise ValueError("Telegram init data has expired")
    if user_id <= 0:
        raise ValueError("Telegram user ID is invalid")
    return {"user": user, "user_id": user_id, "auth_date": auth_date}


def allowed_role(config, user_id):
    """Map the configured Telegram allow-list to the panel role."""
    try:
        user_id = int(user_id)
    except (TypeError, ValueError):
        return None
    def configured_ids(key):
        entries = config.get(key, [])
        if not isinstance(entries, list):
            raise ValueError("Telegram access configuration is invalid")
        return {int(value) for value in entries if re.fullmatch(r"[0-9]{1,16}", str(value)) and 0 < int(value) < 2**53}
    admins, viewers = configured_ids("admins"), configured_ids("viewers")
    if user_id in admins:
        return "admin"
    if user_id in viewers:
        return "viewer"
    if not admins and not viewers and str(config.get("chat_id", "")).isdigit() and int(config["chat_id"]) == user_id:
        return "viewer"
    return None


SERVICE_ROOT = "/api/v1/telegram/ava-service"
SERVICE_SETTINGS = "/api/v1/settings/telegram/ava-service"
SERVICE_MAX_AGE = 30 * 60
SERVICE_FIELDS = ("directory_ids", "billing_ids")
DIRECTORIES = {
    "/directory/pasarguard/users": ("pasarguard", "users"),
    "/directory/pasarguard/admins": ("pasarguard", "admins"),
    "/directory/mmd/users": ("mmd", "users"),
}
BILLING_ROUTES = {"/billing/pasarguard": "pasarguard", "/billing/mmd": "mmd"}
BILLING_ACTIONS = {
    "pasarguard": frozenset(("billing_receipt", "billing_accept", "billing_reject")),
    "mmd": frozenset(("receipt", "approve", "reject", "confirm_manual")),
}
REJECT_ACTIONS = frozenset(("reject", "billing_reject"))
RECEIPT_ACTIONS = frozenset(("receipt", "billing_receipt"))
_DIRECTORY_FIELDS = ("state", "total", "synced_at", "stale", "next_offset")
_USER_FIELDS = ("id", "username", "status", "operator", "used_bytes", "limit_bytes", "total_bytes", "expires_at", "last_activity")
_ADMIN_FIELDS = ("id", "username", "status")
_MMD_FIELDS = ("id", "name", "enabled", "revoked", "used_bytes", "quota_bytes", "expiry_ms")
_INVOICE_FIELDS = ("id", "username", "days", "gb", "total_toman", "charge_toman", "status", "receipt", "rejection_reason", "review_reason")
_STATUS_FIELDS = ("status", "ok")


class ServiceError(ValueError):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def service_config_path():
    return config_path().with_name("telegram-miniapp-service.json")


def service_grants(payload):
    """Validate an explicit grant record. Empty/null/nonstandard never gives rights."""
    if type(payload) is not dict or set(payload) != set(SERVICE_FIELDS):
        raise ValueError("Invalid Telegram service access list")
    result = {}
    for key in SERVICE_FIELDS:
        ids = payload[key]
        if (type(ids) is not list or len(ids) > 100 or
                any(type(value) is not int or not 1 <= value < 2**53 for value in ids)
                or len(set(ids)) != len(ids)):
            raise ValueError("Invalid Telegram service identity list")
        result[key] = sorted(ids)
    return result


def load_service_grants(path=None):
    """Fail closed for absent, malformed, writable or symlinked grant files."""
    import stat
    path = pathlib.Path(path or service_config_path())
    empty = {key: [] for key in SERVICE_FIELDS}
    try:
        # Open once and validate the same object being read.
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), "rb") as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
                return empty
            body = stream.read(4097)
            if len(body) > 4096:
                return empty
        return service_grants(json.loads(body))
    except (OSError, ValueError, TypeError):
        return empty


def validate_service_grant_membership(config, payload):
    grants = service_grants(payload)
    if any(allowed_role(config, user_id) not in ("admin", "viewer") for user_id in grants["directory_ids"]):
        raise ValueError("Directory access requires an existing Telegram admin or viewer")
    if any(allowed_role(config, user_id) != "admin" for user_id in grants["billing_ids"]):
        raise ValueError("Billing access requires an existing Telegram admin")
    return grants


def service_token_binding(config):
    return hashlib.sha256(config["bot_token"].encode("utf-8")).hexdigest()


def service_entitlements(config, grants, session, role, now=None):
    """Revalidate both grants and bot identity on every sensitive request."""
    denied = {"directory": False, "billing": False}
    if not session or role not in ("admin", "viewer"):
        return denied
    user_id = session.get("telegram_id")
    stamp = session.get("telegram_auth_date")
    binding = session.get("telegram_service_binding")
    if (type(user_id) is not int or type(stamp) is not int or not isinstance(binding, str)
            or session.get("telegram_role") != role):
        return denied
    now = int(time.time() if now is None else now)
    if not now - SERVICE_MAX_AGE <= stamp <= now + 60:
        return denied
    if not hmac.compare_digest(binding, service_token_binding(config)) or allowed_role(config, user_id) != role:
        return denied
    try:
        grants = service_grants(grants)
    except ValueError:
        return denied
    billing = role == "admin" and user_id in grants["billing_ids"]
    return {"directory": billing or user_id in grants["directory_ids"], "billing": billing}


def _only_fields(payload, fields):
    if not isinstance(payload, dict):
        raise ServiceError(503, "اطلاعات سرویس موقتاً در دسترس نیست.")
    return {key: payload[key] for key in fields if key in payload}


def _project_rows(payload, key, fields):
    values = payload.get(key) if isinstance(payload, dict) else None
    if not isinstance(values, list):
        raise ServiceError(503, "اطلاعات سرویس موقتاً در دسترس نیست.")
    return [_only_fields(row, fields) for row in values]


def _directory_query(provider, kind, query):
    if len(query) > 100:
        raise ServiceError(400, "درخواست فهرست معتبر نیست.")
    try:
        values = urllib.parse.parse_qs(query, keep_blank_values=True, strict_parsing=True, max_num_fields=3)
    except ValueError:
        raise ServiceError(400, "درخواست فهرست معتبر نیست.") from None
    allowed = {"offset", "sort", "direction"} if (provider, kind) == ("pasarguard", "users") else {"offset"}
    if set(values) - allowed or any(len(value) != 1 for value in values.values()):
        raise ServiceError(400, "درخواست فهرست معتبر نیست.")
    offset = values.get("offset", ["0"])[0]
    sort = values.get("sort", ["username"])[0]
    direction = values.get("direction", ["asc"])[0]
    limit = 99999 if provider == "mmd" else 999999
    if (not re.fullmatch(r"[0-9]{1,6}", offset) or int(offset) > limit
            or sort not in ("username", "expire", "usage", "status") or direction not in ("asc", "desc")):
        raise ServiceError(400, "درخواست فهرست معتبر نیست.")
    return int(offset), sort, direction


def service_directory(provider, kind, query, subscriptions, mmd_provider):
    offset, sort, direction = _directory_query(provider, kind, query)
    if provider == "mmd":
        payload = mmd_provider.status(offset)
        return {**_only_fields(payload, ("configured", "checked_at", "next_offset")),
                "stale": bool(payload.get("sync_problem")),
                "users": _project_rows(payload, "users", _MMD_FIELDS)}
    payload = subscriptions.directory(kind, offset, sort, direction)
    return {**_only_fields(payload, _DIRECTORY_FIELDS),
            "items": _project_rows(payload, "items", _USER_FIELDS if kind == "users" else _ADMIN_FIELDS)}


def service_billing_portal(provider, subscriptions, mmd_billing):
    # The outer API checks the separate, fresh billing grant before getting here.
    payload = (mmd_billing.portal(None) if provider == "mmd" else subscriptions.billing.portal(None))
    rows = _project_rows(payload, "requests", (*_INVOICE_FIELDS, "manual_plan"))
    for row in rows:
        plan = row.pop("manual_plan", None)
        if provider == "mmd" and isinstance(plan, dict):
            row["manual_plan"] = _only_fields(plan, ("expiry_after_ms", "quota_after_bytes"))
    return {"requests": rows}


def validate_billing_operation(provider, payload):
    action = payload.get("action") if isinstance(payload, dict) else None
    ident = payload.get("id") if isinstance(payload, dict) else None
    if (not isinstance(action, str) or action not in BILLING_ACTIONS.get(provider, ())
            or not isinstance(ident, str) or not re.fullmatch(r"[A-Za-z0-9_-]{32}", ident)):
        raise ServiceError(400, "عملیات تمدید معتبر نیست.")
    keys = {"action", "id", "reason"} if action in REJECT_ACTIONS else {"action", "id"}
    if set(payload) != keys:
        raise ServiceError(400, "عملیات تمدید معتبر نیست.")
    if action in REJECT_ACTIONS:
        reason = payload["reason"]
        if (not isinstance(reason, str) or not 1 <= len(reason.strip()) <= 500
                or any(not value.isprintable() and value not in "\n\u200c\u200d" for value in reason)):
            raise ServiceError(400, "دلیل رد معتبر لازم است.")
    return action


def service_billing_action(provider, payload, actor, subscriptions, mmd_billing):
    action = validate_billing_operation(provider, payload)
    # None deliberately selects the current central owner's house account.
    # No operation accepts an external owner, provider selection, scope or credential.
    if provider == "mmd":
        decision = mmd_billing.manage(None, payload)
    else:
        decision = subscriptions.billing.manage(None, f"telegram:{actor}", payload)
    return _only_fields(decision, ("image",) if action in RECEIPT_ACTIONS else _STATUS_FIELDS)
