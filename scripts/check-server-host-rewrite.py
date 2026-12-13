#!/usr/bin/env python3
"""Exercise durable, retryable tunnel rewrites after an accepted server IP change."""
import pathlib
import json
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl as t


class HostRewriteChecks(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name)
        self.db=self.root/'state.sqlite';self.local={'id':'local-tunnel','transport':'gre','outer_peer':'192.0.2.10:51820'}
        self.remote={'id':'remote-tunnel','transport':'gre','outer_peer':'192.0.2.10:51820'}
        self.fail_remote=True;self.events=[];self.rollback_attempts=0
        self.patchers=[
            patch.object(t,'BASE',self.root),patch.object(t,'DB',self.db),
            patch.object(t,'geoip_location',side_effect=AssertionError('geoip disabled')),
            patch.object(t,'ssh_argv',return_value=['ssh','candidate']),
            patch.object(t.subprocess,'run',return_value=subprocess.CompletedProcess([],0,'','')),
            patch.object(t,'rows',return_value=[{'id':'local-tunnel'}]),
            patch.object(t,'tunnel_config',side_effect=lambda ident:dict(self.local)),
            patch.object(t,'update_tunnel',side_effect=self.local_update),
            patch.object(t,'server_remote',side_effect=self.remote_call),
            patch.object(t,'refresh_forward_inventory_for_servers',return_value={'ok':True}),
            patch.object(t,'queue_mesh_reconcile',return_value={'ok':True}),
        ]
        for item in self.patchers:item.start()
        with t.db() as c:
            c.execute("INSERT INTO servers(id,host,user,identity) VALUES('edge','192.0.2.10','root','/tmp/key')")
        self.addCleanup(self.tearDown)

    def tearDown(self):
        for item in getattr(self,'patchers',[]):item.stop()
        if hasattr(self,'tmp'):self.tmp.cleanup()

    def local_update(self,data):
        self.events.append(('local',data['outer_peer']))
        self.local.update(data)
        return {'ok':True}

    def remote_call(self,server,payload):
        op=payload['op'];self.events.append(('edge',op))
        if op=='list':return {'items':[{'id':'remote-tunnel'}]}
        if op=='config':return dict(self.remote)
        if op=='update':
            if self.fail_remote:raise RuntimeError('Cannot assign requested address; rollback also failed')
            self.remote.update(payload['data']);return {'ok':True}
        raise AssertionError(op)

    def test_failed_second_endpoint_keeps_new_host_and_retry_finishes(self):
        desired={'local':{**self.local,'outer_peer':'198.51.100.27:51820'},
                 'edge':{**self.remote,'outer_peer':'198.51.100.27:51820'}}
        job=('pair-tunnel',['edge','local'],desired,None)
        with patch.object(t,'_host_change_tunnel_jobs',side_effect=[[job],[job]]), \
             patch.object(t,'rebuild_tunnel_pair',side_effect=[RuntimeError('Cannot assign requested address; rollback also failed'),{'ok':True}]) as rebuild:
            result=t.update_server_host('edge','198.51.100.27',auto_geoip=False)
        self.assertEqual('198.51.100.27',t.server_rows()[0]['host'])
        self.assertEqual('pending',result['rewrite_state'])
        self.assertEqual(0,result['updated_endpoints'])
        self.assertEqual(2,result['pending_endpoints'])
        self.assertEqual('rewriting',result['phase'])
        self.assertEqual('192.0.2.10:51820',self.local['outer_peer'])
        self.assertEqual('192.0.2.10:51820',self.remote['outer_peer'])
        pending=t.pending_server_host_rewrites('edge')[0]
        self.assertIn('Cannot assign requested address',pending['error'])
        self.assertEqual('pending',pending['status'])
        self.assertEqual('rewriting',pending['phase'])
        self.assertEqual(0,self.rollback_attempts)
        with patch.object(t,'_host_change_tunnel_jobs',return_value=[job]), \
             patch.object(t,'rebuild_tunnel_pair',return_value={'ok':True}) as rebuild_retry:
            recovered=t.retry_server_host_rewrite('edge')
        self.assertEqual('complete',recovered['rewrite_state'])
        self.assertEqual('198.51.100.27',t.server_rows()[0]['host'])
        rebuild_retry.assert_called_with('pair-tunnel',['edge','local'],desired,operation='update',previous_configs=None)
        self.assertEqual([],t.pending_server_host_rewrites('edge'))

    def test_collects_complete_pair_and_preserves_ids_secrets_and_inner_addresses(self):
        local={'id':'pair-tun','transport':'wireguard','outer_local':'192.0.2.10','outer_peer':'198.51.100.80',
               'inner_local':'10.8.0.1/30','inner_peer':'10.8.0.2/30','interface':'wg-pair','preshared_key':'keep-this'}
        edge={'id':'pair-tun','transport':'wireguard','outer_local':'198.51.100.80','outer_peer':'192.0.2.10',
              'inner_local':'10.8.0.2/30','inner_peer':'10.8.0.1/30','interface':'wg-pair','preshared_key':'keep-this'}
        unrelated={'id':'unrelated','transport':'gre','outer_peer':'203.0.113.44'}
        remote_configs={'pair-tun':edge,'unrelated':unrelated}
        def remote(server,payload):
            if payload['op']=='list':return {'items':[{'id':'pair-tun'},{'id':'unrelated'}]}
            return remote_configs[payload['id']]
        with patch.object(t,'rows',return_value=[{'id':'pair-tun'},{'id':'unrelated-local'}]), \
             patch.object(t,'tunnel_config',side_effect=lambda ident:local if ident=='pair-tun' else unrelated), \
             patch.object(t,'server_remote',side_effect=remote):
            jobs=t._host_change_tunnel_jobs('192.0.2.10','198.51.100.27',{'edge':{'id':'edge'}})
        self.assertEqual(['pair-tun'],[job[0] for job in jobs])
        ident,server_ids,desired,previous=jobs[0]
        self.assertEqual(['edge','local'],server_ids)
        self.assertIsNone(previous)
        self.assertEqual('198.51.100.27',desired['local']['outer_local'])
        self.assertEqual('198.51.100.27',desired['edge']['outer_peer'])
        for sid,original in (('local',local),('edge',edge)):
            self.assertEqual(original['id'],desired[sid]['id'])
            self.assertEqual(original['preshared_key'],desired[sid]['preshared_key'])
            self.assertEqual(original['interface'],desired[sid]['interface'])
            self.assertEqual(original['inner_local'],desired[sid]['inner_local'])
            self.assertEqual(original['inner_peer'],desired[sid]['inner_peer'])

    def test_retries_from_durable_pair_snapshot_when_an_endpoint_is_missing(self):
        import tunnel_lifecycle
        desired={'local':{**self.local,'outer_peer':'198.51.100.27:51820'},
                 'edge':{**self.remote,'outer_peer':'198.51.100.27:51820'}}
        previous={'local':dict(self.local),'edge':dict(self.remote)}
        tunnel_lifecycle._write_pending(t,'pair-tunnel',{'id':'pair-tunnel','operation':'update','servers':['local','edge'],
            'previous':previous,'desired':desired,'phase':'rollback_incomplete','updated_at':1})
        with patch.object(t,'rows',return_value=[{'id':'pair-tunnel'}]), \
             patch.object(t,'tunnel_config',side_effect=RuntimeError('local pair endpoint missing')), \
             patch.object(t,'server_remote',side_effect=RuntimeError('remote pair endpoint missing')):
            jobs=t._host_change_tunnel_jobs('192.0.2.10','198.51.100.27',{'edge':{'id':'edge'}})
        self.assertEqual(1,len(jobs))
        self.assertEqual(('pair-tunnel',['edge','local'],desired,previous),jobs[0])

    def test_real_pair_rebuild_failure_keeps_host_and_recovers_from_journal(self):
        import tunnel_lifecycle
        pair_id='pair-tunnel'
        local_before={'id':pair_id,'transport':'gre','mode':'client','outer_peer':'192.0.2.10',
                      'inner_local':'10.8.0.1/30','inner_peer':'10.8.0.2/30','interface':'gre0','psk':'preserve-secret'}
        edge_before={'id':pair_id,'transport':'gre','mode':'server','outer_local':'192.0.2.10',
                     'inner_local':'10.8.0.2/30','inner_peer':'10.8.0.1/30','interface':'gre0','psk':'preserve-secret'}
        local_state={'present':True,'config':dict(local_before)}
        edge_state={'present':True,'config':dict(edge_before)}
        fail={'local_new':True,'edge_restore':True};events=[]
        def local_rows():return [{'id':pair_id}] if local_state['present'] else []
        def local_config(ident):
            if ident!=pair_id or not local_state['present']:raise RuntimeError('local endpoint missing')
            return dict(local_state['config'])
        def local_remove(ident, *, for_rebuild=False):
            self.assertTrue(for_rebuild)
            events.append(('local','delete'));local_state['present']=False;return {'ok':True}
        def local_create(config):
            events.append(('local','create',config['outer_peer']))
            if config['outer_peer']=='198.51.100.27' and fail['local_new']:
                raise RuntimeError('second endpoint create failed')
            local_state.update(present=True,config=dict(config));return {'ok':True}
        def remote(server,payload):
            op=payload['op']
            if op=='list':return {'items':[{'id':pair_id}] if edge_state['present'] else []}
            if op=='config':
                if not edge_state['present']:raise RuntimeError('edge endpoint missing')
                return dict(edge_state['config'])
            if op=='validate':return {'ok':True}
            if op=='operate' and payload['action']=='delete':
                events.append(('edge','delete'));edge_state['present']=False;return {'ok':True}
            if op=='create':
                config=payload['data'];events.append(('edge','create',config['outer_local']))
                if config['outer_local']=='192.0.2.10' and fail['edge_restore']:
                    raise RuntimeError('rollback of first endpoint failed')
                edge_state.update(present=True,config=dict(config));return {'ok':True}
            raise AssertionError(payload)
        with patch.object(t,'rows',side_effect=local_rows), \
             patch.object(t,'tunnel_config',side_effect=local_config), \
             patch.object(t,'validate_tunnel_config',return_value={'ok':True}), \
             patch.object(t,'remove_tunnel_endpoint',side_effect=local_remove), \
             patch.object(t,'create_native',side_effect=local_create), \
             patch.object(t,'server_remote',side_effect=remote):
            first=t.update_server_host('edge','198.51.100.27',auto_geoip=False)
            self.assertEqual('pending',first['rewrite_state'])
            self.assertEqual('198.51.100.27',t.server_rows()[0]['host'])
            first_new=events.index(('edge','create','198.51.100.27'))
            second_new=events.index(('local','create','198.51.100.27'))
            self.assertLess(first_new,second_new)
            self.assertTrue(list((self.root/'rebuild-journals').glob(pair_id+'-*.json')))
            pending=tunnel_lifecycle.pending_update(t,pair_id)
            self.assertEqual('198.51.100.27',pending['desired']['edge']['outer_local'])
            self.assertEqual('preserve-secret',pending['desired']['edge']['psk'])
            fail.update(local_new=False,edge_restore=False)
            recovered=t.retry_server_host_rewrite('edge')
        self.assertEqual('complete',recovered['rewrite_state'])
        self.assertEqual('198.51.100.27',t.server_rows()[0]['host'])
        self.assertEqual('198.51.100.27',edge_state['config']['outer_local'])
        self.assertEqual('198.51.100.27',local_state['config']['outer_peer'])
        self.assertEqual('preserve-secret',edge_state['config']['psk'])
        self.assertEqual([],t.pending_server_host_rewrites('edge'))

    def add_forward_rule(self):
        rules=[{'id':'web','server_id':'local','listen_ip':'0.0.0.0','listen_port':443,'backend_port':8443,
                'algorithm':'leastconn','enabled':True,'backends':[
                    {'target_type':'tunnel','tunnel_id':'pair-tun','address':'192.0.2.10','weight':1,'role':'primary'},
                    {'target_type':'tunnel','tunnel_id':'other-tun','address':'10.8.0.9','weight':2,'role':'backup'}]},
               {'id':'other-listener','server_id':'edge','listen_ip':'0.0.0.0','listen_port':80,'backend_port':8080,
                'algorithm':'leastconn','enabled':True,'backends':[
                    {'target_type':'mesh','node_id':'unrelated','address':'192.0.2.10','weight':1,'role':'primary'}]},
               {'id':'edge-direct','server_id':'edge','listen_ip':'0.0.0.0','listen_port':81,'backend_port':8081,
                'algorithm':'leastconn','enabled':True,'backends':[
                    {'target_type':'tunnel','tunnel_id':'pair-tun','address':'192.0.2.10','weight':1,'role':'primary'}]}]
        with t.db() as c:
            for rule in rules:c.execute('INSERT INTO port_forwards(id,config) VALUES(?,?)',(rule['id'],json.dumps(rule)))

    def test_forward_rewrite_changes_only_exact_old_ip_matches(self):
        self.add_forward_rule();applied=[]
        with patch.object(t,'apply_forward_set',side_effect=lambda listener,rules,strict_rule_ids=None:applied.append((listener,rules)) or {'ok':True}):
            result=t.rewrite_forward_host_backends('192.0.2.10','198.51.100.27')
        self.assertEqual({'updated_rules':2,'updated_backends':2,'listeners':2},result)
        self.assertEqual(['edge','local'],[entry[0] for entry in applied])
        rules={rule['id']:rule for rule in t.forward_rows()}
        self.assertEqual('198.51.100.27',rules['web']['backends'][0]['address'])
        self.assertEqual('10.8.0.9',rules['web']['backends'][1]['address'])
        self.assertEqual('192.0.2.10',rules['other-listener']['backends'][0]['address'])
        self.assertEqual('198.51.100.27',rules['edge-direct']['backends'][0]['address'])

    def test_forward_apply_failure_keeps_server_ip_and_pending_retry(self):
        self.add_forward_rule()
        pair=('pair-tun',['edge','local'],{'edge':{'id':'pair-tun','transport':'gre'},'local':{'id':'pair-tun','transport':'gre'}},None)
        with patch.object(t,'_host_change_tunnel_jobs',return_value=[pair]), \
             patch.object(t,'rebuild_tunnel_pair',return_value={'ok':True}), \
             patch.object(t,'apply_forward_set',side_effect=RuntimeError('HAProxy validation failed')):
            result=t.update_server_host('edge','198.51.100.27',auto_geoip=False)
        self.assertEqual('198.51.100.27',t.server_rows()[0]['host'])
        self.assertEqual('pending',result['rewrite_state'])
        self.assertEqual('rewriting_forwards',result['phase'])
        self.assertEqual('192.0.2.10',next(rule for rule in t.forward_rows() if rule['id']=='web')['backends'][0]['address'])
        self.assertEqual('pending',t.pending_server_host_rewrites('edge')[0]['status'])
        with patch.object(t,'rebuild_tunnel_pair',return_value={'ok':True}), \
             patch.object(t,'apply_forward_set',return_value={'ok':True}):
            recovered=t.retry_server_host_rewrite('edge')
        self.assertEqual('complete',recovered['rewrite_state'])
        self.assertEqual('198.51.100.27',t.server_rows()[0]['host'])
        self.assertEqual('198.51.100.27',next(rule for rule in t.forward_rows() if rule['id']=='web')['backends'][0]['address'])
        self.assertEqual([],t.pending_server_host_rewrites('edge'))

    def test_failed_new_host_ssh_preflight_does_not_change_database(self):
        with patch.object(t.subprocess,'run',return_value=subprocess.CompletedProcess([],255,'','SSH failed')):
            with self.assertRaisesRegex(RuntimeError,'اتصال SSH'):
                t.update_server_host('edge','198.51.100.27',auto_geoip=False)
        self.assertEqual('192.0.2.10',t.server_rows()[0]['host'])
        self.assertEqual([],t.pending_server_host_rewrites('edge'))


if __name__=='__main__':unittest.main(verbosity=2)
