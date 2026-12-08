"""Isolated Linux benchmark: temporary SQLite fixtures and local sampler processes; no SSH. """
import importlib.util
import os
import pathlib
import shlex
import sqlite3
import statistics
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
from unittest.mock import patch
root=pathlib.Path.cwd()
sys.path.insert(0,str(root/'tunnelmgr'))
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,path);obj=importlib.util.module_from_spec(spec);sys.modules[name]=obj;spec.loader.exec_module(obj);return obj
if len(sys.argv)!=2:
 raise SystemExit('usage: python3 scripts/benchmark-panel-perf.py <baseline tunnelctl.py>')
before=load('baseline',sys.argv[1])
after=load('changed',root/'tunnelmgr/tunnelctl.py')
def fixture(impl,path):
 impl.BASE=path;impl.DB=path/'state.sqlite3'
 with impl.db() as c:
  c.executemany("INSERT INTO servers(id,host,user,identity) VALUES(?,?,?,?)",[(f'peer-{i}','fixture','root','') for i in range(8)])
  c.executemany("INSERT INTO tunnels(id,kind,mode) VALUES(?,?,?)",[(f'test-{i}','native','pair') for i in range(240)])
def run(impl):
 wall=[];cpu=[];count=0
 for repetition in range(3):
  with tempfile.TemporaryDirectory() as d:
   fixture(impl,pathlib.Path(d))
   raw=impl.db
   def counted():
    nonlocal count
    count+=1
    return raw()
   impl.db=counted
   wa=time.perf_counter(); cp=time.process_time()
   try:
    for frame in range(5):
     samples=[{'id':f'test-{i}','traffic_raw':{'rx_bytes':i+frame,'tx_bytes':i+frame+2}} for i in range(240)]
     impl.update_tunnel_traffic(samples,[])
     if hasattr(impl,'tunnel_traffic_index'):
      display=impl.tunnel_traffic_index()
      assert len(display)==len(samples)
     else:
      display={row['id']:impl.traffic_totals('tunnel',row['id']) for row in samples}
     assert display['test-0']['total_bytes']==frame*2+2
    for _ in range(200):
     if hasattr(impl,'resource_report_config'):impl.resource_report_config()
     else:impl.resource_report_settings();impl.resource_report_metrics()
   finally:impl.db=raw
   wall.append(time.perf_counter()-wa);cpu.append(time.process_time()-cp)
 return statistics.median(wall),statistics.median(cpu),count//3
def command(impl):
 with patch.object(impl,'ssh_argv',return_value=['ssh','fixture']),patch.object(impl.subprocess,'run',return_value=SimpleNamespace(returncode=0,stdout='{}',stderr='')) as fake:
  impl.server_remote({'id':'fixture'},{'op':'resources'})
  return shlex.split(fake.call_args.args[0][-1])[-1]
def remote(impl,count=12):
 code=command(impl)
 args=[sys.executable,'-B','-c',code+"\nimport sys;print(next(line.split()[1] for line in open('/proc/self/status') if line.startswith('VmRSS:')),file=sys.stderr)"]
 wall=[];rss=[]
 for _ in range(count):
  start=time.perf_counter()
  result=subprocess.run(args,input='{"op":"resources"}',text=True,capture_output=True,check=True,env={**os.environ,'PYTHONPATH':str(root/'tunnelmgr')})
  assert '"memory_total_bytes"' in result.stdout, result.stdout
  wall.append(time.perf_counter()-start)
  rss.append(int(result.stderr.splitlines()[-1]))
 return statistics.median(wall),statistics.median(rss)
for label,module in [('before',before),('after',after)]:
 print(label,'mixed_wall_cpu_connections',run(module),flush=True)
 print(label,'resource_child_wall_rss_kib',remote(module),flush=True)
