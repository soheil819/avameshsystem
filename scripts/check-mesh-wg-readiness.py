#!/usr/bin/env python3
"""Offline Mesh setup and normal Apply. Set AVAMESH_BROWSER=1 for Chromium."""
import base64
import contextlib
import hashlib
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch, Mock
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tunnelmgr'))
import mesh_wg_profile as wg
import mesh_wg_cold_boot as boot
import tunnelctl as panel
import mesh_wg_enrollment as enrollment
import mesh_wg_consent as consent
import mesh_panel

http = runpy.run_path(str(ROOT / 'scripts/check-mesh-wg-http.py'))
STANDARD = http['STANDARD']
PREFLIGHT = '/api/v1/mesh/routed-wireguard-preflight'


def as_root(info):
    fields = list(info)
    fields[4] = 0  # emulate stat.st_uid only, preserving actual mode/type
    return os.stat_result(fields)


@contextlib.contextmanager
def sandbox(root):
    real_lstat, real_fstat = Path.lstat, os.fstat
    def lstat(path):
        info = real_lstat(path)
        if path == root or path.parent == root:
            return as_root(info)
        return info
    with patch.object(wg, '_GATE', root/'core'), patch.object(boot, '_BOOT_GATE', root/'no-boot'), \
         patch.object(Path, 'lstat', lstat), patch.object(wg, 'require_mesh_tools'), \
         patch.object(wg, 'os', wraps=os) as filesystem:
        filesystem.geteuid.return_value = 0
        filesystem.fstat.side_effect = lambda fd: as_root(real_fstat(fd))
        filesystem.O_RDONLY, filesystem.O_DIRECTORY = os.O_RDONLY, os.O_DIRECTORY
        filesystem.O_WRONLY, filesystem.O_NOFOLLOW = os.O_WRONLY, os.O_NOFOLLOW
        filesystem.O_CREAT, filesystem.O_EXCL = os.O_CREAT, os.O_EXCL
        yield filesystem


class Consent(unittest.TestCase):
    def test_local_only_explicit_idempotent(self):
        with tempfile.TemporaryDirectory() as path, sandbox(Path(path)) as fs:
            for args in (['status'], ['enable'], ['enable','--confirm','/tmp/other']):
                with self.assertRaises(SystemExit):
                    wg.setup_cli(args)
            fs.geteuid.return_value = 1000
            with self.assertRaisesRegex(SystemExit, 'root'):
                wg.setup_cli(['enable','--confirm'])
            fs.geteuid.return_value = 0
            wg.require_mesh_tools.side_effect = ValueError('missing wg')
            with self.assertRaisesRegex(SystemExit, 'missing wg'):
                wg.setup_cli(['enable','--confirm'])
            wg.require_mesh_tools.side_effect = None
            self.assertEqual(list(Path(path).iterdir()), [])
            wg.setup_cli(['enable','--confirm'])
            info = wg._GATE.lstat()
            self.assertEqual(info.st_mode & 0o777, 0o600)
            wg.setup_cli(['status'])
            wg.setup_cli(['enable','--confirm'])
            self.assertEqual(info.st_ino, wg._GATE.lstat().st_ino)
            self.assertEqual(list(Path(path).iterdir()), [wg._GATE])

    def test_no_repair_or_follow(self):
        with tempfile.TemporaryDirectory() as path, sandbox(Path(path)):
            target = Path(path)/'keep'
            target.write_text('unchanged')
            wg._GATE.symlink_to(target)
            with self.assertRaisesRegex(SystemExit, 'unsafe'):
                wg.setup_cli(['enable','--confirm'])
            self.assertEqual(target.read_text(), 'unchanged')
            self.assertTrue(wg._GATE.is_symlink())
            wg._GATE.unlink()
            Path(path).chmod(0o777)
            with self.assertRaisesRegex(SystemExit, 'Unsafe'):
                wg.setup_cli(['enable','--confirm'])
            self.assertFalse(wg._GATE.exists())
            Path(path).chmod(0o700)
            wg._GATE.touch()
            wg._GATE.chmod(0o666)
            with self.assertRaisesRegex(ValueError, 'unsafe'):
                wg.require_lab_opt_in()
            with patch.object(Path,'lstat',return_value=Mock(st_uid=1001,st_mode=0o40755)):
                with self.assertRaisesRegex(ValueError, 'unsafe'):
                    wg.require_lab_opt_in()


