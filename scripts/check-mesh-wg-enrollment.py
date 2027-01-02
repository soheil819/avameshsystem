#!/usr/bin/env python3
"""Loopback HTTPS, actual UI, real gate code with fake uid, no managed hosts."""
import base64
import contextlib
import hashlib
import json
import os
from pathlib import Path
import pwd
import runpy
import shutil
import shlex
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'tunnelmgr'))
import tunnelctl as panel
import mesh_wg_consent as rpc
import mesh_wg_enrollment as enroll
import mesh_identity as identity
import mesh_panel as actions
import mesh_removal as removal

fixtures = runpy.run_path(str(ROOT/'scripts/check-mesh-wg-readiness.py'))
send = fixtures['http']['send']
URL = '/api/v1/mesh/wg-consent-'
STANDARD = fixtures['STANDARD']


def host_blob():
    return base64.b64encode(bytes.fromhex('0000000b')+b'ssh-ed25519'+bytes.fromhex('00000020')+os.urandom(32)).decode()


class Fleet:
    """Each node has a separate filesystem marker and privd permit store."""
    def __init__(self, directory):
        self.root = directory
        self.servers = []
        self.calls = []
        self.permits = {}
        self.mutex = threading.Lock()
        self.fault = ''
        self.blocked, self.release = threading.Event(), threading.Event()
        keys = directory/'ssh-keys'
        keys.mkdir(mode=0o700)
        self.trusted = {}
        for i, sid in enumerate(('alpha','bravo','charlie'),1):
            identity = keys/(sid+'.key')
            identity.touch(mode=0o600)  # empty stand-in, never used for login
            host = '192.0.2.'+str(i)
            self.servers.append(dict(id=sid,user='root',host=host,identity=str(identity),created_at='v1'))
            self.trusted[sid+'@'+host] = hashlib.sha256(sid.encode()).hexdigest()
        self.marker('local').touch(mode=0o600)

    def marker(self, name):
        return self.root/('core' if name == 'local' else name)

    def contact(self, node, body, privileged):
        sid, action = node.name, body['action']
        self.calls.append((sid,action))
        if self.fault=='version' and sid=='bravo':
            return {'version':'previous'}
        if self.fault=='prepare' and sid=='bravo' and action=='prepare':
            raise RuntimeError('untrusted detail')
        if self.fault=='timeout' and sid=='bravo' and action=='enable':
            raise TimeoutError()
        if self.fault=='wait' and sid=='alpha' and action=='enable':
            self.blocked.set()
            if not self.release.wait(10):
                raise TimeoutError()
        with self.mutex, patch.object(rpc.profile,'_GATE',self.marker(sid)), \
                patch.object(rpc,'_PERMITS',self.permits.setdefault(sid,{})):
            result = rpc.handle(body)
        if self.fault=='lost' and sid=='bravo' and action=='enable':
            raise TimeoutError()
        return result

    @property
    def writes(self):
        return [sid for sid, action in self.calls if action == 'enable']


@contextlib.contextmanager
def setup(fresh=False):
    with fixtures['fixture'](simple=False) as (root, port, admin, job), contextlib.ExitStack() as stack:
        fleet = Fleet(root)
        with panel.db() as db:
            db.execute('INSERT INTO accounts(name,role,digest) VALUES(?,?,?)', ('reader','viewer','unused'))
        fleet.viewer = panel._new_session('reader','viewer')
        fleet.admin = admin
        fleet.port = port
        fleet.post = lambda action, body=None, user=admin: send(port,root,URL+action,user,body=body)
        stack.enter_context(patch.object(panel,'server_rows',side_effect=lambda:fleet.servers))
        stack.enter_context(patch.object(panel,'MESH_CONSENT',enroll.Coordinator()))
        stack.enter_context(patch.object(enroll,'contact',side_effect=fleet.contact))
        stack.enter_context(patch.object(enroll,'pins',side_effect=lambda:fleet.trusted))
        stack.enter_context(patch.object(rpc,'os',Mock(geteuid=lambda:0)))
        guards=[]
        for obj, name in [(job,'start'), (panel,'privileged'), (panel,'server_remote'),
                          (panel,'queue_mesh_reconcile'), (panel,'_routed_mesh_profile_action'),
                          (panel,'_routed_mesh_keypair'), (panel,'install_remote'),
                          (panel,'mesh_apply_process'), (panel,'_routed_mesh_profile_call')]:
            guards.append(stack.enter_context(patch.object(obj,name,side_effect=AssertionError(name))))
        if fresh:
            fleet.marker('local').unlink()
        else:
            inode=fleet.marker('local').stat().st_ino
        try:
            yield fleet
        finally:
            fleet.release.set()
            if not fresh:
                assert inode == fleet.marker('local').stat().st_ino
            for guard in guards:
                guard.assert_not_called()


