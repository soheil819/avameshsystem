"""Offline central tunnel-probe batching and mixed-version dispatcher regression."""
import json
from pathlib import Path
import shlex
import sys
import socket
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl as panel


def health(up=True):
    return {'state':'up' if up else 'down','reachable':up,'checked_at':42,'rtt_ms':12 if up else None}


def make_tunnel(sid,index,*,ipsec=False,missing=False):
    own=f'10.16.{index}.{1 if sid in ("a","local") else 2}'
    metadata=({'transport':'ipsec-ikev2','tun_local':own+'/30'} if ipsec
              else {'transport':'wireguard','interface':f'wg{index}'})
    return {'id':f'link-{index}','server_id':sid,'metadata':metadata,
            'interface_addresses':[] if missing else [{'family':'inet','local':own}]}


class TunnelProbeBatch(unittest.TestCase):
    def setUp(self):
        self.ans={sid:{'id':sid,'host':sid} for sid in ('a','b')}
        self.calls=[]
        self.real_remote=panel.server_remote

    def _emit(self,server,payload,socket_path):
        commands=[]
        def intercept(_server,_payload,remote):
            commands.append(shlex.split(remote)[-1])
        with patch.object(panel,'_run_server_remote',side_effect=intercept):
            self.real_remote(server,payload)
        self.assertEqual(len(commands),1)
        return commands[0].replace('/run/tunnelmgr/privd.sock',socket_path)

    def test_existing_receiver_and_bounded_dispatcher(self):
        checks=[{'op':'probe','id':f'link-{i}','peer':f'10.16.{i}.2',
                 'local':'10.16.1.1' if i==1 else None,'interface':None if i==1 else f'wg{i}'} for i in range(1,7)]
        with tempfile.TemporaryDirectory() as tmp:
            path=str(Path(tmp)/'privd.sock')
            bad_frames={
                'link-2':b'not-json\n',
                'link-4':b'x'*131072,
                'link-5':b'{"state":"up"}',
            }
            seen=[]
            errors=[]
            with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as listener:
                listener.bind(path)
                listener.listen(1)
                listener.settimeout(3)
                def receive():
                    try:
                        for request in checks:
                            connection,_=listener.accept()
                            with connection, connection.makefile('rb') as wire:
                                connection.settimeout(3)
                                got=json.loads(wire.readline())
                                self.assertEqual(got,request)
                                seen.append(got)
                                reply=bad_frames.get(got['id'])
                                if reply is None:
                                    reply=json.dumps(health(got['id']!='link-3')).encode()+b'\n'
                                connection.sendall(reply)
                    except (OSError,AssertionError,ValueError) as error:
                        errors.append(error)
                receiver=threading.Thread(target=receive,daemon=True)
                payload={'op':'probe-batch','checks':checks}
                code=self._emit(self.ans['a'],payload,path)
                self.assertNotIn('import tunnelctl',code)
                receiver.start()
                result=json.loads(subprocess.run([sys.executable,'-I','-c',code],
                    input=json.dumps(payload),text=True,capture_output=True,check=True,timeout=8).stdout)
                receiver.join(4)
                self.assertFalse(receiver.is_alive())
                self.assertFalse(errors,errors)
            self.assertEqual(seen,checks)
            self.assertEqual(result['items'],[
                {'id':'link-1','health':health()}, {'id':'link-2','health':None},
                {'id':'link-3','health':health(False)}, {'id':'link-4','health':None},
                {'id':'link-5','health':None}, {'id':'link-6','health':health()}])
            for wrong in ([], checks*2, [dict(checks[0],op='delete')],[dict(checks[0],command='ignored')]):
                bad={'op':'probe-batch','checks':wrong}
                reply=subprocess.run([sys.executable,'-I','-c',code],input=json.dumps(bad),
                                     text=True,capture_output=True,check=True,timeout=3)
                self.assertIn('error',json.loads(reply.stdout))
            too_large=dict(payload,padding='x'*17000)
            output=subprocess.run([sys.executable,'-I','-c',code],input=json.dumps(too_large),
                                  text=True,capture_output=True,check=True,timeout=3)
            self.assertIn('error',json.loads(output.stdout))
            output=subprocess.run([sys.executable,'-I','-c',code],input=json.dumps(payload),
                                  text=True,capture_output=True,check=True,timeout=3)
            self.assertTrue(all(x['health'] is None for x in json.loads(output.stdout)['items']))
        self.assertTrue(panel.payload_is_read_only({'op':'probe-batch'}))
        self.assertFalse(panel.payload_is_read_only({'op':'delete'}))

    def test_grouping_and_per_tunnel_state(self):
        a=[make_tunnel('a',i,ipsec=i==1) for i in range(1,11)]
        b=[make_tunnel('b',i,ipsec=i==1,missing=i==10) for i in range(1,11)]
        local=make_tunnel('local',11)
        b.append(make_tunnel('b',11))
        with patch.object(panel,'interface_ip_addresses',return_value=local['interface_addresses']), \
             patch.object(panel,'privileged',return_value=health()) as local_probe:
            def remote(server,payload):
                self.calls.append((server['id'],payload))
                group=payload.get('checks') or [payload]
                out=[]
                for request in group:
                    ident=request['id']
                    raw=(None if ident=='link-2' else health(ident!='link-3')) if server['id']=='a' else health()
                    out.append({'id':ident,'health':raw})
                return {'items':out} if payload['op']=='probe-batch' else out[0]['health']
            with patch.object(panel,'server_remote',side_effect=remote):
                panel.probe_tunnel_links([local],[{'tunnels':a},{'tunnels':b}],self.ans)
        local_probe.assert_called_once()
        self.assertEqual(sorted((sid,len(p.get('checks') or [p])) for sid,p in self.calls),
                         [('a',1),('a',8),('b',2),('b',8)])
        self.assertEqual([x['health']['state'] for x in a[:3]],['up','monitor-only','down'])
        self.assertIsNone(a[1]['health']['reachable'])
        self.assertEqual(a[0]['health']['probe_interface'],'lo')
        self.assertEqual(a[0]['health']['tun_local_ip'],'10.16.1.1')
        self.assertEqual(b[9]['health']['state'],'monitor-only')
        self.assertTrue(local['health']['reachable'])

    def test_unavailable_or_partial_results_are_not_down(self):
        for failure in (TimeoutError(), {'items':[{'id':'link-2','health':health(False)}]},
                        {'items':[{'id':'link-2','health':health(False)},{'id':'link-1','health':health(False)}]},
                        {'items':[{'id':'link-1','health': None},{'id':'link-2','health': {'reachable':False}}]}):
            with self.subTest(failure=failure):
                a=[make_tunnel('a',i) for i in (1,2)]
                b=[make_tunnel('b',i) for i in (1,2)]
                def remote(server,payload):
                    self.assertEqual(payload['op'],'probe-batch')
                    if server['id']=='a':
                        if isinstance(failure,Exception):raise failure
                        return failure
                    return {'items':[{'id':req['id'],'health':health()} for req in payload['checks']]}
                with patch.object(panel,'server_remote',side_effect=remote) as mock:
                    panel.probe_tunnel_links([],[{'tunnels':a},{'tunnels':b}],self.ans)
                self.assertEqual(mock.call_count,2)
                self.assertTrue(all(panel._mesh_monitor_remote_health(x['health']) is None for x in a))
                self.assertTrue(all(x['health']['reachable'] is True for x in b))


if __name__=='__main__':
    unittest.main()
