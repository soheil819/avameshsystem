#!/usr/bin/env python3
"""Root helper fixtures with real files and no service or network access."""
import base64
from contextlib import ExitStack
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import Mock,patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tunnelmgr'))
import mesh_removal as rm
import mesh_panel
import mesh_identity
import mesh_wg_consent as consent
from mesh_ipsec import generate_mesh_psk,render_mesh_ipsec_profile


class Removal(unittest.TestCase):
    def setUp(self):
        stack=self.enterContext(ExitStack())
        self.base=Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.folder=self.base/'network'
        self.folder.mkdir(mode=0o700)
        self.foreign=self.folder/'ordinary.json'
        self.save('ordinary',dict(kind='ipip',interface='base'))
        self.before=self.foreign.read_bytes()
        stack.enter_context(patch.object(rm,'DIRECTORY',self.folder))
        stack.enter_context(patch.object(rm,'os',wraps=os)).geteuid.return_value=0
        original=Path.lstat
        def props(path):
            info=original(path)
            if path.is_dir() and path.is_relative_to(self.base):
                fields=list(info)
                fields[4]=0
                return os.stat_result(fields)
            return info
        stack.enter_context(patch.object(Path,'lstat',props))
        self.forbidden=stack.enter_context(patch('subprocess.run',side_effect=AssertionError('unexpected process')))
        self.addCleanup(self.forbidden.assert_not_called)
        self.addCleanup(lambda:self.assertEqual(self.foreign.read_bytes(),self.before))

    def save(self,ident,value):
        path=self.folder/(ident+'.json')
        path.touch(mode=0o600)
        path.write_text(json.dumps(value))
        return path

    def request(self,scope):
        return dict(op='mesh-removal',id='mesh',node='local',scope=scope,version=consent.VERSION,
                    action='inspect',transaction=os.urandom(32).hex(),digest=rm.digest(rm.inventory(scope)))

    def test_cold_proof_changed_file_and_rollback(self):
        args=dict(local_node='local',remote_node='edge',local_underlay='10.8.0.1',
                  remote_underlay='10.8.0.2',local_inner='10.9.0.0/31',remote_inner='10.9.0.1/31',
                  if_id=117,psk=generate_mesh_psk())
        result=render_mesh_ipsec_profile(**args)
        args.update(kind='ipsec-xfrm',interface=result.interface_name,connection_name=result.connection_name,
                    child_name=result.child_name,swanctl_conf=result.swanctl_conf,active=False,
                    inner_local=args.pop('local_inner'),inner_peer=args.pop('remote_inner'))
        name='rmesh-ipsec-original'
        path=self.save(name,args)
        req=self.request('legacy')
        with patch.object(rm,'is_cold',return_value=False) as cold:
            with self.assertRaises(ValueError):
                rm.handle(req)
            cold.return_value=True
            self.assertEqual(rm.handle(req)['state'],'ready')
            self.assertFalse((self.base/'mesh-wireguard-retired').exists())
            self.save(name,dict(args,kind='ipip'))
            with self.assertRaises(ValueError):
                rm.handle(dict(req,action='remove'))
            self.save(name,args)
            self.assertEqual(rm.handle(dict(req,action='remove'))['state'],'removed')
            self.assertFalse(path.exists())
            self.assertEqual(rm.handle(dict(req,action='restore'))['state'],'restored')
            self.assertTrue(json.loads(path.read_text())==args)
            with self.assertRaises(ValueError):
                rm.handle(dict(req,action='restore'))

    def active(self):
        state=runpy.run_path(str(ROOT/'scripts/check-mesh-wg-reconcile-event.py'))['fixture']()
        for ident,cfg in state['local'].items():
            self.save(ident,cfg)
        from mesh_wg_reconcile import installed_generation,compute_updates
        configs,edges=installed_generation(state)
        compute_updates(configs,edges,set(edges))
        stack=self.enterContext(ExitStack())
        stack.enter_context(patch.object(rm.link,'require_lab_opt_in'))
        stack.enter_context(patch.object(rm.routes,'verify_live_generation',return_value=True))
        stack.enter_context(patch.object(rm,'owned_link'))
        stack.enter_context(patch.object(rm.boot,'_unit_file_state',return_value='disabled'))
        stack.enter_context(patch.object(rm.boot,'_state',return_value='inactive'))
        return self.request('active')

    def route_only(self):
        self.active()
        for ident in rm.inventory('active'):
            if ident not in (rm.ADDRESS,rm.SELECT):
                (self.folder/(ident+'.json')).unlink()
        address=rm.inventory('active')[rm.ADDRESS]
        address['manifest']['routes']=[]
        self.save(rm.ADDRESS,address)
        self.save(rm.SELECT,{**address,'kind':'mesh-wg-route-select'})
        return self.request('active')

    def test_route_only_node_can_preview_remove_and_restore_exact_lease(self):
        req=self.route_only()
        original=rm.inventory('active')
        ops=[]
        def operate(ident,action,config):
            ops.append((ident,action))
            self.assertEqual(config,original[ident])
            if action=='delete':
                (self.folder/(ident+'.json')).unlink()
        with patch.object(rm,'run',return_value='[]'),patch.object(rm,'operate',side_effect=operate):
            self.assertEqual(rm.handle(req)['state'],'ready')
            self.assertFalse(ops)
            self.assertEqual(rm.handle(dict(req,action='remove'))['state'],'removed')
            self.assertEqual(rm.inventory('active'),{})
            self.assertEqual(rm.handle(dict(req,action='restore'))['state'],'restored')
            self.assertEqual(rm.inventory('active'),original)
        self.assertEqual(ops,[(rm.SELECT,'delete'),(rm.ADDRESS,'delete'),
                              (rm.ADDRESS,'start'),(rm.SELECT,'start')])
        rm.owned_link.assert_not_called()

    def test_route_only_cleanup_still_requires_exact_verified_empty_table(self):
        self.route_only()
        original=rm.inventory('active')
        address=original[rm.ADDRESS]
        address['manifest']['routes']=[dict(prefix='10.10.0.2/32',via='10.9.1.1',
                                         device='amwffeeddcc',edge='missing-link')]
        self.save(rm.ADDRESS,address)
        self.save(rm.SELECT,{**address,'kind':'mesh-wg-route-select'})
        original=rm.inventory('active')
        with patch.object(rm,'operate') as mutate:
            with self.assertRaises(ValueError):
                rm.handle(self.request('active'))
            mutate.assert_not_called()
        self.assertEqual(rm.inventory('active'),original)

    def test_active_rejects_foreign_routes_and_invalid_requests(self):
        req=self.active()
        dev=next(v['interface'] for v in rm.inventory('active').values() if 'interface' in v)
        with patch.object(rm,'run',return_value=json.dumps([dict(dev=dev,dst='10.1.2.0/24',protocol='static')])):
            with self.assertRaises(ValueError):
                rm.handle(req)
        for bad in (dict(req,scope='all'),dict(req,action='delete'),dict(req,path='/tmp/other'),dict(req,version='epsilon.07')):
            with self.assertRaises(ValueError):
                rm.handle(bad)
        self.assertFalse((self.base/'mesh-wireguard-retired').exists())

    def test_active_partial_failure_and_create_only_recovery(self):
        req=self.active()
        original=rm.inventory('active')
        order=[]
        def operate(ident,action,config):
            if action=='delete':
                order.append(ident)
                if len(order)==3:
                    raise RuntimeError()
                (self.folder/(ident+'.json')).unlink()
        with patch.object(rm,'run',return_value='[]'),patch.object(rm,'operate',side_effect=operate):
            self.assertEqual(rm.handle(req)['state'],'ready')
            self.assertEqual(rm.handle(dict(req,action='remove'))['state'],'restored')
            self.assertEqual(order[:2],[rm.SELECT,rm.ADDRESS])
            self.assertTrue(rm.inventory('active')==original)
            fresh=self.request('active')
            self.assertEqual(rm.handle(dict(fresh,action='remove'))['state'],'removed')
            self.save(rm.ADDRESS,dict(kind='foreign'))
            with self.assertRaises(ValueError):
                rm.handle(dict(fresh,action='restore'))
            self.assertEqual(rm.inventory('active'),{rm.ADDRESS:dict(kind='foreign')})

    def test_migrate_pin_file_append_only(self):
        def sample():
            return base64.b64encode(bytes.fromhex('0000000b')+b'ssh-ed25519'+bytes.fromhex('00000020')+os.urandom(32)).decode()
        original=sample()
        dest=self.base/'trust'
        dest.write_text('alpha@192.0.2.1 ssh-ed25519 '+original+'\n')
        dest.chmod(0o640)
        real=os.fstat
        def props(fd):
            row=list(real(fd))
            row[4]=0
            return os.stat_result(row)
        with patch.object(mesh_identity.wg,'PINS',dest),patch.object(os,'fstat',side_effect=props), \
             patch.object(mesh_identity,'os',wraps=os) as fake,patch.object(mesh_identity.pwd,'getpwnam',return_value=Mock(pw_gid=os.getgid())):
            fake.geteuid.return_value=0
            fake.fchown=Mock()
            key=sample()
            entry=[key,mesh_identity.fingerprint(key)]
            req=dict(op='mesh-trust-add',id='mesh',entries={'bravo@192.0.2.2':entry})
            self.assertTrue(mesh_identity.append(req)['ok'])
            self.assertTrue(mesh_identity.registry()['alpha@192.0.2.1']==original)
            with self.assertRaises(ValueError):
                mesh_identity.append(req)
            with self.assertRaises(ValueError):
                mesh_identity.append(dict(req,entries={'alpha@192.0.2.1':[sample(),entry[1]]}))
            self.assertEqual(dest.stat().st_mode&0o777,0o640)


if __name__=='__main__':
    unittest.main(verbosity=2)
