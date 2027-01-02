"""Portable connector tests: no system keyring mutation or network access."""
import getpass
import importlib.util
import pathlib
import sys
import types
import unittest
from unittest.mock import Mock, patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("connector", ROOT / "web/assets/avamesh-mcp.py")
connector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(connector)
ORIGIN = "https://panel.example:8765"
TOKEN = "ava_ai_" + "1" * 24 + "." + "a" * 43


class ConnectorTests(unittest.TestCase):
    def test_explicit_native_backend_choice_and_origin_binding(self):
        for platform, path, cls in (
            ("linux", "keyring.backends.SecretService", "Keyring"),
            ("win32", "keyring.backends.Windows", "WinVaultKeyring"),
        ):
            with self.subTest(platform=platform):
                backend = types.ModuleType(path)
                factory = Mock()
                mock_store = factory.return_value
                mock_store.get_password.return_value = TOKEN
                setattr(backend, cls, factory)
                with patch.object(sys, "platform", platform), patch.dict(sys.modules, {path: backend}):
                    self.assertEqual(connector.credential(ORIGIN, TOKEN), TOKEN)
                    mock_store.set_password.assert_called_once_with(connector.SERVICE, ORIGIN, TOKEN)
                    mock_store.get_password.assert_called_once_with(connector.SERVICE, ORIGIN)
                    factory.assert_called_once_with()

    def test_mac_keeps_existing_service_and_https_origin(self):
        with patch.object(sys, "platform", "darwin"), patch.object(connector, "mac_keychain", return_value=TOKEN) as mac:
            self.assertEqual(connector.credential(ORIGIN), TOKEN)
            mac.assert_called_once_with(ORIGIN, None)

    def test_missing_and_locked_store_fail_without_plaintext_fallback(self):
        for platform, message in (("linux", "Secret Service"), ("win32", "Credential Manager")):
            with patch.object(sys, "platform", platform), patch.object(connector, "platform_backend", side_effect=RuntimeError(TOKEN)):
                with self.assertRaisesRegex(ValueError, message) as error:
                    connector.credential(ORIGIN, TOKEN)
                self.assertNotIn(TOKEN, str(error.exception))
            with patch.object(sys, "platform", platform), patch.object(connector, "platform_backend") as backend:
                backend.return_value.get_password.return_value = None
                with self.assertRaisesRegex(ValueError, "No valid AvaMesh token"):
                    connector.credential(ORIGIN)
        with patch.object(sys, "platform", "other"), patch.object(connector, "platform_backend") as backend:
            with self.assertRaisesRegex(ValueError, "no supported"):
                connector.credential(ORIGIN, TOKEN)
            backend.assert_not_called()

    def test_invalid_origin_and_unsafe_input_fail_before_storage(self):
        with patch.object(connector, "platform_backend") as backend:
            with self.assertRaises(ValueError):
                connector.credential("http://panel.example", TOKEN)
            with self.assertRaises(ValueError):
                connector.credential(ORIGIN, "not-valid")
            backend.assert_not_called()
        def would_echo(prompt):
            import warnings
            warnings.warn("Password input may be echoed.", getpass.GetPassWarning)
            self.fail("echo fallback must not execute")
        with patch.object(sys.stdin, "isatty", return_value=True), patch("builtins.input", return_value=ORIGIN), \
                patch.object(getpass, "getpass", side_effect=would_echo), patch.object(connector, "credential") as store:
            with self.assertRaisesRegex(ValueError, "cannot hide"):
                connector.configure()
            store.assert_not_called()

    def test_connector_only_writes_proposals_not_actions(self):
        with patch.object(connector.urllib.request, "build_opener") as client:
            response = client.return_value.open.return_value.__enter__.return_value
            response.headers.get_content_type.return_value = "application/json"
            response.read.return_value = b'{}'
            connector.api(ORIGIN, TOKEN, "/api/v1/ai/plans", {"operation": "tunnel.create"})
            request = client.return_value.open.call_args.args[0]
            self.assertEqual(request.method, "POST")
            self.assertTrue(request.full_url.endswith("/api/v1/ai/plans"))
            with self.assertRaisesRegex(ValueError, "Unsupported API path"):
                connector.api(ORIGIN, TOKEN, "/api/v1/ai/actions", {})
            with self.assertRaisesRegex(ValueError, "Unsupported write"):
                connector.api(ORIGIN, TOKEN, "/api/v1/ai/topology", {})


if __name__ == "__main__":
    unittest.main()
