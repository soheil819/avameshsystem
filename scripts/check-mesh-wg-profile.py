#!/usr/bin/env python3
"""Verify the draft adapter is disabled by default and enforces ownership IDs."""
import base64
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tunnelmgr"))
import mesh_wg_profile
import network


def config():
    key=base64.b64encode(b'a'*32).decode()
    return dict(kind="mesh-wireguard",interface="amw0123abcd",
                base_local=dict(device="ipip1",local="10.8.0.1",peer="10.8.0.2",mtu=1380),
                base_peer=dict(device="ipip2",local="10.8.0.2",peer="10.8.0.1",mtu=1380),
                inner_local="10.9.0.0/31",inner_peer="10.9.0.1/31",
                mesh_pool="10.10.0.0/16",slot=1,listen_port=52618,peer_port=52618,
                private_key=key,peer_key=key)


class Adapter(unittest.TestCase):
    def test_no_running_a_lab_adapter_without_opt_in(self):
        with tempfile.TemporaryDirectory() as d, patch.object(mesh_wg_profile,"_GATE",Path(d)/"missing"), \
                patch.object(mesh_wg_profile.subprocess,"run") as run:
            with self.assertRaisesRegex(ValueError,"not enabled"):
                network.apply(config(),True,"rmesh-wg-0123abcd")
            run.assert_not_called()

    def test_native_carrier_recovery_only_uses_matching_opted_in_profiles(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            net=root/"network"
            net.mkdir()
            gate=root/"enabled"
            (net/"rmesh-wg-0123abcd.json").write_text(json.dumps(config()))
            another=config()
            another["interface"]="amw00000000"
            another["base_local"]["device"]="ipip-other"
            (net/"rmesh-wg-00000000.json").write_text(json.dumps(another))
            for path in net.iterdir():path.chmod(0o600)
            with patch.object(mesh_wg_profile,"_GATE",gate), \
                 patch.object(mesh_wg_profile,"_LOCK",root/"lock"), \
                 patch.object(mesh_wg_profile,"_safe_directory",return_value=True), \
                 patch.object(mesh_wg_profile,"require_lab_opt_in") as gate_check, \
                 patch.object(mesh_wg_profile,"restore_peer_route") as restore:
                self.assertEqual(mesh_wg_profile.recover_native_carrier("ipip1"),[])
                restore.assert_not_called()
                gate.touch()
                self.assertEqual(mesh_wg_profile.recover_native_carrier("ipip1"),[])
                self.assertGreaterEqual(gate_check.call_count,1)
                restore.assert_called_once()
                self.assertEqual(restore.call_args.kwargs["overlay_id"],"amw0123abcd")

    def test_periodic_sweep_retries_deferred_routes_and_logs_only_transitions(self):
        cycles=[
            ([],[("rmesh-wg-0123abcd","busy")]),
            ([],[("rmesh-wg-0123abcd","ValueError")]),
            ([],[("rmesh-wg-0123abcd","ValueError")]),
            (["rmesh-wg-0123abcd"],[]),
        ]
        with patch.object(mesh_wg_profile,"_recover_peer_routes",side_effect=cycles) as sweep:
            messages=[]
            stops=iter([False]*len(cycles)+[True])
            waits=[]
            def wait(seconds):
                waits.append(seconds)
                return next(stops)
            mesh_wg_profile.peer_route_recovery_loop(wait=wait,report=messages.append)
            self.assertEqual(sweep.call_count,len(cycles))
            self.assertEqual(waits,[60]*5)
            self.assertEqual(messages,[
                "Mesh peer route recovery deferred for rmesh-wg-0123abcd: ValueError",
                "Mesh peer route restored: rmesh-wg-0123abcd",
            ])

    def test_sweep_skips_removed_profiles_and_recovers_other_carriers(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            net=root/"network"
            net.mkdir()
            gate=root/"enabled"
            gate.touch()
            for suffix in ("00000000","0123abcd","fedcba98"):
                (net/f"rmesh-wg-{suffix}.json").touch()
            def read(path):
                if path.stem.endswith("00000000"):
                    raise FileNotFoundError
                cfg=config()
                cfg["interface"]="amw"+path.stem[-8:]
                if path.stem.endswith("fedcba98"):
                    cfg["base_local"]["device"]="ipip-other"
                return json.dumps(cfg)
            with patch.object(mesh_wg_profile,"_GATE",gate), \
                 patch.object(mesh_wg_profile,"_LOCK",root/"lock"), \
                 patch.object(mesh_wg_profile,"_safe_directory",return_value=True), \
                 patch.object(mesh_wg_profile,"require_lab_opt_in"), \
                 patch("mesh_wg_retirement._read",side_effect=read), \
                 patch.object(mesh_wg_profile,"restore_peer_route",side_effect=[True,False]) as restore:
                self.assertEqual(mesh_wg_profile._recover_peer_routes(),(["rmesh-wg-0123abcd"],[]))
                self.assertEqual([x.kwargs["left"].device for x in restore.call_args_list],["ipip1","ipip-other"])

    def test_bad_ids_and_nested_underlay_are_rejected(self):
        with self.assertRaisesRegex(ValueError,"profile ID"):
            mesh_wg_profile.validate(config(),"unrelated")
        for device in ("lo","amw01234567","eth0;bad"):
            cfg=config()
            cfg["base_local"]["device"]=device
            with self.assertRaisesRegex(ValueError,"existing L3"):
                mesh_wg_profile.validate(cfg)
        mesh_wg_profile.validate(config(),"rmesh-wg-0123abcd")


if __name__=="__main__":
    unittest.main()
