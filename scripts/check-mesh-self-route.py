#!/usr/bin/env python3
"""Run self-route transactions with isolated DB and mock direct/jump/Xray SSH probes."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl as panel
from tunnelctl import mesh_self_route as route


class SelfRouteChecks(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base=Path(tmp.name)
        self.install(patch.object(panel,'BASE',self.base))
        self.install(patch.object(panel,'DB',self.base/'db'))
        self.install(patch.object(panel,'available_self_route_lines',return_value=['edge-line']))
        self.install(patch.object(panel,'proxy_line',return_value={'socks_port':22000}))
        with panel.db() as db:
            for ident,ip in [('target','192.0.2.1'),('relay','192.0.2.2'),('other','192.0.2.3')]:
                db.execute('INSERT INTO servers(id,host,user,identity) VALUES(?,?,?,?)',(ident,ip,'root','/test-key'))
            db.execute('INSERT INTO proxy_lines(id,metadata) VALUES(?,?)',('edge-line','{}'))

    def install(self,mock):
        result=mock.start()
        self.addCleanup(mock.stop)
        return result

    def get(self,name='target'):
        return next(x for x in panel.server_rows() if x['id']==name)

    def queue(self,value):
        offer=route.make_offer(self.get(),panel.server_rows(),['edge-line'])
        route.exchange(self.base,offer,None)
        return route.enqueue(self.base,{'route':value})['pending']

    def test_all_three_routes_use_matching_ssh_and_pinned_target(self):
        for value in ('jump:relay','outbound:edge-line','direct'):
            req=self.queue(value)
            old=self.get()
            def inspect(args,**kwargs):
                self.assertIn('StrictHostKeyChecking=yes',args)
                self.assertNotIn('StrictHostKeyChecking=no',args)
                self.assertNotIn('UserKnownHostsFile=/dev/null',args)
                self.assertEqual(args[-2:],['root@192.0.2.1','true'])
                hostfile=Path(next(a for a in args if a.startswith('UserKnownHostsFile=')).split('=',1)[1])
                self.assertEqual(hostfile.read_text(),'avatun-route-target ssh-ed25519 '+'A'*68+'\n')
                command=next((a for a in args if a.startswith('ProxyCommand=')),'')
                if value.startswith('jump:'):self.assertIn('192.0.2.2',command)
                elif value.startswith('outbound:'):self.assertIn('socks5_connect.py 22000',command)
                else:self.assertEqual(command,'')
                self.assertEqual(route.route_of(self.get()),route.route_of(old))
                return SimpleNamespace(returncode=0)
            with patch.object(panel.subprocess,'run',side_effect=inspect) as ssh:
                result=panel.process_self_route_request(old,req,'ssh-ed25519 '+'A'*68)
                self.assertTrue(result['ok'],result)
                self.assertEqual(route.route_of(self.get()),value)
                self.assertEqual(panel.process_self_route_request(old,req,None),result)
                ssh.assert_called_once()
            route.exchange(self.base,route.make_offer(self.get(),panel.server_rows(),['edge-line']),result)
            self.assertEqual(route.status(self.base)['result'],result)
            self.assertIsNone(route.status(self.base)['pending'])
            self.assertEqual(route.route_of(self.get('other')),'direct')

    def test_failed_probe_keeps_data_and_acknowledges_error(self):
        req=self.queue('outbound:edge-line')
        with patch.object(panel,'probe_self_route',side_effect=subprocess.TimeoutExpired('ssh',22)):
            result=panel.process_self_route_request(self.get(),req,None)
        self.assertFalse(result['ok'])
        self.assertEqual(route.route_of(self.get()),'direct')

    def test_changed_central_settings_cannot_be_overwritten_by_pending_request(self):
        req=self.queue('jump:relay')
        old=self.get()
        with panel.db() as db:
            db.execute('UPDATE servers SET proxy_line_id=? WHERE id=?',('edge-line','target'))
        with patch.object(panel,'probe_self_route') as ssh:
            result=panel.process_self_route_request(old,req,None)
        self.assertFalse(result['ok'])
        ssh.assert_not_called()
        self.assertEqual(route.route_of(self.get()),'outbound:edge-line')

    def test_certificate_or_ssh_failure_stops_transfer(self):
        req=self.queue('jump:relay')
        with patch.object(panel.subprocess,'run',return_value=SimpleNamespace(returncode=255)) as ssh:
            self.assertFalse(panel.process_self_route_request(self.get(),req,'ssh-ed25519 '+'B'*68)['ok'])
        ssh.assert_called_once()
        self.assertEqual(route.route_of(self.get()),'direct')

    def test_jump_dependents_and_local_route_injection(self):
        with panel.db() as db:
            db.execute('UPDATE servers SET proxy_server_id=? WHERE id=?',('target','other'))
        offer=route.make_offer(self.get(),panel.server_rows(),['edge-line'])
        self.assertEqual(offer['options'],['direct'])
        route.exchange(self.base,offer,None)
        for data in ({'route':'jump:relay'}, {'route':'direct','node':'other'}, {'route':'jump:../../other'}):
            with self.assertRaises(ValueError):route.enqueue(self.base,data)

    def test_expired_request_is_not_applied(self):
        req=self.queue('jump:relay')
        req['expires']=int(time.time())-2
        with patch.object(panel,'probe_self_route') as ssh:
            self.assertFalse(panel.process_self_route_request(self.get(),req,None)['ok'])
        ssh.assert_not_called()

    def test_inline_ssh_dispatch_compiles_and_handles_legacy(self):
        captures=[]
        def capture(args,**kwargs):
            import shlex
            code=shlex.split(args[-1])[-1]
            import ast
            tree=ast.parse(code)
            inner=next(x.args[0].value for x in ast.walk(tree) if isinstance(x,ast.Call)
                       and isinstance(x.func,ast.Name) and x.func.id=='compile')
            compile(inner,'<managed-ssh-fixture>','exec')
            self.assertIn("op=='mesh-route-exchange'",inner)
            self.assertIn("'unsupported':True",inner)
            captures.append(json.loads(kwargs['input']))
            return subprocess.CompletedProcess(args,0,stdout='{"ok":true}',stderr='')
        with patch.object(panel.subprocess,'run',side_effect=capture):
            panel.server_remote(self.get(),{'op':'mesh-route-exchange','offer':{'fixture':True}})
        self.assertEqual(captures[0]['op'],'mesh-route-exchange')


if __name__=='__main__':unittest.main(verbosity=2)
