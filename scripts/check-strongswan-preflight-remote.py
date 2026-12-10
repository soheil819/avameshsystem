"""Exercise the actual panel's preflight path with a read-only SSH double."""
import ast
import pathlib
import subprocess
import types
from unittest import mock

root = pathlib.Path(__file__).resolve().parents[1]
source = root / 'tunnelmgr/tunnelctl.py'
tree = ast.parse(source.read_bytes(), str(source))
target = {'remote_ipsec_preflight', 'install_remote'}
only = ast.Module(body=[node for node in tree.body
    if isinstance(node, ast.FunctionDef) and node.name in target], type_ignores=[])
namespace = {'__file__': str(source), 'pathlib': pathlib}
namespace['ssh_argv'] = lambda server: ['ssh', server['id']]
exec(compile(only, str(source), 'exec'), namespace)
server = {'id': 'fixture'}
conflict = b'AVATUN_IPSEC_CONFLICT: isolated fixture\n'
with mock.patch.object(subprocess, 'run', return_value=types.SimpleNamespace(
        returncode=78, stderr=conflict, stdout=b'')) as run:
    namespace['subprocess'] = subprocess
    assert namespace['remote_ipsec_preflight'](server)['code'] == 'ipsec-conflict'
    try:
        namespace['install_remote'](server)
    except RuntimeError as err:
        assert 'AVATUN_IPSEC_CONFLICT' in str(err)
    else:
        raise AssertionError('The installer continued after a conflict')
    assert run.call_count == 2  # independent direct check and install attempt
    assert all(call.args[0] == ['ssh', 'fixture', 'sh -s']
               and call.kwargs['input'] == (root / 'scripts/check-strongswan-preflight.sh').read_bytes()
               for call in run.call_args_list)

for returncode, output, expected in [(0, b'AVATUN_IPSEC_PREFLIGHT_OK\n', True),
                                     (0, b'unexpected login output\n', False),
                                     (255, b'', False)]:
    with mock.patch.object(subprocess, 'run', return_value=types.SimpleNamespace(
            returncode=returncode, stderr=b'', stdout=output)):
        try:
            actual = namespace['remote_ipsec_preflight'](server)['ok']
        except RuntimeError:
            actual = False
        assert actual is expected, (returncode, output)

print('The central panel checks through SSH and blocks the bundle before upload on conflict.')

# Check the actual panel's bundle and remote installer command for a
# qualified MMD node. No package versions or HAProxy secrets should travel.
import io
import sys
import tarfile
sys.path.insert(0,str(root/'tunnelmgr'))
import tunnelctl as t

seen=[]
def ssh_call(args, **kw):
    if args[-1]=='sh -s':
        return types.SimpleNamespace(returncode=0,stderr=b'',
            stdout=b'AVATUN_IPSEC_PREFLIGHT_OK\nAVATUN_IPSEC_MODE=isolated-mmd\nAVATUN_IPSEC_RUNTIME=unavailable\n')
    assert 'scripts/update-release.sh' in args[-1] and 'mktemp -d' in args[-1]
    assert 'AVATUN_INSTALL_EXPECT_ISOLATED=1' in args[-1]
    with tarfile.open(fileobj=io.BytesIO(kw['input'])) as bundle:
        members=set(bundle.getnames())
        assert 'scripts/update-release.sh' in members
        assert 'packaging/tmpfiles.d/avamesh-ike.conf' in members
        assert 'runtime/haproxy-stats.json' not in members
        assert 'runtime/slave-package-lock.json' not in members
    seen.append(True)
    return types.SimpleNamespace(returncode=0,stderr=b'',stdout=b'dummy install success')
with mock.patch.object(t,'ssh_argv',return_value=['ssh','fixture']), \
        mock.patch.object(t,'server_remote',return_value={'app_version':t.APP_VERSION}), \
        mock.patch.object(t,'privileged',side_effect=AssertionError('unexpected HAProxy change')), \
        mock.patch.object(t,'slave_package_lock',side_effect=AssertionError('unexpected package sync')), \
        mock.patch.object(subprocess,'run',side_effect=ssh_call):
    check=t.remote_ipsec_preflight({'id':'fixture'})
    assert check=={'ok':True,'mode':'isolated-mmd','ike_runtime_ready':False}
    assert t.install_remote({'id':'fixture'})['ok']
assert seen==[True]
print('Qualified MMD node uses the transactional panel-only bundle, without package locks or HAProxy config.')
