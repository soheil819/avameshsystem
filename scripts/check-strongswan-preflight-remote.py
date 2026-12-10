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
