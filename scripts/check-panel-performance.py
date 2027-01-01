#!/usr/bin/env python3
"""Regressions for monitoring, traffic ownership and read-only steady-state DB access."""
import concurrent.futures
import json
import pathlib
import shlex
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'tunnelmgr'))
import tunnelctl as t
import panel_delivery as delivery

class PerformanceChecks(unittest.TestCase):
    def setUp(self):
        self.home=tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        home=pathlib.Path(self.home.name)
        for key,value in (('BASE',home),('DB',home/'state.sqlite3')):
            p=patch.object(t,key,value);p.start();self.addCleanup(p.stop)

    def test_concurrent_first_open_migrates_once(self):
        with sqlite3.connect(t.DB) as c:
            c.execute("CREATE TABLE tunnels(id TEXT PRIMARY KEY,kind TEXT NOT NULL,mode TEXT NOT NULL,created_at TEXT,metadata TEXT NOT NULL)")
            c.execute("INSERT INTO tunnels VALUES('legacy','backhaul-ipx','test','now',?)",(json.dumps({'manager':'legacy'}),))
        def read(_):
            with t.db() as c:return c.execute("SELECT kind,metadata FROM tunnels").fetchone()['kind']
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            self.assertEqual(list(pool.map(read,range(40))),['backhaul']*40)
        with t.db() as c:
            self.assertEqual(c.execute("PRAGMA user_version").fetchone()[0],t.DB_SCHEMA_VERSION)
            self.assertEqual(json.loads(c.execute("SELECT metadata FROM tunnels").fetchone()[0])['manager'],'Backhaul')

    def test_reads_do_not_wait_for_unrelated_writer(self):
        with t.db() as c:c.execute("INSERT INTO servers(id,host,user,identity) VALUES('peer','fixture','root','')")
        with t.db() as c:
            c.execute("BEGIN IMMEDIATE")
            c.execute("UPDATE servers SET host='unstable' WHERE id='peer'")
            settings,metrics=t.resource_report_config()
            self.assertEqual(settings,{'local':True,'peer':True})
            self.assertEqual(metrics['peer'],list(t.RESOURCE_REPORT_METRICS))
            self.assertEqual(t.server_rows()[0]['host'],'fixture')
            c.rollback()

    def test_traffic_writes_are_batched_and_keep_owner_on_reset(self):
        def row(ident,rx,tx):
            return {'id':ident,'traffic_raw':{'rx_bytes':rx,'tx_bytes':tx}}
        with patch.object(t,'db',wraps=t.db) as opens:
            t.update_tunnel_traffic([row(f'peer-{i}',100,25) for i in range(120)],[])
            self.assertEqual(opens.call_count,1)
        t.update_tunnel_traffic([row('peer-0',10,40)],[{'id':'other','reachable':True,'tunnels':[row('peer-0',999,999)]}])
        t.update_tunnel_traffic([], [{'id':'other','reachable':True,'tunnels':[row('peer-0',1000,1000)]}])
        measured=t.tunnel_traffic_index()
        self.assertEqual((measured['peer-0']['server_id'],measured['peer-0']['received_bytes'],measured['peer-0']['sent_bytes']),('local',110,40))
        self.assertEqual(len(measured),120)
        t.update_forward_traffic_many([('local',{'valid':{'bytes_in':33,'bytes_out':5},'bad':{'bytes_in':2**99,'bytes_out':0}})])
        self.assertEqual(t.traffic_totals('forward:local','valid')['total_bytes'],38)
        self.assertIsNone(t.traffic_totals('forward:local','bad'))

    def test_idle_sampling_yields_to_live_viewers(self):
        self.assertEqual(t.resource_poll_deadline(10,10.7,True),12)
        self.assertEqual(t.resource_poll_deadline(10,10.7,False),20)
        self.assertEqual(t.resource_poll_deadline(10,25.7,True),25.7)

    @unittest.skipUnless(pathlib.Path('/proc/stat').exists(),'Linux metrics')
    def test_remote_sampler_standalone(self):
        args=shlex.split(t._resource_remote_command())
        program=args[-1]
        self.assertNotIn('tunnelctl',program)
        sample=json.loads(subprocess.check_output([sys.executable,'-B','-c',program],text=True))
        self.assertGreater(sample['cpu_total_ticks'],0)
        self.assertGreater(sample['memory_total_bytes'],0)

    def test_live_events_serialize_once_for_many_viewers(self):
        cache=t.LatestEventFrame('resources')
        seen=[]
        def build():
            seen.append(True)
            return {'revision':10,'items':[]}
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            frames=list(pool.map(lambda _:cache.encode(10,build),range(35)))
        self.assertTrue(all(frame is frames[0] for frame in frames))
        self.assertEqual(len(seen),1)
        self.assertTrue(frames[0].startswith(b'event: resources\ndata: '))
        cache.encode(12,lambda:{'revision':12})
        cache.encode(11,lambda:{'revision':11})
        self.assertEqual(cache.revision,12)

    def test_delivery_helpers_keep_compatibility_and_revision_cache(self):
        # Keep the existing tunnelctl names available to callers and tests.
        self.assertIs(t.LatestEventFrame,delivery.LatestEventFrame)
        self.assertIs(t._accepts_static_gzip,delivery._accepts_static_gzip)
        self.assertIs(t._static_variants,delivery._static_variants)
        cache=t.LatestEventFrame('tunnels')
        newest=cache.encode(2,lambda:{'name':'آوامش'})
        self.assertEqual(newest,'event: tunnels\ndata: {"name":"آوامش"}\n\n'.encode())
        older=cache.encode(1,lambda:{'name':'older'})
        self.assertIn(b'older',older)
        self.assertIs(cache.encode(2,lambda:self.fail('cached revision rebuilt')),newest)

    def test_expired_records_removed_without_touching_valid(self):
        now=time.time()
        with patch.object(t,'SESSIONS',{'old':{'expires':now-5},'current':{'expires':now+60}}), patch.object(t,'PENDING_LOGINS',{'old':{'expires':now-1}}), patch.object(t,'_AUTH_SWEEPER_NEXT',0):
            t.prune_expired_auth()
            self.assertEqual(set(t.SESSIONS),{'current'})
            self.assertEqual(t.PENDING_LOGINS,{})

if __name__=='__main__':unittest.main()
