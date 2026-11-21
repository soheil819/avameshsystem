"""Exercise SSH fallback and write replay policy at the remote request boundary."""
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tunnelmgr'))
import tunnelctl as t

node = dict(id='node', host='192.0.2.1', identity='key', user='manager')
jump = dict(id='jump', host='192.0.2.2', identity='key', user='manager')
timeout = subprocess.TimeoutExpired('ssh', 1)
success = subprocess.CompletedProcess([], 0, '{"ok": true}', '')
with patch.object(t, 'server_rows', return_value=[node, jump]):
    with patch.object(t.subprocess, 'run', side_effect=[timeout, success]) as run:
        assert t.server_remote(node, {'op': 'network-info'})['ok']
        assert run.call_count == 2
        assert any('ProxyCommand=' in arg for arg in run.call_args.args[0])
    with patch.object(t.subprocess, 'run', side_effect=timeout) as run:
        try:
            t.server_remote(node, {'op': 'mesh-view-store'})
        except RuntimeError:
            pass
        else:
            raise AssertionError('ambiguous write timeout must reach the caller')
        assert run.call_count == 1
        assert any('ProxyCommand=' in arg for arg in run.call_args.args[0])
print('check-mesh-ssh-fallback: OK')
