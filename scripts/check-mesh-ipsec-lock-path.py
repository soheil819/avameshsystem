"""Regression test for the shared, narrowly writable Mesh IPsec lock path."""
import errno
import fcntl
import os
from pathlib import Path
import stat
import sys
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tunnelmgr'))
import mesh_runtime

path = '/run/tunnelmgr-netstate/mesh-ipsec-locks'
assert str(mesh_runtime.XFRM_LOCK_DIR) == path
tmpfiles_path = 'packaging/tmpfiles.d/avamesh-ike.conf'
assert f'd {path} 0700 root root -' in (ROOT / tmpfiles_path).read_text().splitlines()
privd = (ROOT / 'packaging/systemd/tunnelmgr-privd.service').read_text()
network = (ROOT / 'packaging/systemd/tunnelmgr-network@.service').read_text()
writable = lambda unit: next(line.partition('=')[2].split() for line in unit.splitlines()
                             if line.startswith('ReadWritePaths='))
assert 'ProtectSystem=strict' in privd
assert path in writable(privd) and '/run/lock' not in writable(privd)
assert '/run' in writable(network) or path in writable(network)
installer = (ROOT / 'scripts/install-preview.sh').read_text()
assert tmpfiles_path in installer and 'systemd-tmpfiles --create' in installer

with tempfile.TemporaryDirectory() as work:
    private = Path(work) / 'mesh-ipsec-locks'
    private.mkdir(mode=0o700)
    lock = private / 'tunnelmgr-mesh-ipsec-rmesh-fixture.lock'
    seen = []

    def check_held(profile, up, profile_name):
        with lock.open('rb') as other:
            try:
                fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError as exc:
                assert exc.errno in (errno.EACCES, errno.EAGAIN)
            else:
                raise AssertionError('Mesh operation did not hold the shared lock')
        assert stat.S_IMODE(lock.stat().st_mode) == 0o600
        seen.append((up, lock.stat().st_ino))

    with patch.object(mesh_runtime, 'XFRM_LOCK_DIR', private), \
         patch.object(mesh_runtime, '_apply_ipsec_xfrm_locked', side_effect=check_held):
        mesh_runtime.apply_ipsec_xfrm({}, True, 'rmesh-fixture')
        mesh_runtime.apply_ipsec_xfrm({}, False, 'rmesh-fixture')
    assert [row[0] for row in seen] == [True, False]
    assert seen[0][1] == seen[1][1]
    with lock.open('rb') as released:
        fcntl.flock(released, fcntl.LOCK_EX | fcntl.LOCK_NB)

print('check-mesh-ipsec-lock-path: OK')
