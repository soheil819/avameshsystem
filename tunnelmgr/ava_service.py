"""Runtime-only credential and read-only PasarGuard connection check."""
from datetime import datetime, timezone
import http.client
import ipaddress
import json
import re
import socket
import ssl
from threading import Lock
from urllib.parse import urlsplit


def _panel_origin(value):
    if (not isinstance(value, str) or not 1 <= len(value) <= 300
            or not re.fullmatch(r"[!-~]+", value) or any(c in value for c in "?#\\@")):
        raise ValueError("Invalid panel address")
    url = urlsplit(value)
    host = url.hostname or ""
    if (url.scheme != "https" or not re.fullmatch(
            r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}", host)
            or url.path.rstrip("/") not in ("", "/dashboard")):
        raise ValueError("Invalid panel address")
    port = url.port if url.port is not None else 443
    if not 1 <= port <= 65535:
        raise ValueError("Invalid panel address")
    return "https://" + host + (f":{port}" if port != 443 else "")


def _public_address(host, port):
    # Connect to the checked numeric address; do not resolve again when dialing.
    entries = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP)
    addresses = []
    for family, _, _, _, sockaddr in entries:
        address = ipaddress.ip_address(sockaddr[0])
        if (not address.is_global or address.is_multicast or address.is_reserved
                or getattr(address, "ipv4_mapped", None) is not None):
            raise ValueError("Panel address is not public")
        addresses.append((family, sockaddr))
    if not addresses:
        raise OSError("No panel address")
    return min(addresses, key=lambda pair: pair[0] != socket.AF_INET)


class _PinnedHttps(http.client.HTTPSConnection):
    def connect(self):
        family, address = _public_address(self.host, self.port)
        sock = socket.socket(family, socket.SOCK_STREAM, socket.IPPROTO_TCP)
        sock.settimeout(self.timeout)
        try:
            sock.connect(address)
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
        except BaseException:
            sock.close()
            raise


def _probe(origin, key):
    url = urlsplit(origin)
    try:
        conn = _PinnedHttps(url.hostname, port=url.port or 443,
                            timeout=5, context=ssl.create_default_context())
        try:
            # Single read-only request; never follow redirects or expose response bodies.
            conn.request("GET", "/api/admin", headers={"X-Api-Key": key, "Accept": "application/json"})
            response = conn.getresponse()
            if response.status in (401, 403):
                return "denied"
            if response.status == 429:
                return "limited"
            if response.status != 200:
                return "unavailable"
            if response.getheader("Content-Type", "").split(";", 1)[0].strip().lower() != "application/json":
                return "unavailable"
            body = response.read(32769)
            if len(body) > 32768:
                return "unavailable"
            info = json.loads(body)
            return "connected" if isinstance(info, dict) and isinstance(info.get("username"), str) and info["username"] else "unavailable"
        finally:
            conn.close()
    except ssl.SSLError:
        return "tls_error"
    except (OSError, http.client.HTTPException, ValueError):
        return "unavailable"


class PasarGuardCredential:
    def __init__(self):
        self._lock = Lock()
        self._key = None
        self._origin = None
        self._connection = "not_configured"
        self._checked_at = None
        self._generation = 0

    def _status(self):
        return {"configured": self._key is not None, "panel_url": self._origin,
                "connection": self._connection, "checked_at": self._checked_at}

    def status(self):
        with self._lock:
            return self._status()

    def current_connection(self):
        with self._lock:
            return self._origin, self._key

    def current_key(self):
        """For future server-side API requests. Never serialize or log."""
        with self._lock:
            return self._key

    def update(self, payload):
        if not isinstance(payload, dict):
            raise ValueError("Invalid credential request")
        with self._lock:
            if payload == {"action": "clear"}:
                self._key = None
                self._origin = None
                self._connection = "not_configured"
                self._checked_at = None
                self._generation += 1
                return self._status()
            if set(payload) == {"action", "key", "panel_url"} and payload["action"] == "set":
                key = payload["key"]
                if not isinstance(key, str) or not re.fullmatch(r"[!-~]{16,512}", key):
                    raise ValueError("Invalid API key format")
                self._origin = _panel_origin(payload["panel_url"])
                self._key = key
            elif payload != {"action": "check"} or self._key is None:
                raise ValueError("Invalid credential request")
            elif self._connection == "checking":
                return self._status()
            self._generation += 1
            generation = self._generation
            origin, key = self._origin, self._key
            self._connection = "checking"
            self._checked_at = None
        result = _probe(origin, key)
        with self._lock:
            if self._generation == generation:
                self._connection = result
                self._checked_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
            return self._status()
