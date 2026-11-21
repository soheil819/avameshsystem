#!/usr/bin/env python3
"""Offline contract checks for IPsec/BGP profile planning."""
from __future__ import annotations

import ipaddress
import sys
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tunnelmgr'))

from mesh_backend import desired_mesh_profiles
from mesh_ipsec import generate_mesh_psk
from mesh_routing import routed_mesh_inventory_plan
from profiles import validate


def check():
    statuses=[
        {'id':'local','tunnels':[{'id':'line1','metadata':{'transport':'wireguard','tun_local':'10.20.0.1/30','tun_remote':'10.20.0.2/30'},
                                   'health':{'reachable':True,'tun_local_ip':'10.20.0.1','tun_peer_ip':'10.20.0.2'},'live':{'active':True}}]},
        {'id':'finland','tunnels':[{'id':'line1','metadata':{'transport':'wireguard','tun_local':'10.20.0.2/30','tun_remote':'10.20.0.1/30'},
                                      'health':{'reachable':True,'tun_local_ip':'10.20.0.2','tun_peer_ip':'10.20.0.1'},'live':{'active':True}}]},
    ]
    snapshots={sid:{'networks':['192.168.50.0/24'],'interfaces':['lo','eth0'],'udp_ports':[]}
               for sid in ('local','finland')}
    inventory=routed_mesh_inventory_plan(statuses,snapshots,link_pool='172.30.0.0/16')
    assert inventory['ready'] is True
    assert inventory['links'][0]['underlay']['local']=={'endpoint':'10.20.0.2','source':'10.20.0.1','tunnel_id':'line1','transport':'wireguard'}
    assert inventory['links'][0]['interfaces']['local'].startswith('ipsec')
    assert 0<inventory['links'][0]['if_id']<2**32

    nodes=[{'id':'local','mesh_ip':'10.253.0.1','router_id':'10.253.0.1','routes':[]},
           {'id':'finland','mesh_ip':'10.253.0.2','router_id':'10.253.0.2','routes':[]},
           {'id':'german','mesh_ip':'10.253.0.3','router_id':'10.253.0.3','routes':[]}]
    links=[
        {'id':'local-finland','a':'local','b':'finland','if_id':1001,'up':True,
         'interfaces':{'local':'ipsec3e9','finland':'ipsec3e9'},
         'locals':{'local':'172.29.0.0','finland':'172.29.0.1'},
         'underlay':{'local':{'source':'10.20.0.1','endpoint':'10.20.0.2','ike_source':'10.20.0.1','ike_endpoint':'10.20.0.2','transport':'ipsec-ikev2'},
                     'finland':{'source':'10.20.0.2','endpoint':'10.20.0.1','ike_source':'10.20.0.2','ike_endpoint':'10.20.0.1','transport':'ipsec-ikev2'}}},
        {'id':'finland-german','a':'finland','b':'german','if_id':1002,'up':True,
         'interfaces':{'finland':'ipsec3ea','german':'ipsec3ea'},
         'locals':{'finland':'172.29.0.2','german':'172.29.0.3'},
         'underlay':{'finland':{'source':'10.20.1.1','endpoint':'10.20.1.2'},
                     'german':{'source':'10.20.1.2','endpoint':'10.20.1.1'}}},
    ]
    plan={'nodes':nodes,'links':links,'ready':True,
          'address_pools':{'mesh_pool':'10.253.0.0/16'}}
    desired=desired_mesh_profiles(plan)
    assert set(desired)=={'local','finland','german'}
    for sid,profiles in desired.items():
        assert profiles['rmesh-routes']['routes']==[]
        assert profiles['rmesh-bgp']['kind']=='mesh-bgp'
        validate('network',profiles['rmesh-bgp'])
        validate('network',profiles['rmesh-routes'])
        for pid,config in profiles.items():
            if config['kind']=='ipsec-xfrm':
                assert config['local_underlay'] in ('10.20.0.1','10.20.0.2','10.20.1.1','10.20.1.2')
                assert config['remote_underlay'] in ('10.20.0.1','10.20.0.2','10.20.1.1','10.20.1.2')
                assert 'if_id_in = '+str(config['if_id']) in config['swanctl_conf']
                assert 'start_action = none' in config['swanctl_conf']
                assert len(config['psk'])==66
                if config['local_underlay'] in ('10.20.0.1','10.20.0.2'):
                    assert config['force_udp_encapsulation'] is False
                    assert 'encap = yes' not in config['swanctl_conf']
                else:
                    assert 'force_udp_encapsulation' not in config
                    assert 'encap = yes' in config['swanctl_conf']
                validate('network',config)
    assert len({desired['local'][pid]['psk'] for pid in desired['local'] if pid.startswith('rmesh-ipsec-')})==1
    reused=desired_mesh_profiles(plan,desired)
    assert all(reused[sid][pid]['psk']==value['psk']
               for sid,rows in desired.items() for pid,value in rows.items() if value['kind']=='ipsec-xfrm')
    down_plan={**plan,'links':[dict(links[0]),{**links[1],'up':False}]}
    down=desired_mesh_profiles(down_plan)
    assert down['german']['rmesh-bgp']['peers']==[]
    assert down['finland']['rmesh-routes']['requires']==['rmesh-ipsec-local-finland-'+__import__('hashlib').sha256(b'local-finland').hexdigest()[:8]]
    assert generate_mesh_psk()!=generate_mesh_psk()
    assert ipaddress.IPv4Network('172.29.0.0/31')
    print('check-mesh-backend: OK')


if __name__=='__main__':check()
