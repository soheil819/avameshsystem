import pathlib
import socket
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "tunnelmgr"))
import tunnelctl


def snapshot(*, used=(), ephemeral=(32768, 60999), tcp_ok=True, udp_ok=True):
    return {
        "network": {
            "tcp_inventory_ok": tcp_ok,
            "udp_inventory_ok": udp_ok,
            "tcp_ports": list(used),
            "udp_ports": list(used),
            "udp_ephemeral_range": list(ephemeral),
        }
    }


class PangoPortAllocationTests(unittest.TestCase):
    def test_auto_selects_free_port_after_active_and_health_port_exclusions(self):
        state = snapshot(used=(22000, 22001), ephemeral=(22003, 23000))
        with patch.object(tunnelctl, "_available_pango_ports", side_effect=lambda _sid, ports, _servers, _udp: set(ports)):
            port = tunnelctl._allocate_pango_listen_port(
                "local", state, {}, udp=False, exclude=(22002,)
            )
        self.assertEqual(port, 22003)

    def test_auto_checks_protocol_specific_inventory(self):
        state = snapshot(used=(22000,))
        with patch.object(tunnelctl, "_available_pango_ports", side_effect=lambda _sid, ports, _servers, udp: set(ports) if udp else set()):
            port = tunnelctl._allocate_pango_listen_port(
                "local", state, {}, udp=True
            )
        self.assertEqual(port, 22001)

    def test_requested_busy_port_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "already in use"):
            tunnelctl._allocate_pango_listen_port(
                "local", snapshot(used=(22000,)), {}, udp=False, requested=22000
            )

    def test_requested_port_is_verified_by_bind_probe(self):
        with patch.object(tunnelctl, "_available_pango_ports", return_value=set()):
            with self.assertRaisesRegex(ValueError, "cannot be bound"):
                tunnelctl._allocate_pango_listen_port(
                    "local", snapshot(), {}, udp=False, requested=22000
                )

    def test_requested_port_rejects_unlisted_socket_collision(self):
        occupied = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        occupied.bind(("127.0.0.1", 0))
        try:
            port = occupied.getsockname()[1]
            with self.assertRaisesRegex(ValueError, "cannot be bound"):
                tunnelctl._allocate_pango_listen_port(
                    "local", snapshot(), {}, udp=False, requested=port
                )
        finally:
            occupied.close()

    def test_update_keeps_its_current_port_even_though_it_is_listening(self):
        state = snapshot(used=(22000,))
        port = tunnelctl._allocate_pango_listen_port(
            "local", state, {}, udp=False, current=22000
        )
        self.assertEqual(port, 22000)

    def test_stops_when_port_inventory_cannot_be_read(self):
        with self.assertRaisesRegex(RuntimeError, "Could not inspect TCP ports"):
            tunnelctl._allocate_pango_listen_port(
                "local", snapshot(tcp_ok=False), {}, udp=False
            )

    def test_pango_health_port_checks_listener_and_bound_sockets(self):
        state = snapshot(used=(19080,))
        state["items"] = [{
            "metadata": {"manager": "Backhaul", "carrier": "tun", "health_port": 19081}
        }]
        with patch.object(tunnelctl, "_available_pango_ports", side_effect=lambda _sid, ports, _servers, udp: set(ports) - {19082}):
            port = tunnelctl._allocate_pango_health_port("local", state, {}, tun=True)
        self.assertEqual(port, 19083)


if __name__ == "__main__":
    unittest.main()
