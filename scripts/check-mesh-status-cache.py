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


def check_inventory_gap():
    def remote(reachable,tunnels,host='edge.example'):
        return {'id':'edge','host':host,'reachable':reachable,'tunnels':tunnels}
    def tunnel(state,**details):
        return {'id':'tun','health':{'state':state,**details}}
    old={'edge':remote(True,[tunnel('up')])}
    diff=panel._mesh_monitor_tunnel_changes

    assert diff({}, {}, old, [remote(False,[])])==(False,set(),{})
    assert diff({}, {}, {'edge':remote(False,[])}, [remote(True,[])])==(False,set(),{})
    assert diff({}, {}, old, [remote(True,[],host='replacement.example')])==(False,set(),{})
    assert diff({}, {}, old, [remote(True,[tunnel('error',reachable=False,probe_error='SSH')])])==(False,set(),{})
    assert diff({}, {}, old, [remote(True,[])])==(True,{('edge','tun')},{})
    assert diff({}, {}, old, [remote(True,[tunnel('down',reachable=False,probe_error='no ping reply')])])==(
        False,set(),{('edge','tun'):False})
    assert diff({'local-tun':{'state':'up'}}, {}, old, [remote(False,[])])==(
        True,{('local','local-tun')},{('local','local-tun'):False})

    from unittest.mock import patch
    with patch.object(panel,'server_remote',return_value={'services':[]}):
        assert panel.server_probe({'id':'edge','host':'edge.example'})['reachable'] is False
    with patch.object(panel,'server_remote',return_value={'items':[]}):
        assert panel.server_probe({'id':'edge','host':'edge.example'})['reachable'] is True

    payload={'links':[{'a':'local','b':'edge','active':True}],'nodes':[{'id':'edge','active':True}],
             'active_link_count':1,'verified_route_count':2,'ready':True,'applied':True}
    panel.cache_shared_mesh_status(payload)
    previous=panel.routed_mesh_status_snapshot(trigger_stale_refresh=False)
    panel.mark_shared_mesh_inventory_unknown({'not-in-mesh'})
    assert panel.routed_mesh_status_snapshot(trigger_stale_refresh=False)['status']==previous['status']
    panel.mark_shared_mesh_inventory_unknown({'edge'})
    stale=panel.routed_mesh_status_snapshot(trigger_stale_refresh=False)
    assert stale['stale'] is True and stale['updated_at']==previous['updated_at']
    for key in ('links','nodes','active_link_count','verified_route_count'):
        assert stale['status'][key]==payload[key]
    assert stale['status']['state']=='unknown' and stale['status']['applied'] is False
    assert stale['status']['publication']>previous['status']['publication']
    panel.mark_shared_mesh_inventory_unknown({'edge'})
    assert panel.routed_mesh_status_snapshot(trigger_stale_refresh=False)['status']==stale['status']


def check_monitor_loop_gap_then_recovery():
    from contextlib import ExitStack
    from types import SimpleNamespace
    from unittest.mock import patch
    host='edge.example'
    def snapshot(*,reachable=True,health=None):
        tunnels=[] if health is None else [{'id':'tun','health':health}]
        return {'id':'edge','host':host,'reachable':reachable,'tunnels':tunnels}
    up=snapshot(health={'state':'up','reachable':True})
    gap=snapshot(reachable=False)
    unknown=snapshot(health={'state':'monitor-only','reachable':None})
    down=snapshot(health={'state':'down','reachable':False})
    calls=[]
    def pause(_):
        calls.append(('tick',))
        if calls.count(('tick',))==5:
            raise SystemExit
    inventory_threads=[]
    def probe(_):
        inventory_threads.append(threading.current_thread())
        return next(samples)
    hooks={'MONITOR_SERVERS':[],'MONITOR_TUNNELS':{},'rows':lambda:[],
           'server_rows':lambda:[{'id':'edge','host':host}],
           'server_probe':probe,'probe_tunnel_links':lambda *_:None,
           'refresh_forwards_from_inventory':lambda *_:None,'update_tunnel_traffic':lambda *_:None,
           'privileged':lambda *_:{},'update_forward_traffic_many':lambda *_:None,
           'tunnel_traffic_index':lambda:{},
           'request_mesh_status_refresh':lambda:calls.append(('refresh',)),
           'mark_shared_mesh_inventory_unknown':lambda ids:calls.append(('stale',ids)),
           'mark_shared_mesh_tunnel_loss':lambda ids,reason:calls.append(('loss',ids,reason)),
           'queue_mesh_reconcile':lambda reason,urgent=False:calls.append(('reconcile',reason,urgent))}
    samples=iter([up,gap,gap,unknown,down])
    with ExitStack() as stack:
        for name,value in hooks.items():stack.enter_context(patch.object(panel,name,value))
        stack.enter_context(patch.object(panel.subprocess,'run',return_value=SimpleNamespace(stdout='active')))
        stack.enter_context(patch.object(panel.time,'sleep',side_effect=pause))
        try:panel.monitor_loop()
        except SystemExit:pass
    assert calls[:5]==[('tick',),('stale',{'edge'}),('tick',),('stale',{'edge'}),('tick',)],calls
    assert len([row for row in calls if row[0]=='loss'])==1,calls
    assert ('reconcile','tunnel-health-changed:edge:tun',True) in calls,calls
    assert ('reconcile','server-inventory-recovered',False) in calls,calls
    assert calls.count(('refresh',))==1,calls
    assert len(inventory_threads)==5 and len(set(inventory_threads))==1,inventory_threads
    assert not inventory_threads[0].is_alive(), 'inventory worker outlived its monitor'


def check_failed_inventory_batch_drains_workers():
    from concurrent.futures import ThreadPoolExecutor
    from unittest.mock import patch
    running=threading.Event()
    release=threading.Event()
    draining=threading.Event()
    drained=threading.Event()

    def probe(server):
        if server=='slow':
            running.set()
            assert release.wait(5)
            drained.set()
            return server
        if server=='fail':
            assert running.wait(5)
            raise RuntimeError('fixture probe failed')
        return server

    def wait_for_running(futures):
        from concurrent.futures import wait
        draining.set()
        return wait(futures)

    with ThreadPoolExecutor(max_workers=2) as inventory, ThreadPoolExecutor(max_workers=1) as caller:
        with patch.object(panel,'server_probe',side_effect=probe), patch.object(panel,'wait',side_effect=wait_for_running):
            batch=caller.submit(panel._monitor_remote_probes,inventory,['fail','slow'])
            try:
                assert draining.wait(5), 'unexpected error was not handled'
                assert not batch.done(), 'failed batch returned with a probe still running'
            finally:
                release.set()
            try:batch.result(timeout=5)
            except RuntimeError as error:assert str(error)=='fixture probe failed'
            else:raise AssertionError('probe error was swallowed')
            assert drained.is_set(), 'failed batch did not drain its workers'
            assert panel._monitor_remote_probes(inventory,['b','a'])==['b','a']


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


if __name__=='__main__':
    check_inventory_gap()
    check_monitor_loop_gap_then_recovery()
    check_failed_inventory_batch_drains_workers()
    check()
