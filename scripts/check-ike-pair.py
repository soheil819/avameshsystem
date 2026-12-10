#!/usr/bin/env python3
"""Exercise the actual Tunnel Manager pair entry point without touching the fleet."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tunnelmgr'))
import ike_runtime
import tunnelctl

def request(action='create'):
    def peer(role,ip,other):
        return {'id':'example','transport':'ipsec-ikev2','role':role,
                'outer_local':ip,'outer_peer':other,'mtu':1400}
    return {'id':'example','server_a':'local','server_b':'remote','transport':'ipsec-ikev2','action':action,
            'config_a':peer('client','192.0.2.1','192.0.2.2'),
            'config_b':peer('server','192.0.2.2','192.0.2.1')}

class Pair(unittest.TestCase):
    def setUp(self):
        self.events=[]
        self.remote_ready=True
        self.fail_once=False
        self.bad_probe=False
        self.ready_ports={46107,46108,46109}
        def capability():
            return {'ok':True,'isolated_ike_version':1} if self.remote_ready else {'error':'endpoint needs update'}
        def local(req,**_):
            op=req['action'];self.events.append(('local',op))
            if op=='ike-verify':return {'ok':not self.bad_probe}
            return {'ok':True,'isolated_ike_version':1}
        def remote(_server,payload):
            op=payload['op'];self.events.append(('remote',op,payload.get('data',{}).get('ike_udp_port')))
            if op=='ike-capability':return capability()
            if op=='ike-verify':return {'ok':True}
            if op=='create' and self.fail_once:
                self.fail_once=False;raise RuntimeError('AVAMESH_IKE_PORT_BUSY')
            return {'ok':True}
        patches={'server_rows':lambda:[{'id':'remote'}],
                 'allocation_snapshot':lambda *_a,**_kw:{'items':[],'network_profiles':[{'ike_udp_port':46107}]},
                 'allocate_pair_resources':lambda _:('avtest','10.44.0.1/30','10.44.0.2/30'),
                 'validate_mesh_pool_exclusive':lambda *_:None,
                 'available_udp_ports':lambda _sid,batch,_servers:set(batch)&self.ready_ports,
                 'privileged':local,'server_remote':remote,
                 'create_native':lambda cfg:self.events.append(('local','create',cfg['ike_udp_port'])),
                 'rollback_ike_creation':lambda _id,_owner:self.events.append(('local','delete'))}
        patcher=patch.multiple(tunnelctl,**patches);patcher.start();self.addCleanup(patcher.stop)

    def test_create_responder_first_and_verify_both(self):
        port=tunnelctl.create_native_pair(request())['ike_udp_port']
        self.assertIn(port,{46108,46109})
        self.assertEqual(self.events,[('remote','ike-capability',None),('local','ike-capability'),
                                     ('remote','create',port),('local','create',port),
                                     ('remote','ike-verify',None),('local','ike-verify')])

    def test_busy_retries_different_port(self):
        self.fail_once=True
        result=tunnelctl.create_native_pair(request())
        ports=[e[2] for e in self.events if e[:2]==('remote','create')]
        self.assertEqual(len(set(ports)),2)
        self.assertEqual(result['ike_udp_port'],ports[-1])
        self.assertIn(('remote','ike-rollback',None),self.events)

    def test_no_legacy_fallback(self):
        self.remote_ready=False
        with self.assertRaisesRegex(RuntimeError,'not ready'):
            tunnelctl.create_native_pair(request())
        self.assertFalse(any(e[1]=='create' for e in self.events))

    def test_packet_failure_rolls_back_both(self):
        self.bad_probe=True
        with self.assertRaisesRegex(RuntimeError,'data path'):
            tunnelctl.create_native_pair(request())
        self.assertEqual(self.events[-2:],[('local','delete'),('remote','ike-rollback',None)])

def render(role):
    d=request()
    return {**d['config_a' if role=='client' else 'config_b'],'kind':'ipsec-ikev2',
            'ike_udp_port':46108,'inner_local':'10.44.0.1/30','inner_peer':'10.44.0.2/30',
            'psk':'synthetic fake strong key; "special" chars'}

class Runtime(unittest.TestCase):
    def test_existing_mmd_panel_does_not_imply_ike_runtime_ready(self):
        class ForeignTree:
            def resolve(self):return Path('/usr/libexec/vpn-ui-strongswan/lib/ipsec')
        with patch.object(ike_runtime,'SYSTEM_LIB',ForeignTree()), \
                patch.object(ike_runtime,'bundle_paths',return_value=('daemon','ctl',[])), \
                patch.object(ike_runtime,'command',return_value='') as probe:
            self.assertNotIn('ok',ike_runtime.capability())
            self.assertEqual(probe.call_args.args[-1],'--runtime-check')
            probe.return_value='AVATUN_IPSEC_RUNTIME=ready\n'
            self.assertEqual(ike_runtime.capability(),{'ok':True,'isolated_ike_version':1})

    def test_no_legacy_socket_and_scoped_xfrm(self):
        a,b=ike_runtime.args_for(render('client'),'native-example',17,Path('/run/tunnelmgr-netstate/ike/native-example'))
        self.assertIn('port = 0',a);self.assertIn('port_nat_t = 46108',a)
        self.assertIn('install_routes = no',a)
        self.assertIn('/native-example/vici',a)
        self.assertIn('if_id_in = 17',b);self.assertIn('remote_port = 46108',b)
        self.assertNotIn('synthetic fake',b)
        _,responder=ike_runtime.args_for(render('server'),'native-example',18,Path('/run/ava-ike-test'))
        self.assertNotIn('remote_port',responder)

    def test_declines_standard_port(self):
        for port in (500,4500,'46108',True):
            with self.assertRaises(ValueError):
                ike_runtime.validate({**render('client'),'ike_udp_port':port})

if __name__=='__main__':unittest.main()