def tunnel(a, b):
    return dict(id='private-link', metadata=dict(transport='ipip', interface='ipip1',
                tun_local=a+'/30', tun_remote=b+'/30'), health=dict(reachable=True), live=dict(active=True))


@contextlib.contextmanager
def topology(root,simple=True):
    left, right = '10.8.0.1', '10.8.0.2'
    local, remote = tunnel(left, right), tunnel(right, left)
    snapshot = dict(networks=['10.8.0.0/30'], interfaces=['ipip1'], udp_ports=[], udp_inventory_ok=True)
    mode = (root/'case').read_text()
    def record(line):
        with (root/'events').open('a') as stream:
            print(line, file=stream)
    def key(sid, _servers):
        record('key '+sid)
        data = base64.b64encode((b'a' if sid == 'local' else b'b') * 32).decode()
        return dict(private_key=data, public_key=data)
    def action(sid, _servers, ident, op, *args):
        record(f'{op} {sid} {ident}')
        assert ident.startswith('rmesh-wg-') and op in ('validate','create','start')
        return {'ok': True}
    def read(sid, _servers, **kwargs):
        if mode == 'legacy' and sid == 'edge':
            return {'rmesh-bgp': {'config': {'kind':'mesh-bgp','mesh_pool':'10.253.0.0/16'}}}
        return {}
    def check(links, static=False, *, node='local'):
        assert static and len(links)==1 and links[0]['tunnel']=='private-link'
        item = local if node == 'local' else remote
        a,b = (left,right) if node == 'local' else (right,left)
        dev = 'eth0' if node=='edge' and mode=='escape' else 'ipip1'
        facts = [[], [], [], [], [dict(ifname='ipip1', flags=['UP'], mtu=1380, linkinfo=dict(info_kind='ipip'))],
                 [dict(ifname='ipip1', addr_info=[dict(family='inet',local=a)])],
                 [{'dev':dev,'from':a,'dst':b}]]
        if node=='edge' and mode in ('l2tp','l2tp_unproved'):
            item={**item,'metadata':{**item['metadata'],'transport':'l2tpv3','native_profile':'native-private-link'}}
            facts[4][0].pop('linkinfo')
            facts[4][0]['link_type']='ether'
        def proof(req, timeout):
            assert mode in ('l2tp','l2tp_unproved') and node=='edge' and req==dict(
                op='profile',group='network',id='native-private-link',action='mesh-l2tp-proof',
                interface='ipip1',source=a,endpoint=b)
            return {'ok':mode=='l2tp'}
        def ping(argv, **kwargs):
            assert argv[0]=='/usr/bin/ping' and argv[-3:]==['-I','ipip1',b]
            record('bound '+node)
            return Mock(returncode=0)
        with patch.object(wg,'_GATE', root/('core' if node=='local' else 'edge')), \
             patch.object(panel,'find',return_value=item), patch.object(panel,'ip_json',side_effect=facts), \
             patch.object(panel,'subprocess',Mock(run=ping)), patch.object(panel,'privileged',side_effect=proof):
            return real_check(links, static)
    def rpc(server, data):
        assert server['id']=='edge'
        if data['op']=='network-info':
            return snapshot
        if data['op']=='mesh-wg-host-check':
            if mode=='secret':
                raise RuntimeError('sensitive SSH details')
            if mode=='tool':
                raise RuntimeError('Mesh tool unavailable: /usr/bin/wg')
            try:
                return check(data['links'],data['static'],node='edge')
            except ValueError as error:
                raise RuntimeError(str(error)) from None
        assert data['op']=='mesh-wg-verify'
        record('verify edge')
        return {'ok':True}
    def verify(_checks):
        record('verify local')
        return {'ok':True}
    real_check = panel.mesh_wg_host_check
    with contextlib.ExitStack() as stack:
        values = dict(MONITOR_SERVERS=[dict(id='edge',reachable=True,tunnels=[remote])],
            MONITOR_TUNNELS={local['id']:local['health']}, rows=lambda:[local],
            server_rows=lambda:[{'id':'edge'}], network_snapshot=lambda:snapshot,
            _routed_mesh_keypair=key, _routed_mesh_profile_action=action,
            _routed_mesh_profile_snapshot=read, mesh_wg_verify_host=verify, mesh_wg_host_check=check,
            server_remote=rpc)
        for name in ('install_remote','privileged','_routed_mesh_ipsec_apply_locked','tunnel_health'):
            values[name] = Mock(side_effect=AssertionError('unexpected '+name))
        for name,value in values.items():
            stack.enter_context(patch.object(panel,name,value))
        if not simple:
            yield
            return
        nodes=(enrollment.Node('edge','192.0.2.10'),enrollment.Node('local','Core'))
        stack.enter_context(patch.object(enrollment,'roster',return_value=nodes))
        stack.enter_context(patch.object(mesh_panel.identity,'plan',return_value=nodes[:-1]))
        mutex=threading.Lock()
        def contact(node,body,_):
            with mutex,patch.object(wg,'_GATE',root/('core' if node.name=='local' else node.name)),patch.object(consent,'os',Mock(geteuid=lambda:0)):
                return consent.handle(body)
        stack.enter_context(patch.object(enrollment,'contact',side_effect=contact))
        yield


