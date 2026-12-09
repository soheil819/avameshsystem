"""Runtime-only credential for the Ava Service integration."""
import re
from threading import Lock


class PasarGuardCredential:
    def __init__(self):
        self._lock = Lock()
        self._key = None

    def configured(self):
        with self._lock:
            return self._key is not None

    def current_key(self):
        """For future server-side API requests. Never serialize or log."""
        with self._lock:
            return self._key

    def update(self, payload):
        if not isinstance(payload, dict):
            raise ValueError("Invalid credential request")
        if payload == {"action": "clear"}:
            key = None
        elif set(payload) == {"action", "key"} and payload["action"] == "set":
            key = payload["key"]
            if not isinstance(key, str) or not re.fullmatch(r"[!-~]{16,512}", key):
                raise ValueError("Invalid API key format")
        else:
            raise ValueError("Invalid credential request")
        with self._lock:
            self._key = key
            return {"configured": key is not None}
