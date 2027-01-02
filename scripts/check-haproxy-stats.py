#!/usr/bin/env python3
"""Check managed HAProxy stats/exporter without using host configuration."""
import json,pathlib,sys,tempfile,types,unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock, patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
import haproxy_stats as stats
with patch('pwd.getpwnam',return_value=types.SimpleNamespace(pw_uid=0)):
    import privd
import tunnelctl


INSTALLED_RULE = """frontend tm_fwd_unmanaged
    bind 0.0.0.0:8030
# BEGIN TUNNELMGR FORWARDS

defaults
    mode tcp

frontend tm_fwd_from-controller
    bind [2001:db8::7]:8443
    bind 127.0.0.1:8443
    default_backend tm_pool_from-controller
backend tm_pool_from-controller
    balance source
    hash-type consistent
    server path1_mesh_east [fd00::2]:443 check backup
    server path2_west 10.40.0.2:443 check

# END TUNNELMGR FORWARDS
# BEGIN AVATUN HAPROXY STATS
    stats auth user:secret
# END AVATUN HAPROXY STATS
"""


class StatsChecks(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name)
        # Isolate all traffic status reads from real application state.
        for key,value in (('BASE',self.root/'panel'),('DB',self.root/'panel'/'state.sqlite3')):
            replacement=patch.object(tunnelctl,key,value);replacement.start();self.addCleanup(replacement.stop)
        self.settings=self.root/'haproxy-stats.json'
        self.patch=patch.object(stats,'SETTINGS',self.settings);self.patch.start()
        self.lock_patch=patch.object(privd,'HAPROXY_CONFIG_LOCK',self.root/'haproxy-config.lock');self.lock_patch.start()
        self.account_patch=patch.object(privd.pwd,'getpwnam',return_value=types.SimpleNamespace(pw_gid=0));self.account_patch.start()
        # The suite tests temporary files on both Mac and Linux, without root.
        self.chown_patch=patch.object(privd.os,'chown');self.chown_patch.start()

    def tearDown(self):self.chown_patch.stop();self.account_patch.stop();self.lock_patch.stop();self.patch.stop();self.tmp.cleanup()

    def test_contains_all_requested_statistics_and_exporter_options(self):
        text=stats.append_block('global\n  daemon\n')
        for option in ('frontend haproxy_stats','bind 0.0.0.0:18404','mode http','stats enable',
                       'stats uri /stats','stats refresh 5s','stats show-legends','stats show-node',
                       'stats auth admin:','http-request use-service prometheus-exporter if { path /metrics }'):
            self.assertIn(option,text)

    def test_reapplying_updates_one_block_and_preserves_user_config(self):
        original='global\n  daemon\nfrontend owned_by_user\n  bind 127.0.0.1:9000\n'
        once=stats.append_block(original);twice=stats.append_block(once)
        self.assertEqual(once,twice);self.assertEqual(1,twice.count('frontend haproxy_stats'))
        self.assertIn(original.rstrip(),twice)

    def test_credentials_are_persistent_private_runtime_data(self):
        first=stats.settings();self.assertEqual(first,stats.settings())
        self.assertEqual(0o600,self.settings.stat().st_mode&0o777)
        self.assertGreaterEqual(len(first['password']),24)

    def test_custom_runtime_credentials_are_used_exactly(self):
        self.settings.write_text('{"username":"admin","password":"test-runtime-password"}')
        self.assertIn('stats auth admin:test-runtime-password',stats.append_block('global\n'))

    def test_injected_credentials_are_rejected(self):
        self.settings.write_text('{"username":"admin","password":"bad\\nfrontend injection"}')
        with self.assertRaises(ValueError):stats.append_block('global\n')

    def test_unmanaged_stats_frontend_and_partial_markers_are_not_overwritten(self):
        for original in ('frontend haproxy_stats\n  bind :9999\n',stats.BEGIN+'\nunfinished'):
            with self.assertRaises(ValueError):stats.append_block(original)

    def test_statistics_remain_available_with_no_forwarding_rules(self):
        cfg=self.root/'haproxy.cfg';cfg.write_text('global\n  daemon\n')
        path=lambda value:cfg if str(value)=='/etc/haproxy/haproxy.cfg' else pathlib.Path(value)
        with patch.object(privd,'Path',side_effect=path),patch.object(privd.shutil,'which',return_value='/usr/sbin/haproxy'),patch.object(privd.subprocess,'run',return_value=types.SimpleNamespace(returncode=0)),patch.object(privd,'haproxy_commit') as commit:
            result=privd.haproxy_apply({'action':'apply','rules':[]})
        self.assertTrue(result['active']);self.assertIn('frontend haproxy_stats',commit.call_args.args[0])

    def test_ensure_stats_preserves_existing_managed_forward_block(self):
        cfg=self.root/'haproxy.cfg'
        cfg.write_text('global\n  daemon\n# BEGIN TUNNELMGR FORWARDS\nfrontend tm_fwd_test\n  bind :2053\n# END TUNNELMGR FORWARDS\n')
        path=lambda value:cfg if str(value)=='/etc/haproxy/haproxy.cfg' else pathlib.Path(value)
        with patch.object(privd,'Path',side_effect=path),patch.object(privd.subprocess,'run',return_value=types.SimpleNamespace(returncode=0)),patch.object(privd,'haproxy_commit') as commit:
            privd.haproxy_apply({'action':'ensure-stats'})
        text=commit.call_args.args[0]
        self.assertIn('frontend tm_fwd_test',text);self.assertIn('frontend haproxy_stats',text)

    def test_concurrent_stats_updates_are_serialized_and_use_distinct_temp_files(self):
        original=('global\n  daemon\nfrontend user_owned\n  bind 127.0.0.1:9011\n'
                  '# BEGIN TUNNELMGR FORWARDS\nfrontend tm_fwd_saved\n  bind :2053\n'
                  '# END TUNNELMGR FORWARDS\n')
        cfg=self.root/'haproxy.cfg';cfg.write_text(original)
        path=lambda value:cfg if str(value)=='/etc/haproxy/haproxy.cfg' else pathlib.Path(value)
        success=types.SimpleNamespace(returncode=0,stdout='',stderr='')
        with patch.object(privd,'Path',side_effect=path),patch.object(privd.subprocess,'run',return_value=success):
            with ThreadPoolExecutor(max_workers=2) as pool:
                results=list(pool.map(lambda _:privd.haproxy_apply({'action':'ensure-stats'}),range(2)))
        self.assertTrue(all(result['ok'] for result in results))
        text=cfg.read_text()
        self.assertEqual(1,text.count('frontend haproxy_stats'))
        self.assertIn('frontend user_owned',text)
        self.assertIn('frontend tm_fwd_saved',text)
        self.assertEqual([],list(self.root.glob('.haproxy.cfg.avatun.*')))


    def test_inventory_only_recovers_managed_listeners(self):
        rules=stats.managed_rules(INSTALLED_RULE)
        self.assertEqual([rule['id'] for rule in rules],['from-controller'])
        rule=rules[0]
        self.assertEqual((rule['listen_ip'],rule['listen_port'],rule['algorithm']),('2001:db8::7',8443,'consistent'))
        self.assertEqual(rule['backends'],[
            {'runtime_id':'mesh_east','address':'fd00::2','port':443,'role':'backup'},
            {'runtime_id':'west','address':'10.40.0.2','port':443,'role':'primary'},
        ])
        self.assertNotIn('secret',str(rule))
        self.assertEqual(stats.managed_rules('frontend custom\n    bind 127.0.0.1:9000'),[])
        with self.assertRaises(ValueError):stats.managed_rules(INSTALLED_RULE.replace(stats.FORWARDS_END,''))

    def test_local_status_matches_installed_rules_to_live_haproxy_stats(self):
        cfg=self.root/'haproxy.cfg';cfg.write_text(INSTALLED_RULE)
        stats.settings()
        data=(b'# pxname,svname,status,bin,bout,\n'
              b'tm_fwd_from-controller,FRONTEND,OPEN,321,654,\n'
              b'tm_pool_from-controller,path1_mesh_east,DOWN,0,0,\n'
              b'tm_pool_from-controller,path2_west,UP,0,0,\n')
        path=lambda value:cfg if str(value)=='/etc/haproxy/haproxy.cfg' else pathlib.Path(value)
        client=Mock()
        client.getresponse.return_value.status=200
        client.getresponse.return_value.read.return_value=data
        success=types.SimpleNamespace(returncode=0,stdout='active',stderr='')
        with patch.object(privd,'Path',side_effect=path),patch.object(privd.subprocess,'run',return_value=success),patch.object(privd.http.client,'HTTPConnection',return_value=client):
            status=privd.haproxy_apply({'action':'status','include_rules':True})
        self.assertTrue(status['inventory_available'])
        self.assertTrue(status['stats_available'])
        self.assertEqual(status['listeners'],{'from-controller':'OPEN'})
        self.assertEqual(status['paths'],{'from-controller':{'mesh_east':'DOWN','west':'UP'}})
        self.assertEqual(status['forwards']['from-controller'],{'bytes_in':321,'bytes_out':654})
        self.assertEqual(status['runtime_rules'][0]['id'],'from-controller')
        self.assertEqual(cfg.read_text(),INSTALLED_RULE)
        client.close.assert_called_once()

    def test_local_apply_cannot_overwrite_controller_installed_rules(self):
        cfg=self.root/'haproxy.cfg';cfg.write_text(INSTALLED_RULE)
        path=lambda value:cfg if str(value)=='/etc/haproxy/haproxy.cfg' else pathlib.Path(value)
        with patch.object(privd,'Path',side_effect=path),patch.object(privd.shutil,'which',return_value='/usr/sbin/haproxy'),patch.object(privd,'haproxy_commit') as commit:
            with self.assertRaisesRegex(ValueError,'پنل دیگری'):
                privd.haproxy_apply({'action':'apply','rules':[],'known_rule_ids':[]})
            commit.assert_not_called()
        self.assertEqual(cfg.read_text(),INSTALLED_RULE)

    def test_edit_can_drop_an_unmodified_unreachable_ipx_rule(self):
        cfg=self.root/'haproxy.cfg';cfg.write_text('global\n  daemon\n')
        path=lambda value:cfg if str(value)=='/etc/haproxy/haproxy.cfg' else pathlib.Path(value)
        metadata={
            'toger1':{'carrier':'tun','encapsulation':'ipx','tun_name':'bhdf7f9b183ab2'},
            'regular':{'transport':'wireguard','tun_remote':'10.8.0.2/30'},
        }
        class FakeDB:
            def __enter__(self):return self
            def __exit__(self,*args):return False
            def execute(self,query,params):self.ident=params[0];return self
            def fetchone(self):return (json.dumps(metadata[self.ident]),)
        rules=[
            {'id':'edited','listen_ip':'0.0.0.0','listen_port':443,'backend_port':8443,
             'algorithm':'leastconn','backends':[{'tunnel_id':'regular','address':'10.8.0.2'}]},
            {'id':'other','listen_ip':'0.0.0.0','listen_port':444,'backend_port':8444,
             'algorithm':'leastconn','backends':[{'tunnel_id':'toger1','address':'192.168.247.41'}]},
        ]
        def run(args,**kwargs):
            if 'route' in args:return types.SimpleNamespace(returncode=0,stdout='[{"dev":"eth0"}]',stderr='')
            return types.SimpleNamespace(returncode=1,stdout='',stderr='')
        with patch.object(privd,'Path',side_effect=path), \
             patch.object(privd.shutil,'which',side_effect=lambda name:'/usr/sbin/haproxy' if name=='haproxy' else '/usr/sbin/ip'), \
             patch.object(privd.subprocess,'run',side_effect=run), \
             patch.object(privd.sqlite3,'connect',side_effect=lambda *args,**kwargs:FakeDB()), \
             patch.object(privd,'haproxy_commit') as commit:
            result=privd._haproxy_apply({'action':'apply','rules':rules,'strict_rule_ids':['edited']})
        generated=commit.call_args.args[0]
        self.assertIn('frontend tm_fwd_edited',generated)
        self.assertIn('server path1_regular 10.8.0.2:8443',generated)
        self.assertNotIn('frontend tm_fwd_other',generated)
        self.assertEqual(result['skipped_ipx_backends'],[
            {'rule_id':'other','tunnel_id':'toger1','address':'192.168.247.41'}])

    def test_selected_current_ipx_peer_still_requires_a_route_through_tun(self):
        cfg=self.root/'haproxy.cfg';cfg.write_text('global\n  daemon\n')
        path=lambda value:cfg if str(value)=='/etc/haproxy/haproxy.cfg' else pathlib.Path(value)
        class FakeDB:
            def __enter__(self):return self
            def __exit__(self,*args):return False
            def execute(self,*args):return self
            def fetchone(self):return (json.dumps({'carrier':'tun','encapsulation':'ipx','tun_name':'bhdf7f9b183ab2'}),)
        def run(args,**kwargs):
            if 'route' in args:return types.SimpleNamespace(returncode=0,stdout='[{"dev":"eth0"}]',stderr='')
            return types.SimpleNamespace(returncode=1,stdout='',stderr='')
        rules=[{'id':'edited','listen_ip':'0.0.0.0','listen_port':443,'backend_port':8443,
                'algorithm':'leastconn','backends':[{'tunnel_id':'toger1','address':'192.168.246.5'}]}]
        with patch.object(privd,'Path',side_effect=path), \
             patch.object(privd.shutil,'which',side_effect=lambda name:'/usr/sbin/haproxy' if name=='haproxy' else '/usr/sbin/ip'), \
             patch.object(privd.subprocess,'run',side_effect=run), \
             patch.object(privd.sqlite3,'connect',side_effect=lambda *args,**kwargs:FakeDB()), \
             patch.object(privd,'haproxy_commit') as commit:
            with self.assertRaisesRegex(ValueError,'must be reachable through tunnel interface bhdf7f9b183ab2'):
                privd._haproxy_apply({'action':'apply','rules':rules,'strict_rule_ids':['edited']})
        commit.assert_not_called()

    def test_panel_status_scopes_rules_and_only_adds_installed_rows_locally(self):
        configured=[{'id':'local-only','server_id':'local'},
                    {'id':'same-id','server_id':'local','enabled':False},
                    {'id':'written-elsewhere','server_id':'edge-b'}]
        live={'runtime_rules':[{'id':'from-controller'},{'id':'same-id'}],
              'inventory_available':True,'active':True,'listeners':{'from-controller':'OPEN'}}
        with patch.object(tunnelctl,'forward_service_status',side_effect=lambda *args,**kwargs:dict(live)),patch.object(tunnelctl,'forward_rows',return_value=configured),patch.object(tunnelctl,'traffic_totals',return_value=None):
            local=tunnelctl.forward_status_payload('local')
            remote=tunnelctl.forward_status_payload('edge-b')
        self.assertTrue(local['read_only'])
        self.assertEqual([row['id'] for row in local['items']],['local-only','same-id','from-controller'])
        self.assertTrue(local['items'][2]['runtime_only'])
        self.assertEqual(local['items'][2]['listener_status'],'OPEN')
        self.assertNotIn('runtime_only',local['items'][1])
        self.assertNotIn('runtime_rules',local['service'])
        self.assertFalse(remote['read_only'])
        self.assertEqual([row['id'] for row in remote['items']],['written-elsewhere'])

    def test_stats_status_does_not_create_missing_credentials(self):
        with self.assertRaises(FileNotFoundError):stats.settings(create=False)
        self.assertFalse(self.settings.exists())


if __name__=='__main__':unittest.main(verbosity=2)