def worker(data, automatic, progress,approval=None):
    # Spawn creates a separate interpreter. Re-establish every fake there.
    root, inventory = data
    with sandbox(root), topology(root):
        return panel.mesh_apply_process(inventory, automatic, progress,approval=approval)


@contextlib.contextmanager
def fixture(simple=True):
    with tempfile.TemporaryDirectory() as directory, contextlib.ExitStack() as stack:
        root=Path(directory).resolve()
        (root/'case').write_text('ok')
        (root/'events').touch()
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
                        '-subj','/CN=panel.test','-keyout',str(root/'privkey.pem'),
                        '-out',str(root/'fullchain.pem')],check=True,capture_output=True)
        job=panel.MeshApplyJob(threading.RLock(),lambda:(root,panel.mesh_wg_candidates()),worker,lambda _:None)
        for name,value in dict(BASE=root,DB=root/'test.sqlite',PANEL_TLS_DIR=root,SESSIONS={},
                               ROUTED_MESH_APPLY_OPERATION=job).items():
            stack.enter_context(patch.object(panel,name,value))
        with panel.db() as db:
            db.execute("INSERT INTO accounts(name,role,digest) VALUES(?,?,?)",
                       ('admin','admin',panel.password_digest('fixture-password')))
        token=panel._new_session('admin','admin')
        stack.enter_context(sandbox(root))
        stack.enter_context(topology(root,simple))
        with http['running_panel'](https='0',force_totp='0',remote=False) as port:
            yield root, port, token, job


