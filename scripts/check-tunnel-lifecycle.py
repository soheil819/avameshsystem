#!/usr/bin/env python3
"""Verify two-sided teardown/recreate and rollback without touching host tunnels."""
import copy
import json
import pathlib
import sys
import subprocess
import tempfile
import threading
import types
import unittest
from unittest.mock import patch

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl as t
import tunnel_lifecycle as lifecycle
import profiles
import network
with patch('pwd.getpwnam',return_value=types.SimpleNamespace(pw_uid=0)):
    import privd


class RebuildChecks(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.events=[];self.remote_payloads=[];self.failure_hook=None
        self.old={sid:{'id':'demo','transport':'gre','mode':mode,'kind':'gre','interface':'old0',
                      'inner_local':local,'inner_peer':peer,'mtu':1400}
                  for sid,mode,local,peer in [('local','client','10.250.0.1/30','10.250.0.2/30'),('peer','server','10.250.0.2/30','10.250.0.1/30')]}
        self.live=copy.deepcopy(self.old)
        self.api=types.SimpleNamespace(ID=t.ID,BASE=pathlib.Path(self.tmp.name),NATIVE_PAIR_LOCK=threading.RLock(),
            server_rows=lambda:[{'id':'peer'}],normalize_rebuild_config=t.normalize_rebuild_config,
            tunnel_config=lambda ident:self.call('local','config'),
            validate_tunnel_config=lambda cfg:self.call('local','validate',cfg),
            remove_tunnel_endpoint=lambda ident,**kwargs:self.call('local','delete'),
            create_native=lambda cfg:self.call('local','create',cfg),
            create_instance=lambda cfg:self.call('local','create',cfg),
            find=lambda ident:{'id':ident} if 'local' in self.live else None,
            server_remote=self.remote)

    def tearDown(self):self.tmp.cleanup()

    def call(self,sid,op,cfg=None):
        self.events.append((sid,op,copy.deepcopy(cfg)))
        if self.failure_hook:self.failure_hook(sid,op,cfg)
        if op=='config':return copy.deepcopy(self.live[sid])
        if op=='validate':return {'ok':True}
        if op=='delete':
            self.assertTrue(list((self.api.BASE/'rebuild-journals').glob('*.json')))
            self.live.pop(sid,None);return {'ok':True}
        if op=='create':self.live[sid]=copy.deepcopy(cfg);return {'ok':True}
        if op=='list':return {'items':[{'id':'demo'}] if sid in self.live else []}
        raise AssertionError(op)

    def remote(self,server,payload):
        self.remote_payloads.append(copy.deepcopy(payload))
        op=payload['op']
        return self.call(server['id'],payload['action'] if op=='operate' else op,payload.get('data'))

    def rebuild(self,configs=None):
        return lifecycle.rebuild(self.api,'demo',['local','peer'],configs,'update' if configs else 'restart')

    def test_restart_removes_both_before_creating_either_and_preserves_config(self):
        result=self.rebuild()
        self.assertEqual(['config','config','validate','validate','delete','list','delete','create','create'],[e[1] for e in self.events])
        self.assertEqual(['peer','local'],result['startup_order'])
        self.assertEqual(self.old,self.live)
        self.assertFalse(list((self.api.BASE/'rebuild-journals').glob('*.json')))

    def test_edit_uses_new_configs_only_after_both_ends_are_removed(self):
        new={sid:{**cfg,'interface':'new0','mtu':1300} for sid,cfg in self.old.items()}
        self.rebuild(new)
        self.assertEqual(new,self.live)
        first_create=next(i for i,x in enumerate(self.events) if x[1]=='create')
        self.assertEqual(2,sum(x[1]=='delete' for x in self.events[:first_create]))

    def test_unreachable_peer_never_stops_either_endpoint(self):
        self.failure_hook=lambda sid,op,cfg:(_ for _ in ()).throw(RuntimeError('unreachable')) if sid=='peer' and op=='config' else None
        with self.assertRaisesRegex(RuntimeError,'unreachable'):self.rebuild()
        self.assertEqual(self.old,self.live)
        self.assertFalse(any(x[1]=='delete' for x in self.events))

    def test_invalid_second_config_never_stops_either_endpoint(self):
        self.failure_hook=lambda sid,op,cfg:(_ for _ in ()).throw(ValueError('invalid')) if sid=='peer' and op=='validate' else None
        with self.assertRaisesRegex(ValueError,'invalid'):self.rebuild()
        self.assertEqual(self.old,self.live)

    def test_wrong_peer_addresses_are_rejected_before_teardown(self):
        new=copy.deepcopy(self.old);new['peer']['inner_peer']='10.251.1.1/30'
        with self.assertRaisesRegex(ValueError,'inverse'):self.rebuild(new)
        self.assertFalse(any(x[1]=='delete' for x in self.events))

    def test_unconfirmed_stop_is_not_repeated_in_pair_rollback(self):
        def blocked(sid, op, cfg):
            if (sid,op)==('peer','delete'):
                raise RuntimeError('AVAMESH_NATIVE_STOP_UNCONFIRMED: peer stop still unresolved')
        self.failure_hook=blocked
        with self.assertRaisesRegex(RuntimeError,'AVAMESH_NATIVE_STOP_UNCONFIRMED'):
            self.rebuild()
        self.assertEqual(self.old,self.live)
        lifecycle_events=[(sid,op) for sid,op,_ in self.events if op in ('delete','create')]
        self.assertEqual([('local','delete'),('peer','delete'),('local','create')],lifecycle_events)
        saved=next((self.api.BASE/'rebuild-journals').glob('demo-*.json'))
        self.assertEqual(json.loads(saved.read_text())['phase'],'rollback_incomplete')
        self.assertEqual(saved.stat().st_mode & 0o777,0o600)

    def test_single_update_does_not_retry_an_unconfirmed_stop(self):
        old={'id':'demo','transport':'ipip'}
        reason=RuntimeError('AVAMESH_NATIVE_STOP_UNCONFIRMED: still stopping')
        with patch.object(t,'tunnel_config',return_value=old), \
             patch.object(t,'normalize_rebuild_config',return_value=old), \
             patch.object(t,'validate_tunnel_config'), \
             patch.object(t,'remove_tunnel_endpoint',side_effect=reason) as remove, \
             patch.object(t,'create_native') as create:
            with self.assertRaisesRegex(RuntimeError,'AVAMESH_NATIVE_STOP_UNCONFIRMED'):
                t.update_tunnel(old)
        remove.assert_called_once_with('demo',for_rebuild=True)
        create.assert_not_called()

    def test_failed_second_start_restores_both_old_configs(self):
        new={sid:{**cfg,'mtu':1300} for sid,cfg in self.old.items()}
        self.failure_hook=lambda sid,op,cfg:(_ for _ in ()).throw(RuntimeError('start failed')) if op=='create' and sid=='local' and cfg['mtu']==1300 else None
        with self.assertRaisesRegex(RuntimeError,'هر دو سمت بازگردانده'):self.rebuild(new)
        self.assertEqual(self.old,self.live)

    def test_ike_timeout_keeps_desired_addresses_for_retry_after_successful_rollback(self):
        new=copy.deepcopy(self.old)
        new['local']['inner_local']='10.250.0.5/30';new['local']['inner_peer']='10.250.0.6/30'
        new['peer']['inner_local']='10.250.0.6/30';new['peer']['inner_peer']='10.250.0.5/30'
        new['local']['psk']=new['peer']['psk']='private-test-secret'
        self.failure_hook=lambda sid,op,cfg:(_ for _ in ()).throw(RuntimeError('IKE_INIT timed out after 45s')) if op=='create' and cfg.get('inner_local')=='10.250.0.5/30' and sid=='local' else None
        with self.assertRaisesRegex(RuntimeError,'تنظیم IP دلخواه برای سرور مرکزی امن ذخیره شد'):
            self.rebuild(new)
        self.assertEqual(self.old,self.live)
        pending=lifecycle.pending_update(self.api,'demo')
        self.assertEqual('runtime_failed',pending['phase'])
        self.assertEqual('10.250.0.5/30',pending['desired']['local']['inner_local'])
        self.assertEqual(0o700,(self.api.BASE/'pending-tunnel-updates').stat().st_mode&0o777)
        path=self.api.BASE/'pending-tunnel-updates/demo.json'
        self.assertEqual(0o600,path.stat().st_mode&0o777)
        summary=lifecycle.pending_summary(self.api,'demo')
        self.assertEqual('10.250.0.5/30',summary['desired']['local']['inner_local'])
        self.assertNotIn('private-test-secret',json.dumps(summary))
        inventory=lifecycle.annotate_inventory(self.api,[{'id':'demo','server_id':'local',
            'metadata':{'inner_local':'10.250.0.1/30'},'health':{'state':'up'}}])[0]
        self.assertEqual('10.250.0.1/30',inventory['metadata']['inner_local'])
        self.assertEqual('10.250.0.5/30',inventory['desired_update']['desired_config']['inner_local'])
        self.assertEqual('not_verified_up',inventory['desired_update']['runtime_state'])
        self.assertNotIn('private-test-secret',json.dumps(inventory['desired_update']))

    def test_ike_timeout_and_rollback_failure_keep_desired_state_and_retry_it(self):
        new=copy.deepcopy(self.old)
        new['local']['inner_local']='10.250.0.5/30';new['local']['inner_peer']='10.250.0.6/30'
        new['peer']['inner_local']='10.250.0.6/30';new['peer']['inner_peer']='10.250.0.5/30'
        def fail(sid,op,cfg):
            if op=='create' and cfg.get('inner_local')=='10.250.0.5/30':raise RuntimeError('IKE_INIT timed out after 45s')
            if op=='create' and cfg.get('inner_local')=='10.250.0.2/30' and sid=='peer':raise RuntimeError('Cannot assign requested address')
        self.failure_hook=fail
        with self.assertRaisesRegex(RuntimeError,'بازگردانی ناقص') as raised:self.rebuild(new)
        self.assertIn('تنظیم IP دلخواه برای سرور مرکزی امن ذخیره شد',str(raised.exception))
        pending=lifecycle.pending_update(self.api,'demo')
        self.assertEqual('rollback_incomplete',pending['phase'])
        self.assertEqual('10.250.0.5/30',pending['desired']['local']['inner_local'])
        self.assertTrue(pending['rollback_errors'])
        # A retry starts from the actual current endpoint state and removes the
        # durable pending record only after both desired endpoints are created.
        self.failure_hook=None
        retried=lifecycle.retry_pending(self.api,'demo')
        self.assertTrue(retried['ok'])
        self.assertEqual(new,self.live)
        self.assertIsNone(lifecycle.pending_update(self.api,'demo'))
        self.assertFalse(list((self.api.BASE/'rebuild-journals').glob('demo-*.json')))

    def test_failed_cleanup_never_starts_new_configuration(self):
        count=[0]
        def fail(sid,op,cfg):
            if sid=='peer' and op=='delete' and not count[0]:count[0]+=1;raise RuntimeError('cleanup failed')
        self.failure_hook=fail
        new={sid:{**cfg,'mtu':1300} for sid,cfg in self.old.items()}
        with self.assertRaisesRegex(RuntimeError,'cleanup failed'):self.rebuild(new)
        self.assertEqual(self.old,self.live)
        self.assertFalse(any(e[1]=='create' and e[2]['mtu']==1300 for e in self.events))

    def test_rollback_failure_keeps_private_recovery_journal(self):
        self.failure_hook=lambda sid,op,cfg:(_ for _ in ()).throw(RuntimeError('start failed')) if op=='create' else None
        with self.assertRaisesRegex(RuntimeError,'بازگردانی ناقص'):self.rebuild()
        journal=next((self.api.BASE/'rebuild-journals').glob('*.json'))
        self.assertEqual(0o600,journal.stat().st_mode&0o777)
        saved=json.loads(journal.read_text());self.assertEqual(self.old,saved['previous'])

    def test_backhaul_reuses_secret_paths_and_ownership(self):
        self.old={sid:{'id':'demo','transport':'backhaul','mode':mode,'carrier':'tun','encapsulation':'ipx',
                  'secret_file':'/etc/backhaul/secrets/demo.psk','secret_managed':True,'manager':'Backhaul','tun_name':'bh9'}
                  for sid,mode in [('local','client'),('peer','server')]}
        self.live=copy.deepcopy(self.old);self.rebuild()
        for cfg in self.live.values():
            self.assertTrue(cfg['secret_managed'])
            self.assertEqual('/etc/backhaul/secrets/demo.psk',cfg['secret_file'])
            self.assertNotIn('manager',cfg)
        self.assertFalse(any(e[1]=='secret' for e in self.events))
        self.assertTrue(any(p.get('for_rebuild') is True for p in self.remote_payloads if p.get('action')=='delete'))

    def test_pango_pair_failure_is_journaled_and_retryable_even_if_failed_call_applied(self):
        self.old={sid:{'id':'demo','transport':'pango','mode':mode,'pango_type':'ipsec',
                       'pango_transport':'udp','outer_peer':'192.0.2.1','interface':'pg0',
                       'tun_local':local,'tun_remote':peer,'psk':'private-test-secret'}
                  for sid,mode,local,peer in [('local','client','10.250.0.1/30','10.250.0.2/30'),
                                               ('peer','server','10.250.0.2/30','10.250.0.1/30')]}
        self.live=copy.deepcopy(self.old)
        self.api.create_pango_endpoint=lambda cfg,replace=False:self.call('local','create',cfg)
        self.api.normalize_rebuild_config=t.normalize_rebuild_config
        self.api.startup_order=lifecycle.startup_order
        new={sid:{**cfg,'outer_peer':'198.51.100.27'} for sid,cfg in self.old.items()}
        fail={'once':True}
        def pango_remote(server,payload):
            sid=server['id']
            if payload['op']=='list':return {'items':[{'id':'demo'}] if sid in self.live else []}
            if payload['op']=='config':return copy.deepcopy(self.live[sid])
            if payload['op']=='validate':return {'ok':True}
            if payload['op']=='operate' and payload['action']=='delete':
                self.assertEqual({'op':'operate','id':'demo','action':'delete'},payload)
                return self.call(sid,'delete')
            if payload['op']=='pango' and payload['action']=='create':
                cfg=copy.deepcopy(payload['config'])
                self.events.append((sid,'create',cfg))
                self.live[sid]=cfg
                if sid=='peer' and cfg['outer_peer']=='198.51.100.27' and fail['once']:
                    fail['once']=False
                    raise RuntimeError('Pango acknowledgement lost after apply')
                return {'ok':True}
            raise AssertionError(payload)
        self.api.server_remote=pango_remote
        self.api.validate_tunnel_config=lambda cfg:{'ok':True}
        with self.assertRaisesRegex(RuntimeError,'retry-update'):
            lifecycle.rebuild(self.api,'demo',['local','peer'],new,'update')
        pending=lifecycle.pending_update(self.api,'demo')
        self.assertEqual('runtime_failed',pending['phase'])
        self.assertEqual('198.51.100.27',pending['desired']['local']['outer_peer'])
        self.assertEqual(self.old,self.live)
        retried=lifecycle.retry_pending(self.api,'demo')
        self.assertTrue(retried['ok'])
        self.assertEqual(new,self.live)
        self.assertIsNone(lifecycle.pending_update(self.api,'demo'))

    def test_duplicate_or_missing_endpoint_is_rejected(self):
        for ids in ([],['local'],['local','local'],['local','other'],['local',{}]):
            with self.assertRaises(ValueError):lifecycle.rebuild(self.api,'demo',ids)
        self.assertEqual([],self.events)


class ProfileCleanupChecks(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.base=pathlib.Path(self.tmp.name)
        (self.base/'network').mkdir();self.path=self.base/'network/native-demo.json'
        self.cfg={'kind':'gre','interface':'tn9','inner_local':'10.250.0.1/30','inner_peer':'10.250.0.2/30','outer_local':'192.0.2.1','outer_peer':'192.0.2.2','mtu':1400}
        self.path.write_text(json.dumps(self.cfg));self.events=[]
        def path(value):return self.base if str(value)=='/etc/tunnelmgr' else pathlib.Path(value)
        self.patch=patch.object(profiles,'Path',side_effect=path);self.patch.start()

    def tearDown(self):self.patch.stop();self.tmp.cleanup()

    def test_delete_cleans_inactive_service_before_removing_config(self):
        def run(args,**kw):self.events.append(args);return types.SimpleNamespace(returncode=0,stdout='',stderr='')
        def cleanup(*args):
            self.assertTrue(self.path.exists());self.events.append('cleanup')
            self.assertEqual(('native-demo'),args[2])
        with patch.object(profiles.subprocess,'run',side_effect=run),patch.object(profiles,'apply',side_effect=cleanup),patch.object(profiles,'verify_tunnel_link'),patch.object(profiles,'remove_managed_link') as remove:
            self.assertTrue(profiles.manage({'group':'network','action':'delete'},'native-demo')['ok'])
        self.assertEqual(['systemctl','disable','--now','tunnelmgr-network@native-demo.service'],self.events[0])
        self.assertEqual('cleanup',self.events[1]);remove.assert_called_once_with('tn9','gre')
        self.assertFalse(self.path.exists())

    def test_stop_failure_preserves_old_profile_and_never_deletes_interface(self):
        with patch.object(profiles.subprocess,'run',return_value=types.SimpleNamespace(returncode=1,stderr='stop failed')),patch.object(profiles,'apply') as apply,patch.object(profiles,'verify_tunnel_link'),patch.object(profiles,'remove_managed_link') as remove:
            with self.assertRaisesRegex(RuntimeError,'stop failed'):profiles.manage({'group':'network','action':'delete'},'native-demo')
        self.assertTrue(self.path.exists());apply.assert_not_called();remove.assert_not_called()

    def test_unverified_link_is_rejected_before_stopping_the_service(self):
        with patch.object(profiles,'verify_tunnel_link',side_effect=ValueError('physical interface')),patch.object(profiles.subprocess,'run') as run:
            with self.assertRaisesRegex(ValueError,'physical'):profiles.manage({'group':'network','action':'delete'},'native-demo')
        run.assert_not_called();self.assertTrue(self.path.exists())

    def _ipip_fixture(self):
        self.cfg['kind']='ipip'
        self.path.write_text(json.dumps(self.cfg))
        guards=self.base/'native-stop-guards'
        guards.mkdir()
        return guards

    @staticmethod
    def _unit_state(active='inactive', sub='dead', result='success', control=0):
        return types.SimpleNamespace(returncode=0,stderr='',stdout=(
            f'ActiveState={active}\nSubState={sub}\nResult={result}\nControlPID={control}\nMainPID=0\n'))

    def test_ipip_kernel_stop_timeout_cannot_remove_config_or_be_retried(self):
        guards=self._ipip_fixture()
        unit='tunnelmgr-network@native-demo.service'
        marker=guards/'tn9'
        def run(args,**kw):
            if args[1]=='show':
                return self._unit_state('active','exited')
            self.assertEqual(args,['systemctl','stop',unit])
            self.assertTrue(marker.exists())
            self.assertTrue(self.path.exists())
            # Linux can already hide the device, even though its unregister
            # is still pending. No /sys/class/net/tn9 is needed in this fixture.
            raise subprocess.TimeoutExpired(args,45)
        with patch.object(profiles,'_NATIVE_STOP_GUARDS',guards), \
             patch.object(profiles.subprocess,'run',side_effect=run) as command, \
             patch.object(profiles,'verify_tunnel_link'),patch.object(profiles,'apply') as apply:
            with self.assertRaisesRegex(RuntimeError,'AVAMESH_NATIVE_STOP_UNCONFIRMED'):
                profiles.manage({'group':'network','action':'delete'},'native-demo')
            self.assertEqual(command.call_count,2)
            for verb in ('restart','delete','start','stop'):
                with self.assertRaisesRegex(RuntimeError,'AVAMESH_NATIVE_STOP_UNCONFIRMED'):
                    profiles.manage({'group':'network','action':verb},'native-demo')
            with self.assertRaisesRegex(RuntimeError,'AVAMESH_NATIVE_STOP_UNCONFIRMED'):
                profiles.manage({'group':'network','action':'create','config':self.cfg},'native-renamed')
            self.assertEqual(command.call_count,2)
            self.assertEqual(profiles.manage({'group':'network','action':'read'},'native-demo')['config'],self.cfg)
            apply.assert_not_called()
        self.assertTrue(marker.is_file())
        self.assertEqual(json.loads(self.path.read_text()),self.cfg)

    def test_ipip_already_failed_stop_does_not_attempt_teardown(self):
        guards=self._ipip_fixture()
        with patch.object(profiles,'_NATIVE_STOP_GUARDS',guards), \
             patch.object(profiles.subprocess,'run',return_value=self._unit_state('failed','failed','timeout')) as command:
            with self.assertRaisesRegex(RuntimeError,'AVAMESH_NATIVE_STOP_UNCONFIRMED'):
                profiles.manage({'group':'network','action':'delete'},'native-demo')
            self.assertEqual(command.call_count,1)
        self.assertTrue(self.path.exists())

    def test_ipip_stop_success_without_idle_unit_keeps_profile_and_guard(self):
        guards=self._ipip_fixture()
        values=[self._unit_state('active','exited'), self._unit_state(),
                self._unit_state('deactivating','stop-sigterm',control=42)]
        with patch.object(profiles,'_NATIVE_STOP_GUARDS',guards), \
             patch.object(profiles.subprocess,'run',side_effect=values),patch.object(profiles,'verify_tunnel_link'):
            with self.assertRaisesRegex(RuntimeError,'AVAMESH_NATIVE_STOP_UNCONFIRMED'):
                profiles.manage({'group':'network','action':'delete'},'native-demo')
        self.assertTrue(self.path.exists())
        self.assertTrue((guards/'tn9').is_file())

    def test_ipip_clean_stop_is_verified_before_disabling_and_deleting(self):
        guards=self._ipip_fixture()
        marker=guards/'tn9'
        seen=[]
        def run(args,**kw):
            seen.append(args[1])
            self.assertTrue(self.path.exists())
            if seen==['show']:return self._unit_state('active','exited')
            if args[1] in ('stop','show'):
                self.assertTrue(marker.exists())
            return self._unit_state()
        with patch.object(profiles,'_NATIVE_STOP_GUARDS',guards), \
             patch.object(profiles.subprocess,'run',side_effect=run),patch.object(profiles,'verify_tunnel_link'), \
             patch.object(profiles,'apply') as apply:
            self.assertTrue(profiles.manage({'group':'network','action':'delete'},'native-demo')['ok'])
            apply.assert_not_called()
        self.assertEqual(seen,['show','stop','show','disable'])
        self.assertFalse(marker.exists())
        self.assertFalse(self.path.exists())

    def test_ipsec_removes_the_host_address_not_the_original_subnet_mask(self):
        cfg={**self.cfg,'kind':'ipsec-ikev2'}
        with patch('ike_runtime.require_system_ike'), \
             patch.object(network.subprocess,'run',return_value=types.SimpleNamespace(returncode=0)) as run:
            network.apply(cfg,False,'native-demo')
        self.assertTrue(any(c.args[0]==['/usr/sbin/ip','address','del','10.250.0.1/32','dev','lo'] for c in run.call_args_list))

    def test_l2tp_missing_resources_are_idempotent_but_other_errors_are_not(self):
        with patch.object(network.subprocess,'run',return_value=types.SimpleNamespace(returncode=1,stderr='RTNETLINK answers: No such device')):
            network.remove_l2tp('session','tunnel_id','1','session_id','2')
        with patch.object(network.subprocess,'run',return_value=types.SimpleNamespace(returncode=1,stderr='Operation not permitted')):
            with self.assertRaisesRegex(RuntimeError,'permitted'):network.remove_l2tp('tunnel','tunnel_id','1')

    def test_l2tp_driver_is_verified_through_session_when_linkinfo_is_missing(self):
        exists=lambda p:str(p)=='/sys/class/net/l2x'
        results=[types.SimpleNamespace(returncode=0,stdout='[{"ifname":"l2x"}]'),
                 types.SimpleNamespace(returncode=0,stdout='[{"interface":"l2x","session_id":1}]')]
        with patch.object(pathlib.Path,'exists',autospec=True,side_effect=exists),patch.object(network.subprocess,'run',side_effect=results):
            network.verify_tunnel_link('l2x','l2tpv3')

    def test_openvpn_dco_link_is_owned_but_other_link_types_remain_rejected(self):
        exists=lambda p:str(p)=='/sys/class/net/ovpn0'
        result=types.SimpleNamespace(returncode=0,stdout='[{"ifname":"ovpn0","linkinfo":{"info_kind":"ovpn"}}]')
        with patch.object(pathlib.Path,'exists',autospec=True,side_effect=exists),patch.object(network.subprocess,'run',return_value=result):
            network.verify_tunnel_link('ovpn0','openvpn')
            with self.assertRaisesRegex(ValueError,'does not match gre'):
                network.verify_tunnel_link('ovpn0','gre')

    def test_auxiliary_vpn_stop_failure_is_not_ignored(self):
        results=[types.SimpleNamespace(returncode=1,stderr='stop failed'),
                 types.SimpleNamespace(returncode=0,stdout='LoadState=loaded\nActiveState=active')]
        with patch.object(network.subprocess,'run',side_effect=results):
            with self.assertRaisesRegex(RuntimeError,'stop failed'):network.stop_tunnel_unit('test-vpn.service')

    def test_never_created_auxiliary_vpn_unit_is_safe_to_clean(self):
        results=[types.SimpleNamespace(returncode=1,stderr='not found'),
                 types.SimpleNamespace(returncode=0,stdout='LoadState=not-found\nActiveState=inactive')]
        with patch.object(network.subprocess,'run',side_effect=results):network.stop_tunnel_unit('test-vpn.service')


class BackhaulCleanupChecks(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=pathlib.Path(self.tmp.name)
        def path(value):return pathlib.Path(value) if str(value).startswith(str(self.root)) else self.root/str(value).lstrip('/')
        self.patch=patch.object(privd,'Path',side_effect=path);self.patch.start()
        self.config=self.root/'etc/backhaul/demo.toml';self.unit=self.root/'etc/systemd/system/backhaul-demo.service'
        self.state=self.root/'var/lib/backhaul-manager/state.json'
        for f in (self.config,self.unit,self.state):f.parent.mkdir(parents=True,exist_ok=True)
        self.config.write_text('[tun]\nname = "bh9"\n');self.unit.write_text('managed')
        self.state.write_text(json.dumps({'tunnels':{'demo':{}}}))

    def tearDown(self):self.patch.stop();self.tmp.cleanup()

    def invoke(self,args,**kwargs):
        if args[0]=='delete':
            self.config.unlink();self.unit.unlink();self.state.write_text('{"tunnels":{}}')
        return types.SimpleNamespace(returncode=0,stdout='',stderr='')

    def test_unit_files_are_removed_before_interface_and_no_secret_is_deleted(self):
        def remove(name,kind):
            self.assertFalse(self.config.exists());self.assertFalse(self.unit.exists())
            self.assertEqual(('bh9','backhaul'),(name,kind))
        with patch.object(privd,'invoke',side_effect=self.invoke),patch.object(privd,'verify_tunnel_link'),patch.object(privd,'remove_managed_link',side_effect=remove):
            self.assertTrue(privd.delete_backhaul('demo')['ok'])
        self.assertFalse(list(self.root.glob('var/lib/backhaul-manager/removals/*.json')))

    def test_failed_interface_cleanup_is_retryable_after_unit_and_config_are_gone(self):
        with patch.object(privd,'invoke',side_effect=self.invoke),patch.object(privd,'verify_tunnel_link'),patch.object(privd,'remove_managed_link',side_effect=[RuntimeError('busy'),None]) as cleanup:
            with self.assertRaisesRegex(RuntimeError,'busy'):privd.delete_backhaul('demo')
            self.assertFalse(self.config.exists())
            self.assertTrue(privd.delete_backhaul('demo')['ok'])
        self.assertEqual(2,cleanup.call_count)

    def test_unowned_config_never_stops_service_or_removes_interface(self):
        with patch.object(privd,'invoke',return_value=types.SimpleNamespace(returncode=1,stdout='',stderr='unowned')) as invoke,patch.object(privd,'remove_managed_link') as remove:
            with self.assertRaisesRegex(RuntimeError,'unowned'):privd.delete_backhaul('demo')
        invoke.assert_called_once_with(['status','demo'],timeout=15)
        remove.assert_not_called();self.assertTrue(self.config.exists())

    def test_actual_owned_secret_is_preserved_without_returning_its_value(self):
        secret='test-actual-owned-backhaul-secret'
        self.config.write_text('[tun]\nname = "bh9"\n[security]\ntoken = "'+secret+'"\n')
        with patch.object(privd,'invoke',side_effect=self.invoke):result=privd.preserve_backhaul_secret('demo')
        path=pathlib.Path(result['secret_file'])
        self.assertEqual(secret,path.read_text().strip());self.assertEqual(0o600,path.stat().st_mode&0o777)
        self.assertNotIn(secret,json.dumps(result))


if __name__=='__main__':unittest.main(verbosity=2)
