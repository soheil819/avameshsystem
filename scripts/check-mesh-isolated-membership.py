#!/usr/bin/env python3
"""Build/reconcile/status/delete with an isolated control node and no live writes."""
from contextlib import ExitStack
from pathlib import Path
import base64
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tunnelmgr'))
import mesh_panel
import mesh_routing
import mesh_wg_profile
import mesh_wg_enrollment
import tunnelctl as panel


def endpoint(ident,a,b,up=True):
    return {'id':ident,'metadata':{'transport':'ipip','interface':'ipip1',
            'tun_local':a+'/30','tun_remote':b+'/30'},
            'health':{'reachable':up},'live':{'active':up}}


def inventory():
    return [{'id':'local','reachable':True,'tunnels':[]},
            {'id':'fin','reachable':True,'tunnels':[endpoint('ar','10.8.0.1','10.8.0.2')]},
            {'id':'ger','reachable':True,'tunnels':[endpoint('ar','10.8.0.2','10.8.0.1')]},
            {'id':'spare','reachable':True,'tunnels':[]}]


def network():
    return dict(networks=['10.8.0.0/30'],interfaces=['ipip1'],udp_ports=[],udp_inventory_ok=True)


class IsolatedMembership(unittest.TestCase):
    def plan(self,rows,**kwargs):
        return mesh_routing.routed_mesh_inventory_plan(rows,{r['id']:network() for r in rows},
                                                      wireguard_only=True,**kwargs)

    def test_isolates_are_ignored_but_no_active_edge_or_two_components_fail_closed(self):
        rows=inventory()
        plan=self.plan(rows,skip_isolated=True)
        self.assertTrue(plan['ready'])
        self.assertEqual(plan['excluded_nodes'],['local','spare'])
        self.assertEqual([x['id'] for x in plan['nodes']],['fin','ger'])
        self.assertFalse(self.plan(rows)['ready'])
        for row in rows:
            for link in row['tunnels']:
                link['live']['active']=False
        self.assertFalse(self.plan(rows,skip_isolated=True)['ready'])
        rows=inventory()
        rows[3]['tunnels']=[endpoint('other','10.8.1.1','10.8.1.2')]
        rows[0]['tunnels']=[endpoint('other','10.8.1.2','10.8.1.1')]
        self.assertFalse(self.plan(rows,skip_isolated=True)['ready'])

    def test_whole_lifecycle_uses_only_two_participants_and_keeps_management(self):
        hosts=inventory()
        servers=[{'id':n['id']} for n in hosts if n['id']!='local']
        nodes=tuple(mesh_wg_enrollment.Node(n['id'],'192.0.2.'+str(i+1))
                    for i,n in enumerate(hosts))
        state={n.name:{} for n in nodes}
        writes=[]
        def profiles(sid,_servers,**_):return {k:{'config':v} for k,v in state[sid].items()}
        def remote(server,req):
            sid=server['id']
            if req['op']=='network-info':
                return network()
            self.assertIn(sid,{'fin','ger'})
            if req['op']=='mesh-wg-host-check':
                self.assertEqual(len(req['links']),1)
                return {'ok':True,'evidence':{r['id']:dict(device='ipip1',local=r['source'],peer=r['endpoint'],mtu=1380)
                       for r in req['links']},'reservations':dict(ready=True,slots=[],interfaces=[],udp_ports=[])}
            self.assertEqual(req['op'],'mesh-wg-verify')
            return {'ok':True}
        def edit(sid,_servers,ident,verb,cfg=None,expected=None):
            self.assertIn(sid,{'fin','ger'})
            writes.append((sid,verb))
            if verb=='create':state[sid][ident]=cfg
            return {'ok':True}
        def key(sid,_):
            self.assertIn(sid,{'fin','ger'})
            token=base64.b64encode((b'a' if sid=='fin' else b'b')*32).decode()
            return dict(private_key=token,public_key=token)
        replacements=dict(rows=lambda:[],server_rows=lambda:servers,network_snapshot=network,
            _routed_mesh_profile_snapshot=profiles,server_remote=remote,
            mesh_wg_host_check=lambda *_a,**_k:self.fail('Controller underlay was probed'),
            mesh_wg_verify_host=lambda *_:self.fail('Controller overlay was probed'),
            _routed_mesh_keypair=key,_routed_mesh_profile_action=edit)
        with ExitStack() as stack:
            for k,v in replacements.items():stack.enter_context(patch.object(panel,k,v))
            for k,v in {'MONITOR_SERVERS':hosts,'MONITOR_TUNNELS':{}}.items():
                stack.enter_context(patch.object(panel,k,v))
            stack.enter_context(patch.object(mesh_wg_profile,'require_lab_opt_in'))
            state['spare']['rmesh-wg-orphan']={'kind':'mesh-wireguard'}
            with self.assertRaisesRegex(ValueError,'spare'):
                panel.mesh_wireguard_apply_process((hosts,{}),False,lambda _:None,static=True)
            self.assertEqual(writes,[])
            state['spare'].clear()
            result=panel.mesh_wireguard_apply_process((hosts,{}),False,lambda _:None,static=True)
            self.assertEqual(result['excluded_nodes'],['local','spare'])
            self.assertTrue(state['fin'] and state['ger'])
            self.assertEqual((state['local'],state['spare']),({},{}))
            status=panel._routed_mesh_static_status()
            self.assertTrue(status['applied'])
            self.assertEqual(status['node_count'],2)
            self.assertEqual(status['excluded_nodes'],['local','spare'])
            approval=mesh_panel.ready(panel,nodes)
            self.assertEqual(approval['mode'],'existing')
            self.assertEqual(approval['excluded_nodes'],['local','spare'])
            writes.clear()
            with patch.object(panel,'_require_mesh_controller'),patch.object(panel,'_BUILD_APPROVAL') as signed:
                signed.get.return_value=('reviewed',approval)
                reused=panel._mesh_apply_checked((hosts,{}),False,lambda _:None)
            self.assertTrue(reused['forwarding_verified'])
            self.assertEqual(writes,[])
            with patch.object(mesh_panel,'node_action',return_value={'state':'ready','boot':False}):
                preview=mesh_panel.preview(panel,nodes,'active','a'*64)
                self.assertEqual({row['id']:row['state'] for row in preview['nodes']},
                    {'local':'empty','fin':'ready','ger':'ready','spare':'empty'})
            # A half-removed generation may never be mistaken for an excluded node.
            state['spare']['rmesh-wg-orphan']={'kind':'mesh-wireguard'}
            self.assertEqual(panel._routed_mesh_static_status()['state'],'unknown')
            with self.assertRaises(ValueError):mesh_panel.snapshot(panel,nodes,'active')


    def test_event_joins_leaf_and_leaves_only_after_last_carrier_is_deleted(self):
        from mesh_wg_route_stage import destination_route_manifest
        hosts=inventory()
        servers=[{'id':n['id']} for n in hosts if n['id']!='local']
        nodes=tuple(mesh_wg_enrollment.Node(n['id'],'192.0.2.'+str(i+1))
                    for i,n in enumerate(hosts))
        state={n.name:{} for n in nodes}
        armed=set()
        writes=[]
        def profiles(sid,_servers,**_):return {k:{'config':v} for k,v in state[sid].items()}
        def host(sid):return next(r for r in hosts if r['id']==sid)
        foreign={}
        def snapshot(sid):
            import ipaddress
            networks=['10.253.0.0/16',*foreign.get(sid,[])]
            interfaces=[x['metadata']['interface'] for x in host(sid)['tunnels']]
            for row in state[sid].values():
                if row['kind']=='mesh-wg-route-address':
                    manifest=row['manifest']
                    networks.extend([manifest['pool'],manifest['source']+'/32',
                                     *(r['prefix'] for r in manifest['routes'])])
                elif row['kind']=='mesh-wireguard':
                    left=ipaddress.IPv4Interface(row['inner_local'])
                    right=ipaddress.IPv4Interface(row['inner_peer'])
                    networks.extend([str(left.network),str(left.ip)+'/32',str(right.ip)+'/32'])
                    interfaces.append(row['interface'])
            return {**network(),'base_tunnels':[dict(id=x['id'],device=x['metadata']['interface'])
                    for x in host(sid)['tunnels']], 'networks':networks, 'interfaces':interfaces}
        def proof(links,**_):
            return {'ok':True,'evidence':{r['id']:dict(device='ipip1' if r['tunnel']=='ar' else 'ipip2',
                         local=r['source'],peer=r['endpoint'],mtu=1380) for r in links},
                    'reservations':dict(ready=True,slots=[],interfaces=[],udp_ports=[])}
        def remote(server,req):
            sid=server['id']
            if req['op']=='network-info':return snapshot(sid)
            if req['op']=='mesh-wg-host-check':return proof(req['links'])
            self.assertEqual(req['op'],'mesh-wg-verify')
            return {'ok':True}
        def edit(sid,_servers,ident,verb,config=None,previous=None):
            if verb in ('create','delete'):writes.append((sid,ident,verb))
            if verb=='create':
                self.assertNotIn(ident,state[sid]);state[sid][ident]=config
            if verb=='delete':
                self.assertEqual(state[sid].pop(ident),previous)
            return {'ok':True}
        def call(sid,_servers,body):
            if body['action']=='mesh-wg-boot-arm':
                self.assertEqual(body['token'],state[sid]['rmesh-wg-route-address']['token'])
                armed.add(sid)
                return dict(ok=True,armed=True,token=body['token'])
            self.assertEqual(body['action'],'mesh-route-reconcile')
            current=state[sid]['rmesh-wg-route-address']
            self.assertEqual(current,body['previous'])
            cfg={**current,'manifest':destination_route_manifest(
                current['manifest'],current['table'],body['prefix'],body['replacement'])}
            state[sid]['rmesh-wg-route-address']=cfg
            state[sid]['rmesh-wg-route-select']={**cfg,'kind':'mesh-wg-route-select'}
            return dict(ok=True,config=cfg)
        def key(sid,_):
            token=base64.b64encode((sid[:1].encode())*32).decode()
            return dict(private_key=token,public_key=token)
        def remove(_p,node,plan,action):
            from mesh_removal import digest
            self.assertEqual(action,'remove')
            self.assertEqual(plan['digests'][node.name],digest(state[node.name]))
            self.assertEqual(set(state[node.name]),{'rmesh-wg-route-address','rmesh-wg-route-select'})
            self.assertEqual(state[node.name]['rmesh-wg-route-address']['manifest']['routes'],[])
            state[node.name].clear()
            armed.discard(node.name)
            return {'state':'removed'}
        flags={}
        reject_join_routes=True
        def verify_local(checks):
            return {'ok':not (reject_join_routes and any(r['routed']=='static' for r in checks))}
        def data():return hosts,flags
        def reconcile():return panel.mesh_wireguard_reconcile_process(data(),lambda _:None)
        replacements=dict(rows=lambda:host('local')['tunnels'],server_rows=lambda:servers,
            network_snapshot=lambda:snapshot('local'),_routed_mesh_profile_snapshot=profiles,server_remote=remote,
            mesh_wg_host_check=proof,mesh_wg_verify_host=verify_local,
            _routed_mesh_keypair=key,_routed_mesh_profile_action=edit,_routed_mesh_profile_call=call)
        with ExitStack() as stack:
            for k,v in replacements.items():stack.enter_context(patch.object(panel,k,v))
            stack.enter_context(patch.object(mesh_wg_profile,'require_lab_opt_in'))
            stack.enter_context(patch.object(mesh_panel,'live',return_value=nodes))
            stack.enter_context(patch.object(mesh_panel,'node_action',side_effect=remove))
            panel.mesh_wireguard_apply_process(data(),False,lambda _:None,static=True)
            original={sid:state[sid]['rmesh-wg-route-address'] for sid in ('fin','ger')}
            local=endpoint('new','10.8.1.1','10.8.1.2')
            other=endpoint('new','10.8.1.2','10.8.1.1')
            local['metadata']['interface']=other['metadata']['interface']='ipip2'
            host('local')['tunnels']=[local]
            host('fin')['tunnels'].append(other)
            flags['new']={'reachable':True}
            pool=original['fin']['manifest']['pool']
            self.assertEqual(pool,'10.252.0.0/16')
            # A genuinely overlapping non-Mesh subnet must still block join.
            foreign['local']=['10.252.180.0/24']
            self.assertNotIn('nodes_joined',reconcile())
            self.assertFalse(state['local'])
            del foreign['local']
            failed=reconcile()
            self.assertEqual(len(failed['pending_links']),1)
            self.assertNotIn('nodes_joined',failed)
            self.assertFalse(state['local'])
            self.assertFalse(armed)
            self.assertEqual({sid:state[sid]['rmesh-wg-route-address'] for sid in original},original)
            reject_join_routes=False
            joined=reconcile()
            self.assertEqual(joined['nodes_joined'],['local'])
            self.assertEqual(joined['links_added'],1)
            self.assertEqual(armed,{'local'})
            local_ip=state['local']['rmesh-wg-route-address']['manifest']['source']
            for sid,cfg in original.items():
                current=state[sid]['rmesh-wg-route-address']
                self.assertEqual(current['manifest']['source'],cfg['manifest']['source'])
                self.assertEqual([r for r in current['manifest']['routes'] if r['prefix']!=local_ip+'/32'],
                                 cfg['manifest']['routes'])
            self.assertEqual(reconcile()['links_added'],0)
            flags['new']={'reachable':False}
            other['live']['active']=False
            other['health']['reachable']=False
            self.assertNotIn('nodes_left',reconcile())
            self.assertTrue(state['local'])
            host('local')['tunnels'].clear()
            host('fin')['tunnels'].remove(other)
            gone=reconcile()
            self.assertEqual(gone['nodes_left'],['local'])
            self.assertEqual(gone['links_removed'],1)
            self.assertEqual(state['local'],{})
            self.assertEqual(armed,set())
            self.assertEqual({sid:state[sid]['rmesh-wg-route-address'] for sid in original},original)


if __name__=='__main__':unittest.main(verbosity=2)
