#!/usr/bin/env python3
"""Read-only panel integration tests of the gated lab preflight."""
from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import mesh_wg_profile
import tunnelctl


def request():
    return [dict(id="link-123",tunnel="fixture",source="10.8.0.1",endpoint="10.8.0.2")]


class HostCheck(unittest.TestCase):
    def test_not_enabled_without_root_opt_in(self):
        with tempfile.TemporaryDirectory() as d, patch.object(mesh_wg_profile,"_GATE",Path(d)/"missing"), \
                patch.object(tunnelctl,"network_snapshot") as snapshot:
            with self.assertRaisesRegex(ValueError,"not enabled"):
                tunnelctl.mesh_wg_host_check(request())
            snapshot.assert_not_called()

    def test_requires_matching_owned_base_egress_and_probes_that_interface(self):
        snapshot=dict(tcp_inventory_ok=True,udp_inventory_ok=True,tcp_ports=[],
                      udp_ports=[52000],interfaces=["ipip1"])
        item=dict(metadata=dict(interface="ipip1",tun_local="10.8.0.1/30",tun_remote="10.8.0.2/30",transport="ipip"))
        route={"dev":"ipip1","from":"10.8.0.1","dst":"10.8.0.2"}
        facts=[[dict(ifname="ipip1",mtu=1380,flags=["UP"],linkinfo=dict(info_kind="ipip"))],
               [dict(ifname="ipip1",addr_info=[dict(family="inet",local="10.8.0.1")])],[route]]
        with patch.object(mesh_wg_profile,"require_lab_opt_in"), \
             patch.object(tunnelctl,"network_snapshot",return_value=snapshot), \
             patch.object(tunnelctl,"find",return_value=item), \
             patch.object(tunnelctl,"ip_json",side_effect=[[],[],[],[],*facts]) as ip, \
             patch.object(tunnelctl.subprocess,"run",return_value=Mock(returncode=0)) as run:
            out=tunnelctl.mesh_wg_host_check(request())
            self.assertEqual(out["evidence"]["link-123"]["device"],"ipip1")
            self.assertEqual(run.call_args.args[0][-3:],["-I","ipip1","10.8.0.2"])
            self.assertEqual(len(ip.call_args_list),7)
            route["dev"]="eth0"
            ip.side_effect=[[],[],[],[],*facts]
            run.reset_mock()
            with self.assertRaisesRegex(ValueError,"expected device"):
                tunnelctl.mesh_wg_host_check(request())
            run.assert_not_called()


if __name__=="__main__":
    unittest.main()