class Entry(unittest.TestCase):
    def test_live_l2tp_needs_root_kernel_attestation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for mode in ('l2tp_unproved','l2tp'):
                (root/'case').write_text(mode)
                for gate in ('core','edge'):
                    (root/gate).touch(mode=0o600,exist_ok=True)
                with sandbox(root), topology(root):
                    if mode=='l2tp':
                        _,_,evidence,_=panel.routed_mesh_wireguard_preflight(material=True,static=True)
                        self.assertEqual(len(evidence),2)
                    else:
                        with self.assertRaisesRegex(ValueError,'edge'):
                            panel.routed_mesh_wireguard_preflight(material=True,static=True)

    def test_real_https_and_spawn(self):
        with fixture() as (root,port,token,job):
            def send(path,body=None):
                return http['send'](port,root,path,token,body=body)
            def apply():
                nodes=mesh_panel.live(panel)
                if (root/'case').read_text()=='ok':
                    code,ready=send('/api/v1/mesh/wg-consent-ready')
                    self.assertEqual(code,200,ready)
                    ticket=ready['ticket']
                else:
                    # Simulate changed conditions after approving a previously good review.
                    ticket=panel.MESH_CONSENT.issue(panel.SESSIONS[token],'build',nodes,
                        (enrollment.generation(nodes),dict(mode='fresh',digest='stale')))
                body=dict(ticket=ticket,confirm=True)
                code,out=send(STANDARD,body)
                self.assertEqual(code,202,out)
                self.assertEqual(send(STANDARD,body)[0],409)
                deadline=time.monotonic()+15
                while time.monotonic()<deadline:
                    time.sleep(.12)
                    code,status=send(STANDARD+'-status',{'id':out['id']})
                    self.assertEqual(code,200)
                    if status['state'] not in ('queued','running'):
                        return status
                self.fail('job timeout')
            self.assertEqual(send(STANDARD)[0],400)
            self.assertEqual(job.status()['state'],'idle')
            self.assertFalse((root/'core').exists())
            wg.setup_cli(['enable','--confirm'])
            for case, expected in [('disabled','ساخت/اعمال Mesh'), ('unsafe','ناامن'), ('escape','رابط'),
                                   ('secret','دسترسی'), ('tool','/usr/bin/wg'), ('legacy','مهاجرت')]:
                (root/'case').write_text(case)
                if case!='disabled':
                    (root/'edge').touch()
                    (root/'edge').chmod(0o666 if case=='unsafe' else 0o600)
                status=apply()
                self.assertEqual(status['state'],'failed',status)
                self.assertIn('edge',status['error'])
                self.assertIn(expected,status['error'])
                self.assertNotIn('sensitive',status['error'])
                self.assertLessEqual(set((root/'events').read_text().splitlines()),{'bound local'})
            (root/'case').write_text('ok')
            self.assertEqual(send(PREFLIGHT),(200,{'ok':True,'nodes':2,'verified_endpoints':2}))
            self.assertLessEqual(set((root/'events').read_text().splitlines()),{'bound local','bound edge'})
            (root/'events').write_text('')
            status=apply()
            self.assertEqual(status['state'],'completed',status)
            result=status['result']
            self.assertEqual((result['backend'],result['nodes'],result['links']),('wireguard-static',2,1))
            events=(root/'events').read_text().splitlines()
            self.assertEqual(events[:2],['bound local','bound edge'])
            self.assertEqual(sum(line.startswith('create ') for line in events),6)
            for sid in ('local','edge'):
                self.assertEqual(events.count('verify '+sid),2)

    @unittest.skipUnless(os.getenv('AVAMESH_BROWSER')=='1','optional Playwright + Chromium')
    def test_real_panel_button(self):
        from playwright.sync_api import sync_playwright, expect
        with fixture() as (root,port,token,job), sync_playwright() as pw:
            public=subprocess.check_output(['openssl','x509','-in',str(root/'fullchain.pem'),'-pubkey','-noout'])
            der=subprocess.check_output(['openssl','pkey','-pubin','-outform','der'],input=public)
            pin=base64.b64encode(hashlib.sha256(der).digest()).decode()
            browser=pw.chromium.launch(executable_path=shutil.which('chromium'),headless=True,
                                       args=['--ignore-certificate-errors-spki-list='+pin])
            try:
                origin=f'https://127.0.0.1:{port}'
                ctx=browser.new_context()
                ctx.add_cookies([dict(name='tunnelmgr_session',value=token,url=origin,secure=True)])
                page=ctx.new_page()
                def requests(route):
                    url=route.request.url
                    path=urlsplit(url).path
                    if not url.startswith(origin+'/'):
                        route.abort()
                    elif path.startswith('/api/') and not path.startswith('/api/v1/mesh/wg-consent-') and path not in (
                            '/api/v1/auth/session',STANDARD,STANDARD+'-status',PREFLIGHT):
                        route.fulfill(json={'items':[], 'status':None, 'refreshing':False, 'stale':False})
                    else:
                        route.continue_()
                page.route('**/*',requests)
                page.on('dialog',lambda d:d.accept())
                page.goto(origin+'/#mesh',wait_until='domcontentloaded')
                apply=page.locator('#meshRoutedApply')
                report=page.locator('#meshWgConsent')
                confirm=page.locator('#meshWgConfirm')
                expect(page.locator('#meshWgEnroll')).to_have_count(0)
                expect(page.locator('#meshWgReadiness')).to_have_count(0)
                apply.click(timeout=8000)
                expect(report).to_contain_text('edge')
                self.assertFalse((root/'core').exists())
                self.assertEqual(job.status()['state'],'idle')
                page.locator('#meshWgCancel').click()
                expect(apply).to_be_enabled()
                self.assertFalse((root/'core').exists())
                self.assertEqual(job.status()['state'],'idle')
                apply.click()
                expect(confirm).to_be_visible()
                confirm.click()
                expect(page.locator('#meshRoutedPlanResult')).to_contain_text('تأیید نهایی موفق بود',timeout=12000)
                self.assertTrue((root/'core').exists() and (root/'edge').exists())
                self.assertEqual(job.status()['result']['backend'],'wireguard-static')
            finally:
                browser.close()


if __name__=='__main__':
    unittest.main(verbosity=2)
