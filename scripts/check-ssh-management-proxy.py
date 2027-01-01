#!/usr/bin/env python3
"""Offline tests: synthetic proxy metadata, no live destinations or credentials."""
import json
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tunnelmgr'))
import xray_profiles as xray
import tunnelctl as panel
import ai_access

NODE={'id':'fixture','host':'192.0.2.10','user':'root','identity':'/fixture/key','proxy_line_id':'management'}
OTHER={**NODE,'id':'other','host':'192.0.2.11'}

class ManagementProxy(unittest.TestCase):
    def profile(self,uri='https://fixture-user:fixture-pass@proxy.example:443'):
        return {**xray.parse_management_link('management',uri,NODE),'socks_port':23000}

    def test_https_requires_certificate_validation_and_sanitized_inventory(self):
        profile=self.profile()
        self.assertEqual(profile['outbound']['protocol'],'http')
        self.assertEqual(profile['outbound']['streamSettings']['tlsSettings'],{'serverName':'proxy.example','allowInsecure':False})
        config=xray.build_config([profile],['management'])
        self.assertEqual(config['outbounds'][0]['protocol'],'blackhole')
        self.assertEqual(config['inbounds'][0]['listen'],'127.0.0.1')
        self.assertEqual(config['routing']['rules'],[{'type':'field','inboundTag':['ssh_management'],'outboundTag':'line_management','ip':['192.0.2.10/32'],'port':'22','network':'tcp'}])
        inventory=xray.installed_inventory(config)
        self.assertEqual(inventory['lines'][0]['management_host'],NODE['host'])
        self.assertEqual(inventory['lines'][0]['protocol'],'https')
        self.assertNotIn('fixture-pass',json.dumps(inventory))
        config['routing']['rules'][0].pop('ip')
        with self.assertRaises(ValueError):xray.installed_inventory(config)

    def test_socks_is_private_only_and_strict_url_validation(self):
        self.assertEqual(self.profile('socks5://fixture:password@10.0.0.9:1080')['outbound']['protocol'],'socks')
        for uri in ('socks5://192.0.2.20:1080','socks5://proxy.example:1080','https://proxy.example','http://proxy.example:3128','https://proxy.example:443/?allowInsecure=1','https://user@proxy.example:443','https://proxy.example:443/path','https://user:%0d%0a@proxy.example:443'):
            with self.subTest(uri=uri),self.assertRaises(ValueError):self.profile(uri)
        with self.assertRaises(ValueError):xray.parse_link('management','https://proxy.example:443')

    def test_no_general_forwarding_or_other_node(self):
        profile=self.profile()
        with self.assertRaises(ValueError):xray.build_config([profile],forwards=[{'id':'other','line_id':'management'}])
        with self.assertRaises(ValueError):panel.validate_management_ssh_line(profile,OTHER)
        with patch.object(panel,'proxy_line',return_value=profile):
            with self.assertRaises(ValueError):panel.ssh_argv(NODE,jump_server=OTHER)
            with self.assertRaises(ValueError):panel.ssh_argv(OTHER)
            with patch.object(panel,'management_ssh_trust',side_effect=ValueError('untrusted')):
                with self.assertRaises(ValueError):panel.ssh_argv(NODE)

    def test_management_transport_has_strict_pinning_and_no_reuse(self):
        profile=self.profile()
        with patch.object(panel,'proxy_line',return_value=profile),patch.object(panel,'management_ssh_trust',return_value=('/trusted/known_hosts','fixture@192.0.2.10')):
            args=panel.ssh_argv(NODE)
        self.assertIn('StrictHostKeyChecking=yes',args)
        self.assertIn('UserKnownHostsFile=/trusted/known_hosts',args)
        self.assertIn('ControlMaster=no',args)
        self.assertIn('ControlPath=none',args)
        self.assertIn('HostKeyAlias=fixture@192.0.2.10',args)
        self.assertNotIn('StrictHostKeyChecking=no',args)
        self.assertNotIn('fixture-pass',' '.join(args))

    def test_failed_management_probe_never_attempts_another_route(self):
        profile=self.profile()
        error=subprocess.TimeoutExpired('fixture',1)
        with patch.object(panel,'proxy_line',return_value=profile),patch.object(panel,'management_ssh_trust',return_value=('/trusted/known_hosts','fixture@192.0.2.10')),patch.object(panel.subprocess,'run',side_effect=error) as run,patch.object(panel.SSH_FALLBACK_ROUTER,'candidates') as candidates:
            with self.assertRaises(RuntimeError):panel.server_remote(NODE,{'op':'resources'})
            self.assertEqual(run.call_count,1)
            candidates.assert_not_called()

    def test_management_line_requires_registered_pin_and_not_for_ai(self):
        profile=self.profile()
        with patch.object(panel,'server_rows',return_value=[NODE]),patch.object(panel,'management_ssh_trust',side_effect=ValueError('untrusted')),patch.object(panel,'_install_proxy_line') as install:
            with self.assertRaises(ValueError):panel.create_proxy_line('management','https://proxy.example:443','fixture')
            install.assert_not_called()
        with patch.object(panel,'proxy_line',return_value=profile):
            with self.assertRaises(ai_access.Invalid):ai_access.outbound_profile(panel,'management')

if __name__=='__main__':unittest.main(verbosity=2)
