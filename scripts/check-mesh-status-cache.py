"""Check routed Mesh cache freshness, refresh coalescing and lifecycle hooks."""
from __future__ import annotations

import sys
import threading
import time
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tunnelmgr'))
import tunnelctl as panel


def wait_for(predicate,timeout=3):
    deadline=time.monotonic()+timeout
    while not predicate():
        assert time.monotonic()<deadline,'timed out waiting for Mesh status worker'
        time.sleep(.01)


def check():
    old_worker=panel.routed_mesh_status_async_worker
    old_live_read=panel.routed_mesh_status
    old_rows=panel.server_rows
    old_servers=panel.MONITOR_SERVERS
    old_sleep=panel.time.sleep
    old_request=panel.request_mesh_status_refresh
    entered=threading.Event();release=threading.Event()
    snapshot={'nodes':[{'id':'local'}],'links':[],'active_link_count':0}
    try:
        published=panel.cache_shared_mesh_status(snapshot)
        fresh=panel.routed_mesh_status_snapshot()
        assert fresh['status']==published and fresh['stale'] is False
        assert fresh['updated_at'] is not None and fresh['refreshing'] is False

        # A real status worker publishes its successful live read to central cache.
        panel.routed_mesh_status=lambda progress=None:snapshot
        assert panel.routed_mesh_status_async_worker(lambda phase:None)==snapshot
        assert panel.routed_mesh_status_snapshot()['status']==published

        def slow_worker(progress):
            entered.set();release.wait(2)
            return snapshot
        panel.routed_mesh_status_async_worker=slow_worker
        first=panel.request_mesh_status_refresh(force=True)
        assert first['state'] in ('queued','running')
        assert entered.wait(1)
        second=panel.request_mesh_status_refresh(force=True)
        assert second['id']==first['id'],(first,second)
        release.set()
        wait_for(lambda:panel.ROUTED_MESH_STATUS_OPERATION.status()['state']=='completed')
        assert panel.routed_mesh_status_snapshot()['status']==published

        # A failed forced refresh keeps the last successful snapshot and exposes its error.
        fail_entered=threading.Event();fail_release=threading.Event()
        def failed_worker(progress):
            fail_entered.set();fail_release.wait(2)
            raise RuntimeError('test refresh failure')
        panel.routed_mesh_status_async_worker=failed_worker
        panel.server_rows=lambda:[{'id':'edge'}]
        panel.server_rows=lambda:[{'id':'edge'}]
        with panel.SHARED_MESH_STATUS_LOCK:
            panel.SHARED_MESH_STATUS_UPDATED_AT=int(time.time())-panel.SHARED_MESH_STATUS_MAX_AGE_SECONDS-1
        panel.SHARED_MESH_STATUS_LAST_ATTEMPT=0
        stale=panel.routed_mesh_status_snapshot()
        assert stale['stale'] is True and stale['refreshing'] is True
        assert fail_entered.wait(1)
        fail_release.set()
        wait_for(lambda:panel.ROUTED_MESH_STATUS_OPERATION.status()['state']=='failed')
        failed=panel.routed_mesh_status_snapshot(trigger_stale_refresh=False)
        assert failed['status']==published and 'test refresh failure' in failed['last_error']

        # A concurrent tunnel-loss event must not resurrect the pre-removal graph.
        removed=panel.cache_shared_mesh_status({'nodes':[],'links':[],'wireguard_removed':True})
        assert removed['publication']>published['publication']
        assert panel.cache_shared_mesh_status(snapshot,previous_publication=published['publication']) is None
        assert panel.routed_mesh_status_snapshot(trigger_stale_refresh=False)['status']==removed

        # Startup warmup waits for monitor inventory, then queues one forced read.
        calls=[]
        panel.server_rows=lambda:[{'id':'edge'}]
        panel.MONITOR_SERVERS=[{'id':'local'},{'id':'edge'}]
        panel.request_mesh_status_refresh=lambda force=False:calls.append(force) or {'id':'warmup'}
        panel.mesh_status_warmup()
        assert calls==[True]

        # The independent periodic lifecycle requests refresh after each interval.
        panel.request_mesh_status_refresh=lambda force=False:calls.append(force) or {'state':'queued'}
        sleeps=[]
        def stop_after_tick(seconds):
            sleeps.append(seconds)
            if len(sleeps)>1:raise SystemExit
        panel.time.sleep=stop_after_tick
        try:panel.mesh_status_refresh_loop()
        except SystemExit:pass
        assert sleeps==[panel.SHARED_MESH_STATUS_MAX_AGE_SECONDS]*2
        assert calls[-1] is False
        print('check-mesh-status-cache: OK')
    finally:
        release.set()
        panel.routed_mesh_status_async_worker=old_worker
        panel.routed_mesh_status=old_live_read
        panel.server_rows=old_rows
        panel.MONITOR_SERVERS=old_servers
        panel.request_mesh_status_refresh=old_request
        panel.time.sleep=old_sleep


if __name__=='__main__':check()
