#!/usr/bin/env python3
"""BackPack admission uses verified IPv4 point-to-point links, not health labels."""
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tunnelmgr'))
from mesh_routing import routed_mesh_inventory_plan
from mesh_wg_reconcile import topology_additions, join_candidates, base_profile_id
from mesh_wg_underlay import verify_underlay, overlay_mtu
from tunnelctl import _mesh_link_admissions

A,B='fin','varesh'
IPS={A:('172.30.40.109','172.30.40.110'),B:('172.30.40.110','172.30.40.109')}

def endpoint(sid,mode='xgre'):
    local,peer=IPS[sid]
    return dict(id='bp-test', metadata=dict(manager='BackPack',transport='backpack',backpack_carrier=mode,
        mode='client' if sid==A else 'server',backpack_peer_server=B if sid==A else A,
        tun_name='bpt17f60691',interface='bpt17f60691',tun_local=local+'/30',tun_remote=peer+'/30'),
        health=dict(reachable=True),live=dict(active=True))

def plan(rows,**opts):
    statuses=[dict(id=sid,tunnels=tunnels) for sid,tunnels in rows.items()]
    return routed_mesh_inventory_plan(statuses,
        {sid:dict(networks=['172.30.40.108/30'],interfaces=['lo','bpt17f60691']) for sid in rows},
        **opts)

class BackPackMesh(unittest.TestCase):
    def setUp(self):self.rows={sid:[endpoint(sid)] for sid in (A,B)}

    def test_paired_xgre_enters_wireguard_preview_but_does_not_replace_legacy(self):
        p=plan(self.rows,wireguard_only=True)
        self.assertTrue(p['ready'])
        edge,=p['links']
        self.assertTrue(edge['up'])
        self.assertEqual(p['eligible_tunnel_count'],1)
        self.assertEqual(edge['underlay'][A],dict(source=IPS[A][0],endpoint=IPS[A][1],tunnel_id='bp-test',transport='backpack'))
        self.assertEqual(plan(self.rows)['links'],[])

    def test_runtime_uses_registered_device_and_both_private_endpoints(self):
        p=plan(self.rows,wireguard_only=True)
        edge,=p['links']
        evidence=[]
        for sid in (A,B):
            device='bpt17f60691'
            u=edge['underlay'][sid]
            params=dict(link={'ifname':device,'flags':['UP'],'mtu':1280,'linkinfo':{'info_kind':'gre'}},
                        address={'ifname':device,'addr_info':[{'family':'inet','local':u['source']}]},
                        route=dict(dev=device,dst=u['endpoint'],**{'from':u['source']}))
            evidence.append(verify_underlay(device,u['source'],u['endpoint'],**params))
            params['route']['dev']='eth0'
            with self.assertRaises(ValueError):verify_underlay(device,u['source'],u['endpoint'],**params)
        self.assertEqual(overlay_mtu(*evidence),1220)

    def test_an_active_status_alone_is_not_pairing(self):
        cases=[
            ('backpack_carrier','tcp'),('backpack_peer_server','other'),
            ('mode','client'),('tun_remote','172.30.40.113/30'),
            ('interface','eth0'),('tun_local','172.30.40.109/30'),
        ]
        for key,v in cases:
            with self.subTest(key=key):
                rows=copy.deepcopy(self.rows); rows[B][0]['metadata'][key]=v
                self.assertEqual(plan(rows,wireguard_only=True)['links'],[])
        rows=copy.deepcopy(self.rows)
        rows[B].append(copy.deepcopy(rows[B][0]))
        self.assertEqual(plan(rows,wireguard_only=True)['links'],[])
        rows=copy.deepcopy(self.rows)
        rows[B][0]['metadata']['transport']='gre'
        self.assertEqual(plan(rows,wireguard_only=True)['links'],[])

    def test_unsupported_and_non_private_interfaces_are_not_admitted(self):
        for carrier in ('sit','awg','ip6gre','not-a-carrier'):
            rows={sid:[endpoint(sid,carrier)] for sid in (A,B)}
            self.assertEqual(plan(rows,wireguard_only=True)['links'],[])
        rows=copy.deepcopy(self.rows)
        for sid in rows:
            m=rows[sid][0]['metadata']
            for field in ('tun_local','tun_remote'):m[field]=m[field].replace('172.30.40','198.51.100')
        self.assertEqual(plan(rows,wireguard_only=True)['links'],[])

    def test_probe_ip_cannot_override_registration_or_create_a_healthy_edge(self):
        self.rows[A][0]['health'].update(tun_local_ip='198.51.100.1',tun_peer_ip='198.51.100.2',reachable=False)
        edge,=plan(self.rows,wireguard_only=True)['links']
        self.assertFalse(edge['up'])
        self.assertEqual(edge['underlay'][A]['source'],IPS[A][0])

    def test_background_reconcile_cannot_create_new_backpack_links_or_members(self):
        p=plan(self.rows,wireguard_only=True)
        automatic=_mesh_link_admissions(p,allow_backpack=False)
        explicit=_mesh_link_admissions(p,allow_backpack=True)
        self.assertEqual(topology_additions(automatic,{}),[])
        self.assertEqual(join_candidates(automatic,{A:{}},{}),[])
        self.assertEqual(len(topology_additions(explicit,{})),1)
        self.assertEqual(join_candidates(explicit,{A:{}},{})[0][0],B)
        self.assertEqual(topology_additions(explicit,{base_profile_id('bp-test'):self.rows}),[])
        self.assertEqual(len(p['links']),1)
        synthetic_gre={**p['links'][0],'underlay':{sid:{**m,'transport':'gre'}
                       for sid,m in p['links'][0]['underlay'].items()}}
        mixed={**p,'links':[*p['links'],synthetic_gre]}
        self.assertEqual(_mesh_link_admissions(mixed,allow_backpack=False)['links'],[synthetic_gre])

if __name__=='__main__':unittest.main()
