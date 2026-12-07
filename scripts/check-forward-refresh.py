#!/usr/bin/env python3
"""Offline regression checks for HAProxy tunnel backend inventory refresh."""
import json,pathlib,sys,tempfile,unittest
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl
import pwd
with patch.object(pwd,'getpwnam',return_value=SimpleNamespace(pw_uid=1000,pw_gid=1000)):
    import privd


class ForwardRefreshChecks(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();root=pathlib.Path(self.tmp.name)
        self.base_patch=patch.object(tunnelctl,'BASE',root);self.base_patch.start()
        self.db_patch=patch.object(tunnelctl,'DB',root/'state.sqlite3');self.db_patch.start()
        self.rules=[
            {'id':'rule1','server_id':'edge','enabled':True,'listen_ip':'0.0.0.0','listen_port':443,
             'backend_port':8443,'algorithm':'roundrobin','proxy_protocol':'none','check_send_proxy':False,
             'backends':[{'tunnel_id':'toger1','address':'10.9.0.2','weight':7,'role':'backup','track_peer_ip':True}]},
            {'id':'rule2','server_id':'edge','enabled':True,'listen_ip':'0.0.0.0','listen_port':444,
             'backend_port':8444,'algorithm':'leastconn','backends':[{'tunnel_id':'regular','address':'10.8.0.2','weight':3,'role':'primary'}]},
            {'id':'localrule','server_id':'local','enabled':True,'listen_ip':'127.0.0.1','listen_port':80,
             'backend_port':80,'algorithm':'leastconn','backends':[{'tunnel_id':'local-tun','address':'10.7.0.2'}]},
        ]
        with tunnelctl.db() as connection:
            for rule in self.rules:connection.execute('INSERT INTO port_forwards(id,config) VALUES(?,?)',(rule['id'],json.dumps(rule)))
        self.inventory=[
            {'id':'toger1','metadata':{'manager':'Backhaul','transport':'backhaul','carrier':'tun','encapsulation':'ipx','tun_name':'bhdf7f9b183ab2'},
             'health':{'interface_peer_ip':'10.9.0.3'}},
            {'id':'regular','metadata':{'transport':'wireguard','tun_remote':'10.8.0.2/30'}},
            {'id':'local-tun','metadata':{'transport':'wireguard','tun_remote':'10.7.0.2/30'}},
        ]
        self.applied=[]
        self.rows_patch=patch.object(tunnelctl,'forward_rows',return_value=self.rules);self.rows_patch.start()
        self.apply_patch=patch.object(tunnelctl,'apply_forward_set',side_effect=lambda sid,rules,**kwargs:self.applied.append((sid,rules)));self.apply_patch.start()

    def tearDown(self):
        self.apply_patch.stop();self.rows_patch.stop();self.db_patch.stop();self.base_patch.stop();self.tmp.cleanup()

    def test_ipx_peer_refresh_preserves_rule_and_backend_settings(self):
        result=tunnelctl.refresh_forward_backends_locked('edge',self.inventory)
        self.assertEqual(result,{'removed_backends':0,'removed_rules':0,'refreshed_backends':1})
        self.assertEqual(len(self.applied),1)
        sid,rules=self.applied[0];self.assertEqual(sid,'edge')
        updated=rules[0]
        self.assertEqual((updated['listen_port'],updated['backend_port'],updated['algorithm']), (443,8443,'roundrobin'))
        self.assertEqual(updated['backends'][0],{'tunnel_id':'toger1','address':'10.9.0.3','weight':7,'role':'backup','track_peer_ip':True})
        with tunnelctl.db() as connection:
            saved=json.loads(connection.execute('SELECT config FROM port_forwards WHERE id=?',('rule1',)).fetchone()[0])
        self.assertEqual(saved,updated)
        self.assertEqual(rules[1]['backends'][0]['address'],'10.8.0.2')

    def test_custom_ipx_target_is_preserved_when_peer_changes(self):
        custom_rule={**self.rules[0],'backends':[{'tunnel_id':'toger1','address':'10.9.0.50','weight':7,'role':'backup'}]}
        with patch.object(tunnelctl,'forward_rows',return_value=[custom_rule]), \
             patch.object(tunnelctl,'_forward_route_device',side_effect=lambda sid,ip:'bhdf7f9b183ab2'):
            result=tunnelctl.refresh_forward_backends_locked('edge',self.inventory,prune_missing=False,
                                                               previous_peer_ips={'toger1':'10.9.0.2'})
        self.assertEqual(result['refreshed_backends'],0)
        self.assertEqual(self.applied,[])

    def test_two_legacy_ipx_rules_heal_from_route_without_inventory_transition(self):
        first={**self.rules[0],'backends':[{'tunnel_id':'toger1','address':'10.9.0.2','weight':7,'role':'backup'}]}
        second={**self.rules[0],'id':'rule2','listen_port':443,'backend_port':8443,
                'backends':[{'tunnel_id':'toger1','address':'10.9.0.2','weight':1,'role':'primary'}]}
        devices={'10.9.0.2':'eth0','10.9.0.3':'bhdf7f9b183ab2'}
        with patch.object(tunnelctl,'forward_rows',return_value=[first,second]), \
             patch.object(tunnelctl,'_forward_route_device',side_effect=lambda sid,ip:devices.get(ip)):
            result=tunnelctl.refresh_forward_backends_locked('edge',self.inventory,prune_missing=False,
                                                               previous_peer_ips={})
        self.assertEqual(result['refreshed_backends'],2)
        self.assertEqual([x['backends'][0]['address'] for x in self.applied[0][1]],['10.9.0.3','10.9.0.3'])

    def test_delete_edit_path_can_reapply_other_stale_rule_after_refresh(self):
        first={**self.rules[0],'backends':[{'tunnel_id':'toger1','address':'10.9.0.2','weight':7,'role':'backup'}]}
        second={**self.rules[0],'id':'rule2','listen_port':443,'backend_port':8443,
                'backends':[{'tunnel_id':'toger1','address':'10.9.0.2','weight':1,'role':'primary'}]}
        devices={'10.9.0.2':'eth0','10.9.0.3':'bhdf7f9b183ab2'}
        with patch.object(tunnelctl,'forward_rows',return_value=[first,second]), \
             patch.object(tunnelctl,'_forward_route_device',side_effect=lambda sid,ip:devices.get(ip)):
            tunnelctl.refresh_forward_backends_locked('edge',self.inventory,prune_missing=False)
        healed=self.applied[0][1]
        desired=[item for item in healed if item['id']!='rule1']
        tunnelctl.apply_forward_set('edge',desired)
        self.assertEqual([item['id'] for item in self.applied[-1][1]],['rule2'])
        self.assertEqual(self.applied[-1][1][0]['backends'][0]['address'],'10.9.0.3')


    def test_legacy_backend_refreshes_only_when_it_matches_previous_peer(self):
        legacy={**self.rules[0],'backends':[{'tunnel_id':'toger1','address':'10.9.0.2','weight':7,'role':'backup'}]}
        with patch.object(tunnelctl,'forward_rows',return_value=[legacy]):
            result=tunnelctl.refresh_forward_backends_locked('edge',self.inventory,prune_missing=False,
                                                               previous_peer_ips={'toger1':'10.9.0.2'})
        self.assertEqual(result['refreshed_backends'],1)
        self.assertEqual(self.applied[0][1][0]['backends'][0]['address'],'10.9.0.3')

    def test_changed_tunnel_id_is_pruned_without_a_unique_stable_identity(self):
        inventory=[{'id':'replacement','metadata':{'manager':'Backhaul','transport':'backhaul','carrier':'tun','encapsulation':'ipx','tun_name':'bhnew'},
                    'health':{'interface_peer_ip':'10.9.0.3'}}]
        result=tunnelctl.refresh_forward_backends_locked('edge',inventory)
        self.assertEqual(result['removed_backends'],2)
        self.assertEqual(result['removed_rules'],2)
        self.assertEqual(self.applied[0][1],[])

    def test_inventory_refresh_uses_peer_probe_before_syncing_server_rules(self):
        remote=[{'id':'toger1','metadata':{},'health':{'interface_peer_ip':'10.9.0.4'}}]
        with patch.object(tunnelctl,'rows',return_value=[{'id':'local-peer','metadata':{}}]), \
             patch.object(tunnelctl,'server_remote',return_value={'items':remote}), \
             patch.object(tunnelctl,'probe_tunnel_links') as probe, \
             patch.object(tunnelctl,'refresh_forward_backends_locked',return_value={'refreshed_backends':1}) as refresh:
            result=tunnelctl.refresh_forward_inventory_for_servers({'edge'}, {'edge':{'id':'edge'}})
        probe.assert_called_once()
        refresh.assert_called_once_with('edge',remote,previous_peer_ips={})
        self.assertEqual(result,{'edge':{'refreshed_backends':1}})

    def test_write_refresh_reads_inventory_even_without_transition(self):
        with patch.object(tunnelctl,'server_rows',return_value=[{'id':'edge'}]), \
             patch.object(tunnelctl,'server_remote',return_value={'items':self.inventory}) as remote, \
             patch.object(tunnelctl,'refresh_forward_backends_locked',return_value={'refreshed_backends':2}) as refresh:
            result=tunnelctl.refresh_forward_server_before_write_locked('edge')
        remote.assert_called_once_with({'id':'edge'},{'op':'list'})
        refresh.assert_called_once()
        self.assertEqual(refresh.call_args.kwargs['prune_missing'],False)
        self.assertEqual(result,{'refreshed_backends':2})

    def test_delete_can_continue_when_remote_inventory_reply_is_none(self):
        server={'id':'edge'}
        with patch.object(tunnelctl,'server_rows',return_value=[server]), \
             patch.object(tunnelctl,'server_remote',return_value=None):
            cleanup=tunnelctl.refresh_forward_server_before_write_locked('edge')
        self.assertEqual(cleanup['refresh_skipped'],'inventory_unavailable')
        # The delete handler applies only the surviving saved rule; it does not
        # need to dereference the missing inventory response.
        desired=[rule for rule in self.rules if rule['server_id']=='edge' and rule['id']!='rule1']
        tunnelctl.apply_forward_set('edge',desired)
        self.assertEqual([rule['id'] for rule in self.applied[-1][1]],['rule2'])

    def test_inventory_refresh_reports_none_response_without_attribute_error(self):
        with patch.object(tunnelctl,'rows',return_value=[]), \
             patch.object(tunnelctl,'server_remote',return_value=None):
            with self.assertRaisesRegex(RuntimeError,'پاسخ فهرست تونل‌های سرور edge معتبر نیست'):
                tunnelctl.refresh_forward_inventory_for_servers({'edge'},{'edge':{'id':'edge'}})

    def test_managed_server_host_change_rewrites_only_exact_old_ip_forwards_and_queues_mesh(self):
        server={'id':'edge','host':'198.51.100.10','user':'root','identity':'/tmp/key',
                'proxy_server_id':'','proxy_line_id':'','location':'abroad','auto_geoip':0,
                'geoip_host':'','geo_country_code':None,'geo_country_name':None,'geo_city':None,
                'geo_latitude':None,'geo_longitude':None}
        with tunnelctl.db() as connection:
            connection.execute('INSERT INTO servers(id,host,user,identity) VALUES(?,?,?,?)',
                               (server['id'],server['host'],server['user'],server['identity']))
        with patch.object(tunnelctl,'server_rows',return_value=[server]), \
             patch.object(tunnelctl,'ssh_argv',return_value=['ssh']), \
             patch.object(tunnelctl.subprocess,'run',return_value=SimpleNamespace(returncode=0,stdout='',stderr='')), \
             patch.object(tunnelctl,'server_remote',return_value={'items':[]}), \
             patch.object(tunnelctl,'refresh_forward_inventory_for_servers') as refresh, \
             patch.object(tunnelctl,'rewrite_forward_host_backends',return_value={'updated_rules':0,'updated_backends':0,'listeners':0}) as rewrite, \
             patch.object(tunnelctl,'queue_mesh_reconcile') as reconcile:
            result=tunnelctl.update_server_host('edge','203.0.113.10',auto_geoip=False)
        self.assertEqual(result['host'],'203.0.113.10')
        refresh.assert_not_called()
        rewrite.assert_called_once_with('198.51.100.10','203.0.113.10',set(),set(),set())
        reconcile.assert_called_once_with('server-host-changed:edge',urgent=True)


class ForwardRouteLookupChecks(unittest.TestCase):
    def test_remote_none_route_response_is_treated_as_unknown_route(self):
        with patch.object(tunnelctl,'server_rows',return_value=[{'id':'edge'}]), \
             patch.object(tunnelctl,'server_remote',return_value=None):
            self.assertIsNone(tunnelctl._forward_route_device('edge','192.168.247.41'))

    def test_remote_apply_transmits_strict_rule_ids_to_host_validator(self):
        captured={}
        def run(argv,**kwargs):
            captured['remote']=argv[-1]
            return SimpleNamespace(returncode=0,stdout='{"ok":true}',stderr='')
        with patch.object(tunnelctl,'ssh_argv',return_value=['ssh']), \
             patch.object(tunnelctl.subprocess,'run',side_effect=run):
            result=tunnelctl.server_remote({'id':'edge','host':'example','user':'root'},
                                           {'op':'forward-apply','rules':[],'strict_rule_ids':['edited']})
        self.assertTrue(result['ok'])
        self.assertIn('strict_rule_ids',captured['remote'])

    def test_route_lookup_returns_interface_for_valid_ip(self):
        completed=SimpleNamespace(returncode=0,stdout='[{"dev":"bhdf7f9b183ab2"}]')
        with patch.object(privd.shutil,'which',return_value='/usr/sbin/ip'), \
             patch.object(privd.subprocess,'run',return_value=completed) as run:
            result=privd.forward_route_get({'address':'192.168.246.5'})
        self.assertEqual(result,{'ok':True,'reachable':True,'dev':'bhdf7f9b183ab2'})
        self.assertEqual(run.call_args.args[0],['/usr/sbin/ip','-4','-json','route','get','192.168.246.5'])

    def test_route_lookup_treats_no_route_as_unreachable(self):
        with patch.object(privd.subprocess,'run',return_value=SimpleNamespace(returncode=2,stdout='')):
            self.assertEqual(privd.forward_route_get({'address':'192.168.247.41'}),
                             {'ok':True,'reachable':False,'dev':None})

    def test_route_lookup_rejects_non_ip_input(self):
        with self.assertRaisesRegex(ValueError,'invalid route target address'):
            privd.forward_route_get({'address':'not-an-ip'})


if __name__=='__main__':unittest.main()
