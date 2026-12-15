#!/usr/bin/env python3
"""Exercise private Outbound preparation and the confirmed apply handoff."""
import sys
import threading
import unittest
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))
import ai_access
import panel_assistant_outbound as assistant


class Outbound(unittest.TestCase):
    def setUp(self):
        self.body = {"id": "staged-profile", "link":
                     "trojan://synthetic-private@example.invalid:443?security=tls#synthetic-private"}

    def test_fresh_installer_copies_all_assistant_modules(self):
        installer = (Path(__file__).resolve().parents[1] / "scripts/install-preview.sh").read_text()
        for module in ("ai_access", "panel_assistant", "panel_assistant_outbound"):
            self.assertIn(f'"$ROOT/tunnelmgr/{module}.py"', installer)

    def test_preview_has_only_public_fields_and_does_not_resolve(self):
        with patch.object(ai_access, "pinned_outbound_ip") as lookup:
            preview, private = assistant.prepare(self.body)
        lookup.assert_not_called()
        self.assertEqual(preview, {"id": "staged-profile", "target": "example.invalid:443", "protocol": "trojan"})
        self.assertNotIn("synthetic-private", repr(preview))
        self.assertEqual(private["label"], "staged-profile")

    def test_rejects_bad_profile_without_echo(self):
        for link in ("https://synthetic-private@example.invalid:443",
                     "trojan://synthetic-private@127.0.0.1:443?security=tls",
                     "trojan://synthetic-private@example.invalid:443?security=tls&allowInsecure=true"):
            with self.subTest(link=link), self.assertRaises(ai_access.Invalid) as result:
                assistant.prepare({**self.body, "link": link})
            self.assertNotIn("synthetic-private", str(result.exception))

    def test_apply_requires_matching_preview_and_pins_public_destination(self):
        preview, private = assistant.prepare(self.body)
        panel = Mock(PROXY_LOCK=threading.RLock())
        repository = Mock()
        repository.execute.return_value.fetchone.return_value = None

        @contextmanager
        def db():
            yield repository

        panel.db = db
        panel.import_ai_proxy_line.return_value = {"ok": True}
        with patch.object(ai_access, "pinned_outbound_ip", return_value="8.8.4.4") as lookup:
            with self.assertRaises(ai_access.Invalid):
                assistant.apply(panel, "admin-owner", private, {**preview, "id": "different"})
            lookup.assert_not_called()
            self.assertIsNone(assistant.apply(panel, "admin-owner", private, preview))
            lookup.assert_called_once_with("example.invalid", 443)
        profile, owner = panel.import_ai_proxy_line.call_args.args
        self.assertEqual(owner, "admin-owner")
        self.assertEqual(profile["outbound"]["settings"]["address"], "8.8.4.4")
        self.assertEqual(profile["outbound"]["streamSettings"]["tlsSettings"]["serverName"], "example.invalid")


if __name__ == "__main__":
    unittest.main(verbosity=2)
