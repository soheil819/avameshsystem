#!/usr/bin/env python3
"""Unit regression: no real SSH, listener, public address or traffic is generated."""
import pathlib
import sys
import unittest
from unittest.mock import patch, call
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl as panel

def record(sid,peer,addr,other,carrier='direct-xdi',actual=None):
    family='inet6' if ':' in addr else 'inet'
    return {'id':'lab-pair','metadata':{'manager':'BackPack','transport':'backpack','backpack_carrier':carrier,
      'backpack_peer_server':peer,'tun_name':'bplab','interface':'wrong-outer','tun_local':addr,'tun_remote':other},
      'interface_addresses':[{'family':family,'local': actual if actual is not None else addr.split('/')[0]}]}

class BackPackSpeedtest(unittest.TestCase):
    def run_pair(self,a,b):
        endpoints={'a':a,'b':b}
        def remote(server,request):
            if request['op']=='list':return {'items':[endpoints[server['id']]]}
            if request['op']=='probe':return {'state':'up'}
            raise AssertionError('unexpected remote call')
        def measurement(server_id,servers,operation,**values):
            if operation=='start':return {'pid':12345}
            if operation=='client':return {'mbps':42.0}
            if operation=='stop':return {'ok':True}
            raise AssertionError('unexpected measurement operation')
        with patch.object(panel,'server_rows',return_value=[{'id':'a'},{'id':'b'}]), \
             patch.object(panel,'server_remote',side_effect=remote) as probe, \
             patch.object(panel,'tunnel_iperf_operation',side_effect=measurement) as measure, \
             patch.object(panel,'save_tunnel_speedtest') as saved, patch.object(panel.time,'sleep'):
            result=panel.tunnel_speedtest({'id':'lab-pair','server_a':'a','server_b':'b'})
        saved.assert_called_once_with('lab-pair',result)
        return result,probe,measure
    def test_registered_ipv4_pair(self):
        a=record('a','b','10.0.0.1/30','10.0.0.2/30');b=record('b','a','10.0.0.2/30','10.0.0.1/30')
        result,probe,measure=self.run_pair(a,b)
        self.assertEqual(result['state'],'complete')
        self.assertEqual((result['a_to_b_mbps'],result['b_to_a_mbps']),(42,42))
        for args in probe.call_args_list:
            if args.args[1]['op']=='probe':self.assertEqual(args.args[1]['interface'],'bplab')
        for args in measure.call_args_list:
            if args.args[2]=='client':
                self.assertEqual(args.kwargs['source'],'10.0.0.1')
                self.assertEqual(args.kwargs['address'],'10.0.0.2')
    def test_registered_ipv6_sit_pair(self):
        a=record('a','b','fd75:6176::1/126','fd75:6176::2/126','sit')
        b=record('b','a','fd75:6176::2/126','fd75:6176::1/126','sit')
        result,_,_=self.run_pair(a,b)
        self.assertEqual(result['state'],'complete')
        self.assertEqual(result['a_local_ip'],'fd75:6176::1')
    def test_mismatched_registered_peer_fails_before_test(self):
        a=record('a','other','10.0.0.1/30','10.0.0.2/30');b=record('b','a','10.0.0.2/30','10.0.0.1/30')
        result,probe,measure=self.run_pair(a,b)
        self.assertEqual(result['state'],'error');measure.assert_not_called()
        self.assertTrue(all(c.args[1]['op']=='list' for c in probe.call_args_list))
    def test_unrelated_live_address_not_selected(self):
        a=record('a','b','10.0.0.1/30','10.0.0.2/30',actual='10.1.1.1')
        self.assertIsNone(panel._interface_ip(a))
        a.pop('interface_addresses')
        with patch.object(panel,'interface_ip_addresses') as local:
            self.assertIsNone(panel._interface_ip(a));local.assert_not_called()

if __name__=='__main__':unittest.main(verbosity=2)
