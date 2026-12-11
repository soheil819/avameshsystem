#!/usr/bin/env python3
"""Verify OpenVPN PEM boundaries without invoking any networking or systemd."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tunnelmgr"))

import network
import profiles


def block(label, body="AQID"):
    return f"-----BEGIN {label}-----\n{body}\n-----END {label}-----\n"


def fixture():
    return {
        "kind": "openvpn", "interface": "tm_ovpn_check", "role": "server",
        "inner_local": "10.246.0.1/30", "inner_peer": "10.246.0.2/30",
        "outer_local": "192.0.2.1", "outer_peer": "192.0.2.2",
        "port": 1194, "mtu": 1400, "common_name": "test-server",
        "peer_common_name": "test-client",
        "ca_cert": block("CERTIFICATE"), "cert": block("CERTIFICATE"),
        "private_key_pem": block("PRIVATE KEY"),
    }


class OpenVpnPem(unittest.TestCase):
    def test_normal_pem_labels_certificate_chain_and_crlf(self):
        for label in ("PRIVATE KEY", "RSA PRIVATE KEY", "EC PRIVATE KEY",
                      "DSA PRIVATE KEY", "ENCRYPTED PRIVATE KEY"):
            with self.subTest(label=label):
                cfg = fixture()
                cfg["ca_cert"] = "\n" + block("CERTIFICATE") + "\n" + block("CERTIFICATE")
                cfg["cert"] = (block("CERTIFICATE") * 2).replace("\n", "\r\n")
                cfg["private_key_pem"] = block(label, "AQID" * 20)
                profiles.validate("network", cfg)
                ca, cert, key = network.openvpn_material(cfg)
                self.assertEqual(ca, (block("CERTIFICATE") * 2).rstrip("\n"))
                self.assertEqual(cert, ca)
                self.assertEqual(key.splitlines()[1:3], ["AQID" * 16, "AQID" * 4])

    @unittest.skipUnless(shutil.which("openssl"), "OpenSSL is unavailable")
    def test_real_openssl_generated_files_reach_both_validation_layers(self):
        with tempfile.TemporaryDirectory() as temp:
            cert, key = Path(temp, "cert.pem"), Path(temp, "key.pem")
            subprocess.run(
                ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                 "-subj", "/CN=OpenVPN fixture", "-days", "1",
                 "-keyout", str(key), "-out", str(cert)],
                check=True, capture_output=True, timeout=15,
            )
            cfg = fixture()
            cfg.update(ca_cert=cert.read_text(), cert=cert.read_text(), private_key_pem=key.read_text())
            profiles.validate("network", cfg)
            ca, peer, private_key = network.openvpn_material(cfg)
            self.assertEqual((ca, peer, private_key),
                             (cert.read_text().strip(), cert.read_text().strip(), key.read_text().strip()))

    def test_invalid_material_rejected_at_ingress_and_runtime_before_effects(self):
        for field in ("ca_cert", "cert", "private_key_pem"):
            label = "PRIVATE KEY" if field == "private_key_pem" else "CERTIFICATE"
            good = block(label)
            cases = [None, 42, "", " " * (256 * 1024 + 1),
                     "inert text\n" + good, good + "inert text\n",
                     block(label, "bad!"), block(label, "A==="),
                     block(label, "AQID\x00"), block(label, "AQ\rID"),
                     block(label, ""), block(label, "AQID\n<inert>"),
                     good.replace(f"END {label}", "END DIFFERENT LABEL")]
            if field == "private_key_pem":
                cases.extend((good + good, block("CERTIFICATE")))
            else:
                cases.append(block("PRIVATE KEY"))
            for case_no, case in enumerate(cases):
                with self.subTest(field=field, case=case_no):
                    cfg = {**fixture(), field: case}
                    with self.assertRaisesRegex(ValueError, field):
                        profiles.validate("network", cfg)
                    # Direct runtime calls bypass profile intake, e.g. saved records.
                    # Fail before touching any filesystem path or executing a process.
                    with patch.object(Path, "mkdir") as mkdir, \
                         patch.object(network.os, "open") as opener, \
                         patch.object(network.subprocess, "run") as process:
                        with self.assertRaisesRegex(ValueError, field):
                            network.apply(cfg, True, "ovpn-pem-check")
                        mkdir.assert_not_called()
                        opener.assert_not_called()
                        process.assert_not_called()

    def test_names_are_checked_again_at_runtime(self):
        for name in (".", "..", "invalid name", "bad\nname"):
            with self.subTest(name=name), patch.object(Path, "mkdir") as mkdir:
                cfg = {**fixture(), "peer_common_name": name}
                with self.assertRaisesRegex(ValueError, "certificate name"):
                    profiles.validate("network", cfg)
                with self.assertRaisesRegex(ValueError, "certificate name"):
                    network.apply(cfg, True, "ovpn-pem-check")
                mkdir.assert_not_called()


if __name__ == "__main__":
    unittest.main(verbosity=2)