def consent(fleet):
    code, review=fleet.post('review')
    assert code==200 and 'ticket' in review,review.get('nodes')
    return dict(ticket=review['ticket'],generation=review['generation'],confirm=True)


class Boundary(unittest.TestCase):
    def test_bulk_trust_file_matches_hashed_hosts_and_rejects_bad_evidence(self):
        import hmac
        with setup() as f:
            f.servers[1]['proxy_server_id']='alpha'
            f.trusted.clear()
            plan=identity.plan(f.servers,f.root)
            a,b=host_blob(),host_blob()
            salt=b's'*20
            hash_name='|1|'+base64.b64encode(salt).decode()+'|'+base64.b64encode(
                hmac.digest(salt,b'192.0.2.1','sha1')).decode()
            line=f'{hash_name} ssh-ed25519 {a}\n'
            jump=f'192.0.2.2 ssh-ed25519 {b}\n'
            self.assertEqual(identity.trusted_file(plan,jump),{})
            self.assertEqual(identity.trusted_file(plan,line+jump),
                             {'alpha':identity.fingerprint(a),'bravo':identity.fingerprint(b)})
            with self.assertRaises(ValueError):
                identity.trusted_file(plan,line+f'192.0.2.1 ssh-ed25519 {b}\n')
            with self.assertRaises(ValueError):
                identity.trusted_file(plan,line+f'@revoked * ssh-ed25519 {a}\n')
            self.assertEqual(f.post('trustfile',{'known_hosts':line},user=f.viewer)[0],403)
            status,review=f.post('trustfile',{'known_hosts':line})
            self.assertEqual(status,200)
            body=dict(ticket=review['ticket'],confirm=True)
            self.assertEqual(f.post('trustfile',body,user=panel._new_session('admin','admin'))[0],409)
            f.servers[1]['created_at']='changed'
            self.assertEqual(f.post('trustfile',body)[0],409)
            self.assertFalse(f.trusted or f.calls)

    def test_exact_system_ssh_trust_is_read_only_and_rejects_unsafe_entries(self):
        real_fstat = os.fstat
        with tempfile.TemporaryDirectory() as tmp, patch.object(
                os,'fstat',side_effect=lambda fd:fixtures['as_root'](real_fstat(fd))):
            store=Path(tmp)/'ssh_known_hosts'
            primary, second = host_blob(), host_blob()
            wanted = {b'192.0.2.1', b'192.0.2.2', b'192.0.2.3'}
            content = (f'192.0.2.1 ssh-ed25519 {primary} comment\n'
                       f'192.0.2.2,* ssh-ed25519 {second}\n'
                       f'@cert-authority 192.0.2.3 ssh-ed25519 {second}\n')
            store.write_text(content)
            self.assertEqual(enroll._system_host_keys(store,wanted),{'192.0.2.1':primary})
            self.assertEqual(store.read_text(),content)
            for extra in (f'192.0.2.1 ssh-ed25519 {second}\n',
                          f'@revoked * ssh-ed25519 {primary}\n'):
                store.write_text(content + extra)
                with self.assertRaises(ValueError):
                    enroll._system_host_keys(store,wanted)
            store.write_text(content)
            store.chmod(0o666)
            with self.assertRaises(ValueError):
                enroll._system_host_keys(store,wanted)
            link=Path(tmp)/'symlink'
            link.symlink_to(store)
            with self.assertRaises(OSError):
                enroll._system_host_keys(link,wanted)

    def test_system_trust_skips_fingerprint_form_including_verified_jump(self):
        with setup() as f:
            f.servers[0]['proxy_server_id']='bravo'
            known={alias.split('@')[1]:key for alias,key in f.trusted.items()}
            f.trusted.clear()
            lookup=lambda path, wanted:{k:v for k,v in known.items() if k.encode() in wanted}
            with patch.object(enroll,'_system_host_keys',side_effect=lookup), \
                    patch.object(identity,'probe',side_effect=AssertionError('no discovery')) as probe:
                status, result=f.post('identities')
                self.assertEqual(status,200)
                self.assertNotIn('ticket',result)
                self.assertEqual([(n['id'],n['unknown'],n['via']) for n in result['nodes']],
                                 [('alpha',False,'bravo'),('bravo',False,''),('charlie',False,'')])
                body=consent(f)
                self.assertFalse(f.writes)
                saved=known.pop(f.servers[1]['host'])
                self.assertEqual(f.post('enable',body)[0],409)
                self.assertFalse(f.writes)
                status, result=f.post('identities')
                self.assertEqual(status,200)
                self.assertIn('ticket',result)
                unknown=[n['id'] for n in result['nodes'] if n['unknown']]
                self.assertEqual(unknown,['bravo'])
                known[f.servers[1]['host']]=saved
                self.assertEqual(f.post('enable',consent(f))[0],200)
                probe.assert_not_called()

    def test_admin_confirmation_scope_replay_and_generation(self):
        with setup() as f:
            for action in ('review','enable','cancel','identities','trust','ready','preview','remove','restore'):
                self.assertEqual(f.post(action,user=None)[0],401)
                self.assertEqual(f.post(action,user=f.viewer)[0],403)
                self.assertEqual(send(f.port,f.root,URL+action,f.admin,origin='https://other.invalid')[0],403)
            mobile=panel._new_session('admin','admin')
            panel.SESSIONS[mobile]['device_hash']='synthetic'
            with patch.object(panel,'_device_account',return_value={'role':'admin','totp_enabled':0}):
                self.assertEqual(f.post('review',user=mobile)[0],403)
            self.assertFalse(f.calls)
            body=consent(f)
            self.assertEqual(f.post('enable',dict(body,nodes=['alpha']))[0],409)
            self.assertEqual(f.post('enable',dict(body,confirm=1))[0],409)
            self.assertEqual(f.post('enable',body,user=panel._new_session('admin','admin'))[0],409)
            f.servers[1]['created_at']='v2'
            self.assertEqual(f.post('enable',body)[0],409)
            body=consent(f)
            f.trusted['alpha@192.0.2.1']='rotated'
            self.assertEqual(f.post('enable',body)[0],409)
            body=consent(f)
            with patch.object(enroll,'time',Mock(monotonic=lambda:float('inf'))):
                self.assertEqual(f.post('enable',body)[0],409)
            self.assertFalse(f.writes)
            body=consent(f)
            done=f.post('enable',body)[1]
            self.assertEqual(done['result'],'complete')
            self.assertEqual(done['generation'],body['generation'])
            self.assertIn('continue_ticket',done)
            self.assertEqual(f.post('enable',body)[0],409)
            self.assertEqual(f.writes,['alpha','bravo','charlie'])
            self.assertNotIn('ticket',f.post('review')[1])
            # Continuation ticket is bound to the exact session, roster, generation and single-use.
            cont=dict(ticket=done['continue_ticket'],generation=body['generation'],confirm=True)
            self.assertEqual(f.post('ready',cont,user=panel._new_session('admin','admin'))[0],409)
            self.assertEqual(f.post('ready',dict(cont,generation='0'*64))[0],409)
            self.assertEqual(f.post('ready',dict(cont,confirm=1))[0],409)
            self.assertEqual(f.post('ready',cont)[0],409)
            # Re-verify that interrupted/cancelled/changed never issue a continue_ticket.
            self.assertNotIn('continue_ticket',f.post('review')[1])

    def test_unsupported_or_changed_node_stops_every_write(self):
        with setup() as f:
            f.fault='version'
            review=f.post('review')[1]
            self.assertNotIn('ticket',review)
            self.assertEqual(review['nodes'][1]['state'],'incompatible')
            f.fault='prepare'
            result=f.post('enable',consent(f))[1]
            self.assertEqual(result['result'],'changed')
            self.assertNotIn('untrusted detail',str(result))
            f.fault=''
            f.servers[0]['proxy_line_id']='out'
            self.assertNotIn('ticket',f.post('review')[1])
            del f.servers[0]['proxy_line_id']
            f.trusted.clear()
            self.assertNotIn('ticket',f.post('review')[1])
            self.assertFalse(f.writes)

    def test_ambiguous_ack_is_reread_and_no_more_nodes_are_touched(self):
        for fault,state in (('lost','enabled'),('timeout','disabled')):
            with self.subTest(fault=fault),setup() as f:
                f.fault=fault
                reply=f.post('enable',consent(f))[1]
                self.assertEqual(reply['result'],'interrupted')
                self.assertNotIn('continue_ticket',reply)
                self.assertEqual(f.writes,['alpha','bravo'])
                self.assertEqual([r['state'] for r in reply['nodes']],['enabled',state,'disabled','enabled'])
                self.assertEqual(reply['nodes'][1]['outcome'],'uncertain')

    def test_apply_exclusion_and_cancel_at_next_node(self):
        with setup() as f:
            f.fault='wait'
            body=consent(f)
            result=[]
            t=threading.Thread(target=lambda:result.append(f.post('enable',body)))
            t.start()
            try:
                self.assertTrue(f.blocked.wait(4))
                self.assertEqual(f.post('enable',body)[0],409)
                self.assertEqual(send(f.port,f.root,STANDARD,f.admin)[0],400)
                self.assertEqual(f.post('cancel',{'ticket':body['ticket']})[0],200)
            finally:
                f.release.set()
                t.join(5)
            self.assertEqual(result[0][1]['result'],'cancelled')
            self.assertNotIn('continue_ticket',result[0][1])
            self.assertEqual(f.writes,['alpha'])
            with patch.object(panel.ROUTED_MESH_APPLY_OPERATION,'status',return_value={'state':'queued'}):
                self.assertEqual(f.post('review')[0],409)

    def test_active_removal_reserves_priority_over_reconcile_and_revalidates(self):
        for changed in (False, True):
            with self.subTest(changed=changed), setup() as f:
                started = threading.Event()
                waiting = threading.Event()
                draining = threading.Event()
                job = panel.MeshApplyJob(panel.ROUTED_MESH_APPLY_LOCK, lambda: None,
                                         lambda *_: None, lambda _: None)
                profile = 'rmesh-wg-route-address'

                def snapshot(controller, nodes, scope):
                    return {n.name: {profile: {'generation': draining.is_set() and changed}} for n in nodes}

                def node_action(controller, node, plan, action):
                    if action == 'inspect':
                        return {'state': 'ready', 'boot': False}
                    self.assertTrue(draining.is_set())
                    return {'state': 'removed'}

                def run(cancel, automatic, approval):
                    with job.lock:
                        with job.condition:
                            job.state['state'] = 'running'
                        started.set()
                        self.assertTrue(f.release.wait(5))
                        draining.set()
                    job._finish('completed', {})

                wait_idle = job.wait_idle

                def wait(timeout):
                    waiting.set()
                    return wait_idle(timeout)

                with patch.object(panel,'ROUTED_MESH_APPLY_OPERATION',job), \
                     patch.object(job,'_run',side_effect=run), \
                     patch.object(job,'wait_idle',side_effect=wait), \
                     patch.object(actions,'snapshot',side_effect=snapshot), \
                     patch.object(actions,'node_action',side_effect=node_action) as calls, \
                     patch.object(panel,'request_mesh_status_refresh') as refresh:
                    code, preview = f.post('preview', {'scope':'active'})
                    self.assertEqual(code, 200)
                    manager = panel.MESH_CONSENT
                    outcome, results = [], []
                    background = threading.Thread(target=lambda: outcome.append(
                        manager.start(job,'reconcile',automatic=True)))
                    background.start()
                    removal = threading.Thread(target=lambda: results.append(f.post(
                        'remove',{'scope':'active','ticket':preview['ticket'],'confirm':True})))
                    try:
                        self.assertTrue(started.wait(4))
                        self.assertEqual(f.post('remove',{'scope':'active','ticket':'invalid','confirm':True})[0],409)
                        self.assertFalse(waiting.is_set())
                        removal.start()
                        self.assertTrue(waiting.wait(4))
                        with self.assertRaisesRegex(ValueError, enroll.BUSY):
                            manager.start(job,'new reconcile',automatic=True)
                        self.assertFalse(any(c.args[-1] == 'remove' for c in calls.call_args_list))
                    finally:
                        f.release.set()
                        background.join(6)
                        if removal.ident is not None:
                            removal.join(6)
                    self.assertEqual(outcome[0]['state'],'completed')
                    code, reply = results[0]
                    deletes = [c.args[1].name for c in calls.call_args_list if c.args[-1] == 'remove']
                    if changed:
                        self.assertEqual((code,reply['error'],deletes), (409,enroll.STALE,[]))
                        refresh.assert_not_called()
                    else:
                        self.assertEqual((code,reply['result'],len(deletes)),(200,'removed',4))
                        self.assertIn('undo',reply)
                        self.assertTrue(reply['status']['wireguard_removed'])
                        self.assertEqual((reply['status']['nodes'],reply['status']['links']),([],[]))
                        self.assertEqual(panel.routed_mesh_status_snapshot(False)['status'],reply['status'])
                        refresh.assert_called_once_with(force=True)

    def test_role_revocation_during_enable_and_fresh_core_last(self):
        with setup() as f:
            f.fault='wait'
            body=consent(f)
            replies=[]
            t=threading.Thread(target=lambda:replies.append(f.post('enable',body)))
            t.start()
            try:
                self.assertTrue(f.blocked.wait(4))
                with panel.db() as db:
                    db.execute("UPDATE accounts SET role='viewer' WHERE name='admin'")
            finally:
                f.release.set()
                t.join(5)
            self.assertEqual(replies[0][1]['result'],'changed')
            self.assertEqual(f.writes,['alpha'])
        with setup(fresh=True) as f:
            body=consent(f)
            self.assertFalse(f.marker('local').exists())
            self.assertEqual(f.post('enable',body)[1]['result'],'complete')
            self.assertEqual(f.writes,['alpha','bravo','charlie','local'])

    @unittest.skipUnless(hasattr(socket, 'SO_PEERCRED'), 'Linux peer credentials')
    def test_privd_peer_message_schema_and_challenge(self):
        with patch.object(pwd,'getpwnam',return_value=Mock(pw_uid=os.getuid())):
            import privd
        def call(body):
            with contextlib.ExitStack() as stack:
                src,dst=socket.socketpair()
                stack.enter_context(src)
                stack.enter_context(dst)
                src.sendall(json.dumps(body).encode()+b'\n')
                privd.handle(dst)
                return json.loads(src.recv(4096))
        with tempfile.TemporaryDirectory() as tmp,fixtures['sandbox'](Path(tmp)), \
             patch.object(privd,'APP_UID',os.getuid()),patch.object(rpc,'_PERMITS',{}), \
             patch.object(rpc,'os',Mock(geteuid=lambda:0)):
            digest='a'*64
            req=rpc.request('prepare',digest)
            with patch.object(privd,'APP_UID',os.getuid()+1):
                self.assertIn('error',call(req))
            for item in (dict(req,path='/tmp/other'),dict(req,action='restart'),dict(req,protocol=True),
                         dict(req,version='other'),dict(req,action='enable')):
                self.assertIn('error',call(item))
            wrong=call(req)['challenge']
            self.assertIn('error',call(rpc.request('enable','b'*64,wrong)))
            self.assertIn('error',call(rpc.request('enable',digest,wrong)))
            permit=call(req)['challenge']
            self.assertFalse(rpc.profile._GATE.exists())
            enable=rpc.request('enable',digest,permit)
            self.assertEqual(call(enable)['state'],'created')
            self.assertIn('error',call(enable))
            self.assertEqual(list(Path(tmp).iterdir()),[rpc.profile._GATE])

    def test_registered_jump_enrolls_and_is_bound_to_both_pins(self):
        with setup() as f:
            f.servers[0]['proxy_server_id']='bravo'
            body=consent(f)
            f.trusted['bravo@192.0.2.2']='changed'
            self.assertEqual(f.post('enable',body)[0],409)
            self.assertFalse(f.writes)
            body=consent(f)
            self.assertEqual(f.post('enable',body)[1]['result'],'complete')
            self.assertEqual(f.writes,['alpha','bravo','charlie'])
            f.servers[1]['proxy_server_id']='charlie'
            review=f.post('review')[1]
            self.assertNotIn('ticket',review)
            self.assertEqual(review['nodes'][0]['state'],'destination')

    def test_one_fixed_jump_command_uses_two_pins(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Fleet(Path(tmp).resolve())
            f.servers[0]['proxy_server_id']='bravo'
            with patch.object(enroll,'pins',return_value=f.trusted):
                node=enroll.roster(f.servers,f.root)[0]
            self.assertEqual(node.jump.name,'bravo')
            @contextlib.contextmanager
            def snapshot(item):
                yield '/fake/pins/'+item.name
            with patch.object(enroll,'_host_file',snapshot), patch.object(enroll,'subprocess') as runner:
                runner.run.return_value=Mock(returncode=0,stdout=b'{}')
                enroll.contact(node,rpc.request('inspect','b'*64),None)
                args=runner.run.call_args.args[0]
                self.assertIn('UserKnownHostsFile=/fake/pins/alpha',args)
                self.assertIn('HostKeyAlias=alpha@192.0.2.1',args)
                self.assertEqual(args[-3:],['--','root@192.0.2.1',enroll.RELAY])
                proxy=shlex.split(next(a.split('=',1)[1] for a in args if a.startswith('ProxyCommand=')))
                self.assertIn('UserKnownHostsFile=/fake/pins/bravo',proxy)
                self.assertIn('HostKeyAlias=bravo@192.0.2.2',proxy)
                self.assertIn('StrictHostKeyChecking=yes',proxy)
                self.assertEqual(proxy[-4:],['-W','192.0.2.1:22','--','root@192.0.2.2'])
                with patch.object(panel,'BASE',f.root),patch.object(panel,'server_rows',return_value=f.servers), \
                     patch.object(enroll,'pins',return_value=f.trusted):
                    panel.server_remote(dict(f.servers[0],_wg_pinned=True),{'op':'network-info'})
                    self.assertTrue(any(x.startswith('ProxyCommand=') for x in runner.run.call_args.args[0]))

    @unittest.skipUnless(hasattr(os, 'memfd_create'), 'Linux sealed pin snapshot')
    def test_pin_validation_and_ssh_boundary(self):
        real_fstat = os.fstat
        with tempfile.TemporaryDirectory() as tmp,fixtures['sandbox'](Path(tmp)), \
                patch.object(os,'fstat',side_effect=lambda fd:fixtures['as_root'](real_fstat(fd))), \
                patch.object(enroll,'PINS',Path(tmp)/'trust'):
            f=Fleet(Path(tmp).resolve())
            alias='alpha@192.0.2.1'
            blob=b'\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20'+os.urandom(32)
            line=alias+' ssh-ed25519 '+base64.b64encode(blob).decode()+'\n'
            enroll.PINS.write_text(line)
            node=enroll.roster([f.servers[0]],f.root)[0]
            with patch.object(enroll,'subprocess',Mock()) as runner:
                def verify_snapshot(args,**kwargs):
                    known=next(s.split('=',1)[1] for s in args if s.startswith('UserKnownHostsFile='))
                    self.assertTrue(Path(known).read_text()==line)
                    # Real OpenSSH parsing, no connection and no key generation.
                    config=subprocess.run([args[0],'-G',*args[1:]],capture_output=True,timeout=4)
                    self.assertEqual(config.returncode,0)
                    self.assertIn(('hostkeyalias '+alias).encode(),config.stdout.splitlines())
                    self.assertIn(('userknownhostsfile '+known).encode(),config.stdout.splitlines())
                    lookup=subprocess.run(['ssh-keygen','-F',alias,'-f',known],capture_output=True,timeout=4)
                    self.assertEqual(lookup.returncode,0)
                    with self.assertRaises(PermissionError):
                        Path(known).write_text('change')
                    return Mock(returncode=0,stdout=b'{}')
                runner.run.side_effect=verify_snapshot
                enroll.contact(node,rpc.request('inspect','b'*64),None)
                args=runner.run.call_args.args[0]
                self.assertEqual(args[-3:],['--','root@192.0.2.1',enroll.RELAY])
                for expected in ('StrictHostKeyChecking=yes','HostKeyAlias='+alias,
                                 'ControlPath=none','BatchMode=yes','PreferredAuthentications=publickey',
                                 'IdentityAgent=none','HostKeyAlgorithms=ssh-ed25519'):
                    self.assertIn(expected,args)
                with patch.object(panel,'BASE',f.root),patch.object(panel,'_run_server_remote') as fallback:
                    pinned = dict(f.servers[0],_wg_pinned=True)
                    panel.server_remote(pinned,{'op':'network-info'})
                    self.assertIn('runuser -u tunnelmgr',runner.run.call_args.args[0][-1])
                    with self.assertRaises(ValueError):
                        panel.server_remote(pinned,{'op':'operate'})
                    fallback.assert_not_called()
                    with self.assertRaises(ValueError):
                        panel.server_remote(pinned,{'op':'resources'})
                    with self.assertRaises(ValueError):
                        panel.server_remote(pinned,{'op':'mesh-profile','request':rpc.request('inspect','b'*64)})
                    fallback.assert_not_called()
                runner.run.side_effect=None
                runner.run.reset_mock()
                runner.run.return_value=Mock(returncode=255,stdout=b'')
                with self.assertRaises(RuntimeError):
                    enroll.contact(node,rpc.request('inspect','b'*64),None)
                self.assertEqual(runner.run.call_count,1)
                enroll.PINS.write_text(line+line)
                with self.assertRaises(ValueError):
                    enroll.contact(node,rpc.request('inspect','b'*64),None)
                self.assertEqual(runner.run.call_count,1)
            enroll.PINS.chmod(0o666)
            self.assertEqual(enroll.roster([f.servers[0]],f.root)[0].problem,'pin')
            for host in ('127.0.0.1','-oProxyCommand=x','::1','192.0.2.1;cmd'):
                self.assertEqual(enroll.destination(dict(f.servers[0],host=host),f.root,{}).problem,'destination')


@unittest.skipUnless(os.getenv('AVAMESH_BROWSER')=='1','optional Playwright + Chromium')
class Panel(unittest.TestCase):
    def test_browser_confirmation_cancellation_and_partial_failure(self):
        from playwright.sync_api import sync_playwright, expect
        with setup() as f,sync_playwright() as pw:
            public=subprocess.check_output(['openssl','x509','-in',str(f.root/'fullchain.pem'),'-pubkey','-noout'])
            der=subprocess.check_output(['openssl','pkey','-pubin','-outform','der'],input=public)
            digest=base64.b64encode(hashlib.sha256(der).digest()).decode()
            browser=pw.chromium.launch(executable_path=shutil.which('chromium'),headless=True,
                                       args=['--ignore-certificate-errors-spki-list='+digest])
            origin=f'https://127.0.0.1:{f.port}'
            def open_page(token):
                ctx=browser.new_context()
                ctx.add_cookies([dict(name='tunnelmgr_session',value=token,url=origin,secure=True)])
                page=ctx.new_page()
                page.set_default_timeout(7000)
                def route(req):
                    url=req.request.url
                    path=urlsplit(url).path
                    if not url.startswith(origin+'/'):
                        req.abort()
                    elif path.startswith('/api/') and path!='/api/v1/auth/session' and not path.startswith('/api/v1/mesh/wg-consent-'):
                        req.fulfill(json={'items':[],'status':None,'stale':False,'refreshing':False})
                    else:
                        req.continue_()
                page.route('**/*',route)
                page.goto(origin+'/#mesh',wait_until='domcontentloaded')
                expect(page.locator('#app')).to_be_visible()
                return page
            viewer=open_page(f.viewer)
            expect(viewer.locator('#meshWgEnroll')).to_have_count(0)
            expect(viewer.locator('#meshWgReadiness')).to_have_count(0)
            expect(viewer.locator('#meshRoutedApply')).to_be_hidden()
            page=open_page(f.admin)
            expect(page.locator('#meshWgEnroll')).to_have_count(0)
            expect(page.locator('#meshWgReadiness')).to_have_count(0)
            apply=page.locator('#meshRoutedApply')
            confirm=page.locator('#meshWgConfirm')
            cancel=page.locator('#meshWgCancel')
            report=page.locator('#meshWgConsent')
            expect(viewer.locator('#meshRemove')).to_be_hidden()
            # Upgrade with no trust file and a previously registered jump.
            f.trusted.clear()
            f.servers[1]['proxy_server_id']='alpha'
            hosts={row['host']:host_blob() for row in f.servers}
            commands=[]
            def probe(argv):
                commands.append(argv)
                host=argv[-1].split()[-1]
                return host+' ssh-ed25519 '+hosts[host]+'\n'
            def append(req,timeout):
                self.assertEqual(req['op'],'mesh-trust-add')
                for alias,(encoded,fp) in req['entries'].items():
                    identity.verified(alias,encoded,fp)
                    f.trusted[alias]=encoded
                return {'ok':True}
            with patch.object(identity,'probe',side_effect=probe),patch.object(panel,'privileged',side_effect=append):
                apply=page.locator('#meshRoutedApply')
                apply.click()
                expect(report.locator('input')).to_have_count(0)
                expect(report).to_contain_text('از طریق alpha')
                report.get_by_role('button',name='ثبت گروهی هویت در سرورها').click()
                def upload(keys):
                    contents=''.join(f'{ip} ssh-ed25519 {key}\n' for ip,key in keys.items())
                    page.locator('#serverMeshTrustFile').set_input_files(
                        dict(name='known_hosts',mimeType='text/plain',buffer=contents.encode()))
                    page.locator('#serverMeshTrustReview').click()
                    page.locator('#serverMeshTrustCommit').click()
                upload({ip:host_blob() for ip in hosts})
                expect(page.locator('#serverMeshTrustStatus')).to_contain_text('جایگزین نمی‌شود')
                self.assertFalse(f.trusted or f.writes)
                upload(hosts)
                expect(page.locator('#serverMeshTrustStatus')).to_contain_text('3 هویت ثبت شد')
                page.locator('[data-page="mesh"]').click()
                apply.click()
                expect(report).to_contain_text('برای فعال‌سازی')
                self.assertEqual(len(f.trusted),3)
                self.assertTrue(any('StrictHostKeyChecking=yes' in cmd for cmd in commands))
                cancel.click()
                expect(apply).to_be_enabled()
                self.assertFalse(f.writes)

            # Both delete scopes travel through HTTPS. The per-node adapter is isolated.
            operations=[]
            def snapshot(p,nodes,scope):
                return {n.name:{'rmesh-test':{'kind':scope}} for n in nodes}
            def call(p,node,plan,action):
                if action=='inspect':
                    return {'state':'ready','boot':False}
                operations.append((node.name,action))
                if plan['scope']=='active' and node.name=='bravo' and action=='remove':
                    raise TimeoutError()
                return {'state':'removed' if action=='remove' else 'restored'}
            with patch.object(actions,'snapshot',side_effect=snapshot),patch.object(actions,'node_action',side_effect=call):
                delete=page.locator('#meshRemove')
                delete.click()
                confirm.click()
                expect(confirm).to_contain_text('پاک‌سازی')
                cancel.click()
                expect(delete).to_be_enabled()
                self.assertFalse(operations)
                delete.click()
                confirm.click()
                expect(confirm).to_contain_text('پاک‌سازی')
                with page.expect_request('**/wg-consent-remove') as sent:
                    confirm.click()
                expect(confirm).to_contain_text('بازگرداندن')
                self.assertEqual(f.post('remove',sent.value.post_data_json)[0],409)
                confirm.click()
                expect(report).to_contain_text('بازگردانی تأیید شد')
                self.assertEqual(len(operations),8)
                operations.clear()
                delete.click()
                page.locator('#meshRemoveScope').select_option('active')
                confirm.click()
                expect(confirm).to_contain_text('حذف مش فعال')
                confirm.click()
                expect(report).to_contain_text('عملیات کامل نشد')
                self.assertEqual(operations,[('alpha','remove'),('bravo','remove'),('bravo','restore'),('alpha','restore')])
                expect(report).to_contain_text('بدون تغییر')
                self.assertFalse(f.writes)

            apply.click()
            expect(report.locator('li')).to_have_count(4)
            expect(report).to_contain_text('192.0.2.2')
            expect(report).to_contain_text('Core')
            cancel.click()
            expect(report).to_contain_text('هیچ مجوزی تغییر نکرد')
            self.assertFalse(f.writes)
            f.fault='version'
            apply.click()
            expect(report).to_contain_text('سازگار نیست')
            expect(confirm).to_be_hidden()
            f.fault='wait'
            apply.click()
            confirm.click()
            try:
                self.assertTrue(f.blocked.wait(4))
                with page.expect_response('**/wg-consent-cancel') as response:
                    cancel.click()
                self.assertEqual(response.value.status,200)
            finally:
                f.release.set()
            expect(report).to_contain_text('لغو شد')
            self.assertEqual(f.writes,['alpha'])
            f.fault='timeout'
            apply.click()
            confirm.click()
            expect(report).to_contain_text('متوقف شد')
            expect(report.locator('li').nth(1)).to_contain_text('قطعی نبود')
            self.assertEqual(f.writes,['alpha','bravo'])
            f.fault=''
            apply.click()
            with page.expect_request('**/wg-consent-enable') as sent:
                confirm.click()
            expect(report).to_contain_text('بررسی آمادگی پیش از Apply متوقف شد')
            replay=page.evaluate('''async ([url, body]) => (await fetch(url, {
                method:'POST', headers:{'Content-Type':'application/json'}, body
            })).status''',[URL+'enable',sent.value.post_data])
            self.assertEqual(replay,409)
            self.assertEqual(f.writes,['alpha','bravo','bravo','charlie'])
            expect(page.locator('#meshRoutedApply')).to_be_enabled()
            browser.close()


if __name__=='__main__':
    unittest.main(verbosity=2)
