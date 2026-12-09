"""Server-only PasarGuard credential and read-only connection check."""
from contextlib import contextmanager
from datetime import datetime, timezone
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import ssl
import stat
import tempfile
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


class CredentialStorageError(RuntimeError):
    pass


def _validate_key(key):
    if not isinstance(key, str) or not re.fullmatch(r"[!-~]{16,512}", key):
        raise ValueError("Invalid API key format")
    return key


class CredentialStore:
    """Separate from installed code and SQLite backups; never stores plaintext."""
    def __init__(self, state_dir, name="pasarguard-private"):
        self.root = Path(state_dir) / name
        self.blob = self.root / "credential.enc"
        self.wrapping_key = self.root / "wrapping.key"

    def _directory(self, create=False):
        if create:
            try:
                self.root.mkdir(mode=0o700)
            except FileExistsError:
                pass
            else:
                self._sync_dir(self.root.parent)
        info = self.root.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise OSError("Unsafe credential directory")

    def _read(self, path, limit):
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
            info = os.fstat(stream.fileno())
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()
                    or stat.S_IMODE(info.st_mode) != 0o600 or not 0 < info.st_size <= limit):
                raise OSError("Unsafe credential file")
            data = stream.read(limit + 1)
            if not 0 < len(data) <= limit:
                raise OSError("Invalid credential file")
            return data

    @staticmethod
    def _sync_dir(path):
        fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)

    def _write(self, path, data, *, replace):
        fd, name = tempfile.mkstemp(prefix=".new-", dir=self.root)
        temp = Path(name)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            if replace:
                os.replace(temp, path)
            else:
                os.link(temp, path, follow_symlinks=False)
            self._sync_dir(self.root)
        finally:
            temp.unlink(missing_ok=True)

    def wrapping_cipher(self, create=False):
        from cryptography.fernet import Fernet
        try:
            key = self._read(self.wrapping_key, 64)
        except FileNotFoundError:
            if not create:
                raise
            # Never create a new wrapping key over an existing credential.
            try:
                self.blob.lstat()
            except FileNotFoundError:
                pass
            else:
                raise OSError("Credential needs its original wrapping key") from None
            try:
                self._write(self.wrapping_key, Fernet.generate_key(), replace=False)
            except FileExistsError:
                pass
            key = self._read(self.wrapping_key, 64)
        return Fernet(key)

    def load(self):
        try:
            self._directory()
            blob = self._read(self.blob, 4096)
        except FileNotFoundError:
            return None
        data = json.loads(self.wrapping_cipher().decrypt(blob))
        if not isinstance(data, dict) or set(data) != {"v", "panel_url", "api_key"} or data["v"] != 1:
            raise ValueError("Invalid stored credential")
        return _panel_origin(data["panel_url"]), _validate_key(data["api_key"])

    def save(self, origin, key):
        self._directory(create=True)
        blob = self.wrapping_cipher(create=True).encrypt(json.dumps(
            {"v": 1, "panel_url": origin, "api_key": key}, separators=(",", ":")).encode())
        self._write(self.blob, blob, replace=True)

    def clear(self):
        try:
            self._directory()
            self.blob.unlink()
        except FileNotFoundError:
            return
        self._sync_dir(self.root)


class PasarGuardCredential:
    def __init__(self, state_dir):
        self._lock = Lock()
        self._store = CredentialStore(state_dir)
        self._key = None
        self._origin = None
        self._connection = "not_configured"
        self._checked_at = None
        self._generation = 0
        self._sync_revision = 0
        self._probe_pending = False
        try:
            restored = self._store.load()
        except Exception:
            # Decryption/permissions failure must not crash the panel or expose secrets.
            self._connection = "storage_error"
        else:
            if restored is not None:
                self._origin, self._key = restored
                self._connection = "unchecked"

    def _status(self):
        return {"configured": self._key is not None, "panel_url": self._origin,
                "connection": self._connection, "checked_at": self._checked_at}

    def status(self):
        with self._lock:
            return self._status()

    def current_connection(self):
        with self._lock:
            return self._origin, self._key

    def sync_connection(self):
        with self._lock:
            return self._origin, self._key, self._sync_revision

    @contextmanager
    def guard_sync_connection(self, expected):
        # Serialize only local writes, never network calls, with clearing/rotating the key.
        with self._lock:
            yield expected == (self._origin, self._key, self._sync_revision)

    def update(self, payload):
        if not isinstance(payload, dict):
            raise ValueError("Invalid credential request")
        with self._lock:
            if payload == {"action": "clear"}:
                try:
                    self._store.clear()
                except Exception:
                    raise CredentialStorageError("Could not clear saved credential") from None
                self._key = self._origin = self._checked_at = None
                self._connection = "not_configured"
                self._generation += 1
                self._sync_revision += 1
                self._probe_pending = False
                return self._status()
            setting = set(payload) == {"action", "key", "panel_url"} and payload["action"] == "set"
            if setting:
                key = _validate_key(payload["key"])
                origin = _panel_origin(payload["panel_url"])
            elif payload == {"action": "check"} and self._key is not None:
                if self._probe_pending:
                    return {**self._status(), "connection": "checking"}
                origin, key = self._origin, self._key
            else:
                raise ValueError("Invalid credential request")
            self._generation += 1
            generation = self._generation
            self._probe_pending = True
        result = _probe(origin, key)
        with self._lock:
            if self._generation != generation:
                return self._status()
            self._probe_pending = False
            if setting:
                if result != "connected":
                    # Do not replace the existing credential with an invalid or unverified key.
                    return {**self._status(), "save_error": result}
                try:
                    self._store.save(origin, key)
                except Exception:
                    raise CredentialStorageError("Could not persist credential") from None
                self._origin, self._key = origin, key
                self._sync_revision += 1
            self._connection = result
            self._checked_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
            return self._status()
