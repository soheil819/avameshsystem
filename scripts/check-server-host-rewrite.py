#!/usr/bin/env python3
"""Exercise durable, retryable tunnel rewrites after an accepted server IP change."""
import pathlib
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
        result=t.update_server_host('edge','198.51.100.27',auto_geoip=False)
        self.assertEqual('198.51.100.27',t.server_rows()[0]['host'])
        self.assertEqual('pending',result['rewrite_state'])
        self.assertEqual(1,result['updated_endpoints'])
        self.assertEqual(1,result['pending_endpoints'])
        self.assertEqual('rewriting',result['phase'])
        self.assertEqual(1,result['updated_endpoints'])
        self.assertEqual(1,result['pending_endpoints'])
        self.assertEqual('rewriting',result['phase'])
        self.assertEqual('198.51.100.27:51820',self.local['outer_peer'])
        self.assertEqual('192.0.2.10:51820',self.remote['outer_peer'])
        pending=t.pending_server_host_rewrites('edge')[0]
        self.assertIn('Cannot assign requested address',pending['error'])
        self.assertEqual('pending',pending['status'])
        self.assertEqual('rewriting',pending['phase'])
        self.assertEqual(0,self.rollback_attempts)
        self.fail_remote=False
        recovered=t.retry_server_host_rewrite('edge')
        self.assertEqual('complete',recovered['rewrite_state'])
        self.assertEqual('198.51.100.27',t.server_rows()[0]['host'])
        self.assertEqual('198.51.100.27:51820',self.remote['outer_peer'])
        self.assertEqual([],t.pending_server_host_rewrites('edge'))

    def test_failed_new_host_ssh_preflight_does_not_change_database(self):
        with patch.object(t.subprocess,'run',return_value=subprocess.CompletedProcess([],255,'','SSH failed')):
            with self.assertRaisesRegex(RuntimeError,'اتصال SSH'):
                t.update_server_host('edge','198.51.100.27',auto_geoip=False)
        self.assertEqual('192.0.2.10',t.server_rows()[0]['host'])
        self.assertEqual([],t.pending_server_host_rewrites('edge'))


if __name__=='__main__':unittest.main(verbosity=2)
