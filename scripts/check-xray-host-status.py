#!/usr/bin/env python3
"""Check sanitized node-local Xray status and configuration ownership without touching live services."""
import base64
import ipaddress
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tunnelmgr'))
import tunnelctl as panel
import xray_profiles as xray
with patch('pwd.getpwnam', return_value=types.SimpleNamespace(pw_uid=0)):
    import privd


class XrayHostStatus(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.secret = 'fixture-private-password'
        self.line = xray.parse_link('tester', f'trojan://{self.secret}@relay.example:443?security=tls')
        self.line['socks_port'] = 23000
        self.rule = {'id':'forward-edge','line_id':'tester','listen_ip':'::','listen_port':9876,
                     'target_host':'destination.example','target_port':5060,'network':'udp'}
        self.config = xray.build_config([self.line], forwards=[self.rule])
        self.file = self.base / 'config.json'
        self.file.write_text(json.dumps(self.config))
        for module, key, value in (
            (privd, 'XRAY_CONFIG_DIR', self.base), (privd, 'XRAY_CONFIG_LOCK', self.base / 'xray.lock'),
            (panel, 'BASE', self.base), (panel, 'DB', self.base / 'panel.sqlite3'),
        ):
            replacement = patch.object(module,key,value)
            replacement.start()
            self.addCleanup(replacement.stop)

    def test_installed_foreign_line_and_forward_are_sanitized(self):
        result = xray.read_installed_inventory(self.file)
        self.assertEqual(result['lines'],[{'id':'tester','protocol':'trojan','address':'relay.example','port':443}])
        self.assertEqual(result['forwards'],[self.rule])
        self.assertNotIn(self.secret,json.dumps(result))
        self.assertNotIn('streamSettings',json.dumps(result))

    def test_all_supported_line_types_and_local_socks(self):
        vmess = base64.b64encode(json.dumps({'add':'vm.example','port':'8443','id':'fixture-uuid'}).encode()).decode()
        lines = [xray.parse_link('vl','vless://fixture-vless@vl.example:443'),xray.parse_link('vm','vmess://'+vmess)]
        for i, line in enumerate(lines):line['socks_port'] = 23100+i
        result = xray.installed_inventory(xray.build_config(lines,ssh_lines=['vm','vl']))
        self.assertEqual([(line['protocol'],line['socks_port']) for line in result['lines']],[('vless',23100),('vmess',23101)])
        self.assertNotIn('fixture-',json.dumps(result))

    def test_unsupported_dns_profiles_fail_closed_without_installing_or_echoing(self):
        marker='fixture-private-marker'
        for scheme in ('masterdns','MasterDNSVPN','cottendns','stormdns','dnst'):
            with self.subTest(scheme=scheme),patch.object(panel,'_install_proxy_line') as install:
                # URL is synthetic and never resolves; no client or transport is started.
                with self.assertRaisesRegex(ValueError,'DNS tunnel profiles are not supported') as rejected:
                    panel.create_proxy_line('fixture',f'{scheme}://{marker}@invalid.example')
                install.assert_not_called()
                self.assertNotIn(marker,str(rejected.exception))

    def test_shadowsocks_syntax_is_redacted_and_does_not_install(self):
        marker='fixture-ss-private'
        encoded=base64.urlsafe_b64encode(f'aes-128-gcm:{marker}'.encode()).decode().rstrip('=')
        valid=[f'ss://{encoded}@invalid.example:443#private-label',f'ss://aes-256-gcm:{marker}@invalid.example:443']
        for link in valid:
            with self.subTest(format=link.split(':',1)[0]),patch.object(panel,'_install_proxy_line') as install:
                self.assertEqual({'protocol':'shadowsocks','syntax_valid':True,'runtime_supported':False},xray.inspect_shadowsocks_link(link))
                with self.assertRaisesRegex(ValueError,'syntax recognized') as rejected:panel.create_proxy_line('fixture',link)
                install.assert_not_called()
                self.assertNotIn(marker,str(rejected.exception))
        invalid=[f'ss://none:{marker}@invalid.example:443',f'ss://{encoded}@invalid.example:443/?plugin=example',f'ss://{encoded}@invalid.example',f'ss://aes-128-gcm:%00{marker}@invalid.example:443']
        for link in invalid:
            with patch.object(panel,'_install_proxy_line') as install:
                with self.assertRaisesRegex(ValueError,'invalid or unsupported Shadowsocks') as rejected:panel.create_proxy_line('fixture',link)
                self.assertNotIn(marker,str(rejected.exception));install.assert_not_called()

    def test_status_reports_actual_managed_socket_only(self):
        unit = types.SimpleNamespace(returncode=0,stdout='ActiveState=active\nMainPID=41\nResult=success\n',stderr='')
        current = self.file.read_bytes()
        for sockets, expected in (
            ([('udp',ipaddress.ip_address('::'),9876)],True),
            ([('tcp',ipaddress.ip_address('::'),9876)],False),
            (None,None),
        ):
            with patch.object(privd.subprocess,'run',return_value=unit),patch.object(privd,'xray_listener_snapshot',return_value=sockets) as snapshot:
                status=privd.xray_config({'action':'status','include_inventory':True})
            snapshot.assert_called_once_with(41)
            self.assertIs(status['inventory']['forwards'][0]['listening'],expected)
            self.assertNotIn(self.secret,json.dumps(status))
        self.assertEqual(self.file.read_bytes(),current)

    def test_local_panel_distinguishes_missing_secret_and_foreign_installed_items(self):
        with panel.db() as c:
            c.execute('INSERT INTO proxy_lines(id,metadata) VALUES(?,?)',
                      ('broken',json.dumps({'id':'broken','protocol':'vless','address':'broken.example','port':443})))
        service = {'active':True,'inventory_available':True,'inventory':xray.installed_inventory(self.config)}
        with patch.object(panel,'privileged',return_value=service):
            result=panel.proxy_local_status()
        self.assertTrue(result['read_only'])
        self.assertEqual([(line['id'],line.get('private_ready'),line.get('runtime_only')) for line in result['items']],
                         [('broken',False,None),('tester',None,True)])
        self.assertTrue(result['forwards'][0]['runtime_only'])
        self.assertEqual(result['forwards'][0]['server_id'],'local')
        self.assertNotIn('inventory',result['service'])
        self.assertNotIn(self.secret,json.dumps(result))

    def test_proxy_ping_uses_only_verified_registered_loopback_listener(self):
        with panel.db() as c:
            c.execute('INSERT INTO proxy_lines(id,metadata) VALUES(?,?)',('tester',json.dumps({k:v for k,v in self.line.items() if k!='outbound'})))
        active={'active':True,'inventory_available':True,'inventory':{'lines':[{'id':'tester','socks_port':23000,'listening':True}]}}
        with patch.object(panel,'privileged',return_value=active),patch.object(panel.subprocess,'run',return_value=types.SimpleNamespace(returncode=0,stdout='204 0.083')) as curl:
            self.assertEqual(panel.ping_proxy_line('tester'),{'ok':True,'status':'ok','latency_ms':83})
            args=curl.call_args.args[0]
            self.assertIn('socks5h://127.0.0.1:23000',args)
            self.assertEqual(args[-1],'https://www.gstatic.com/generate_204')
            self.assertIn('--disable',args)
            self.assertNotIn('--insecure',args)
            self.assertNotIn('--location',args)
            self.assertNotIn(self.secret,' '.join(args))
            self.assertLessEqual(curl.call_args.kwargs['timeout'],10)
            for stdout in ('200 0.03','204 nan','invalid'):
                curl.return_value.stdout=stdout
                self.assertEqual(panel.ping_proxy_line('tester')['status'],'failed')
        for live in ({'id':'tester','socks_port':23001,'listening':True}, {'id':'tester','socks_port':23000,'listening':False}):
            active['inventory']['lines']=[live]
            with patch.object(panel,'privileged',return_value=active),patch.object(panel.subprocess,'run') as curl:
                self.assertEqual(panel.ping_proxy_line('tester')['status'],'unavailable')
                curl.assert_not_called()
        with patch.object(panel.subprocess,'run') as curl:
            with self.assertRaisesRegex(ValueError,'not found'):panel.ping_proxy_line('missing')
            curl.assert_not_called()

    def test_slave_local_apply_and_remove_cannot_replace_foreign_runtime(self):
        original=self.file.read_bytes()
        for action in ('apply','remove'):
            with patch.object(privd.subprocess,'run') as run:
                with self.assertRaisesRegex(ValueError,'پنل دیگری'):
                    privd.xray_config({'action':action,'known_proxy_ids':{'lines':[],'forwards':[]}})
                run.assert_not_called()
            self.assertEqual(self.file.read_bytes(),original)

    def test_retiring_owned_last_line_can_remove_and_remote_authority_is_unchanged(self):
        with patch.object(panel,'privileged',return_value={'ok':True}) as privileged:
            panel.apply_proxy_host('local',retiring_line='tester')
        request=privileged.call_args.args[0]
        self.assertEqual(request['action'],'remove')
        self.assertEqual(request['known_proxy_ids'],{'lines':['tester'],'forwards':[]})
        with patch.object(panel,'server_rows',return_value=[{'id':'edge','host':'edge.example'}]),patch.object(panel,'server_remote') as remote:
            panel.apply_proxy_host('edge')
        self.assertEqual(remote.call_args.args[1],{'op':'xray-config','action':'remove'})

    def test_collision_guard_excludes_only_verified_owned_sockets(self):
        config=xray.build_config([self.line],ssh_lines=['tester'],forwards=[self.rule])
        owned=('tcp',ipaddress.ip_address('127.0.0.1'),23000,'111')
        external=('udp',ipaddress.ip_address('::'),9876,'222')
        unit=types.SimpleNamespace(returncode=0,stdout='42')
        with patch.object(privd,'xray_bound_sockets',return_value=[owned]) as bound, \
             patch.object(privd,'xray_container_ports',return_value=[]), \
             patch.object(privd,'xray_process_socket_inodes',return_value={'111'}) as owners, \
             patch.object(privd.subprocess,'run',return_value=unit):
            privd.check_xray_listener_conflicts(config)
            owners.assert_called_with(42)
            bound.return_value=[owned,external]
            with self.assertRaisesRegex(ValueError,'UDP .*9876'):
                privd.check_xray_listener_conflicts(config)
            bound.return_value=[owned]
            owners.return_value=None
            with self.assertRaisesRegex(ValueError,'TCP 127.0.0.1:23000'):
                privd.check_xray_listener_conflicts(config)

    def test_failed_privileged_apply_is_not_saved_as_a_new_forward(self):
        with panel.db() as db:
            db.execute('INSERT INTO proxy_lines(id,metadata) VALUES(?,?)',
                       ('tester',json.dumps({k:v for k,v in self.line.items() if k!='outbound'})))
        panel._write_proxy_line(self.line)
        with patch.object(panel,'privileged',return_value={'error':'Xray rejected this port'}) as invoke:
            with self.assertRaisesRegex(RuntimeError,'Xray rejected this port'):
                panel.save_proxy_forward(self.rule,'create')
        self.assertEqual(panel.proxy_forward_rows(),[])
        self.assertEqual(invoke.call_count,2)

    def test_unreadable_inventory_is_distinct_from_empty(self):
        self.file.write_text('{')
        unit=types.SimpleNamespace(returncode=0,stdout='ActiveState=active\n',stderr='')
        with patch.object(privd.subprocess,'run',return_value=unit):
            status=privd.xray_config({'action':'status','include_inventory':True})
        self.assertFalse(status['inventory_available'])
        self.assertNotIn('inventory',status)
        self.file.unlink()
        with patch.object(privd.subprocess,'run',return_value=unit):
            status=privd.xray_config({'action':'status','include_inventory':True})
        self.assertTrue(status['inventory_available'])
        self.assertEqual(status['inventory'],{'lines':[],'forwards':[]})


if __name__=='__main__':unittest.main(verbosity=2)
