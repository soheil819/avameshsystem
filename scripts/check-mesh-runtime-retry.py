#!/usr/bin/env python3
"""Check recovery clears a stale initiator IKE_SA before retrying its child."""
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tunnelmgr'))

import mesh_runtime

_LOCKS = tempfile.TemporaryDirectory()
LOCK_DIR = Path(_LOCKS.name)


def run_profile(profile):
    with (patch.object(mesh_runtime.Path,'exists',return_value=False),
          patch.object(mesh_runtime,'XFRM_LOCK_DIR',LOCK_DIR),
          patch.object(mesh_runtime,'_verify_xfrm_interface'),
          patch.object(mesh_runtime,'prepare_ipsec_xfrm'),
          patch.object(mesh_runtime,'_child_sa_is_installed',return_value=False),
          patch.object(mesh_runtime,'_run') as run):
        mesh_runtime.apply_ipsec_xfrm(profile,True,'rmesh-ipsec-link-test-12345678')
    return [call.args[0] for call in run.call_args_list]


base={
    'interface':'ipsec12345678','if_id':0x12345678,
    'inner_local':'172.29.0.0/31','connection_name':'mesh_local_peer_12345678_deadbeef',
    'child_name':'child_12345678_deadbeef','initiator':True,
    'swanctl_conf':'connections {}\n',
}

commands=run_profile(dict(base))
terminate=['/usr/sbin/swanctl','--terminate','--ike',base['connection_name']]
initiate=['/usr/sbin/swanctl','--initiate','--ike',base['connection_name'],
          '--child',base['child_name']]
assert commands[-2:]==[terminate,initiate],commands

commands=run_profile({**base,'initiator':False})
assert not any(command[:2] in (['/usr/sbin/swanctl','--terminate'],
                               ['/usr/sbin/swanctl','--initiate']) for command in commands),commands

with (patch.object(mesh_runtime.Path,'exists',return_value=False),
      patch.object(mesh_runtime,'XFRM_LOCK_DIR',LOCK_DIR),
      patch.object(mesh_runtime,'prepare_ipsec_xfrm'),
      patch.object(mesh_runtime,'_child_sa_is_installed',return_value=True),
      patch.object(mesh_runtime,'_run') as run):
    mesh_runtime.apply_ipsec_xfrm(base,True,'rmesh-ipsec-link-test-12345678')
assert not any(command[:2] in (['/usr/sbin/swanctl','--terminate'],
                               ['/usr/sbin/swanctl','--initiate'])
               for command in (call.args[0] for call in run.call_args_list))

print('check-mesh-runtime-retry: OK')
