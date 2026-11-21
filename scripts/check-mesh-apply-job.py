"""Exercise the spawned worker, contention, cancellation and retained job results."""
import os
import sys
import threading
import time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tunnelmgr'))
from mesh_apply_job import MeshApplyJob


def apply(inventory, automatic, report):
    report('testing')
    if not automatic:
        for _ in range(100):
            time.sleep(.03)
            report('testing')
    return {'pid': os.getpid(), 'snapshot': inventory}


if __name__ == '__main__':
    published = []
    job = MeshApplyJob(threading.RLock(), lambda: 'current', apply, published.append)
    first = job.start('admin')
    assert job.start('admin')['id'] == first['id']
    ready = time.monotonic() + 5
    while job.status()['phase'] != 'testing':
        assert time.monotonic() < ready, job.status()
        time.sleep(.02)
    result = []
    queued = threading.Thread(target=lambda: result.append(job.start('inventory', automatic=True)))
    queued.start()
    job.cancel(first['id'])
    queued.join(5)
    assert job.status(first['id'])['state'] == 'cancelled'
    assert result[0]['state'] == 'completed', result
    assert published == [{'pid': result[0]['pid'], 'snapshot': 'current'}]
    assert published[0]['pid'] != os.getpid()
    print('check-mesh-apply-job: OK')
