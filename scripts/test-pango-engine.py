import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "tunnelmgr"))
import pango_engine


def base(**updates):
    config = {
        "id": "pango-test",
        "pango_type": "no-tun",
        "pango_transport": "wss",
        "mode": "client",
        "peer": "peer.example.net",
        "peer_port": 22443,
        "health_port": 19080,
        "pool": 8,
        "psk": "0123456789abcdef0123456789abcdef",
        "algorithm": "none",
        "l4_direction": "direct",
        "reach_mode": "cdnspoof",
        "cdn_domain": "tunnel.example.net",
        "sni_spoof_names": "allowed.example.org,www.example.com",
        "sni_spoof_ttl": 8,
        "sni_spoof_strict": True,
        "tls_fingerprint": "chrome",
        "ws_path": "/tunnel",
        "auto_tuning": False,
        "tuning_profile": "fast",
        "workers": 0,
        "stream_window": 16,
    }
    config.update(updates)
    return config


class PangoEngineTests(unittest.TestCase):
    def test_renders_cdn_spoof_and_no_host_sysctl_tuning_by_default(self):
        rendered = pango_engine.render_toml(base())
        self.assertIn('remote = "peer.example.net:22443"', rendered)
        self.assertIn('sni = "tunnel.example.net"', rendered)
        self.assertIn('ws_host = "tunnel.example.net"', rendered)
        self.assertIn('sni_spoof_names = "allowed.example.org,www.example.com"', rendered)
        self.assertIn('sni_spoof_ttl = 8', rendered)
        self.assertIn('sni_spoof_strict = true', rendered)
        self.assertIn('auto_tuning = false', rendered)
        self.assertIn('stream_window = 16', rendered)

    def test_cdn_client_uses_edge_ip_and_server_keeps_default_peer(self):
        config = base(reach_mode="cdn", edge_ip="192.0.2.10", sni_spoof_names="", sni_spoof_ttl=0, sni_spoof_strict=False)
        client = {**config, "pango_type": "no-tun", "mode": "client"}
        server = {**config, "pango_type": "no-tun", "mode": "server"}
        self.assertEqual(pango_engine.peer_target(client, "203.0.113.4"), "192.0.2.10")
        self.assertEqual(pango_engine.peer_target(server, "203.0.113.4"), "203.0.113.4")

    def test_rejects_spoof_in_reverse_direction(self):
        with self.assertRaisesRegex(ValueError, "direct"):
            pango_engine.validate(base(l4_direction="reverse"))

    def test_rejects_cdn_for_raw_tls_transport(self):
        with self.assertRaisesRegex(ValueError, "requires WS or XHTTP"):
            pango_engine.validate(base(pango_transport="tls", reach_mode="cdn", sni_spoof_names="", sni_spoof_ttl=0, sni_spoof_strict=False))

    def test_rejects_bad_forward_spec_during_validation(self):
        with self.assertRaisesRegex(ValueError, "forward port"):
            pango_engine.validate(base(pango_type="no-tun", pango_transport="tcpfwd", reach_mode="simple", l4_direction="reverse", mode="server", listen_port=22443, forward_ports=["99999"]))

    def test_rejects_unsafe_tuning_values(self):
        with self.assertRaisesRegex(ValueError, "auto tuning"):
            pango_engine.validate(base(auto_tuning="yes"))
        with self.assertRaisesRegex(ValueError, "stream window"):
            pango_engine.validate(base(stream_window=257))


if __name__ == "__main__":
    unittest.main()
