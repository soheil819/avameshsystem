#!/usr/bin/env python3
"""Native traffic fixtures and real SQLite reset/ownership regression."""
import json,os,random,subprocess,sys,tempfile
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tunnelmgr"))
import native_readonly as native
import tunnelctl as panel

binpath=Path(sys.argv[1]).resolve()
rng=random.Random(27)
def call(op,payload):
 p=subprocess.run([str(binpath),op],input=json.dumps(payload).encode(),capture_output=True,timeout=2,check=True)
 return json.loads(p.stdout)
count=0
for i in range(200):
 raw={k:str(rng.randrange(0,2**64))+"\n" for k in ("rx_packets","tx_packets","rx_bytes","tx_bytes")}
 assert call("traffic-interface",raw)=={k:int(v) for k,v in raw.items()};count+=1
 entries=[{"direction":rng.choice(["rx","tx"]),"bytes":rng.randrange(0,2**64)} for _ in range(i%15)]
 assert call("traffic-ipsec",entries)=={"rx_bytes":sum(x["bytes"] for x in entries if x["direction"]=="rx"),"tx_bytes":sum(x["bytes"] for x in entries if x["direction"]=="tx"),"matched_states":len(entries)};count+=1
 rows=[{"pxname":"tm_fwd_r%d"%j,"svname":"FRONTEND","status":"OPEN","bin":str(rng.randrange(-100,2**64)),"bout":str(rng.randrange(0,2**64))} for j in range(i%12)]
 rows.extend([{"pxname":"tm_pool_r1","svname":"path1_demo","status":"UP","bin":"0","bout":"0"}])
 expected={"paths":{"r1":{"demo":"UP"}},"listeners":{r["pxname"][7:]:r["status"] for r in rows if r["svname"]=="FRONTEND"},"forwards":{r["pxname"][7:]:{"bytes_in":max(0,int(r["bin"])),"bytes_out":int(r["bout"])} for r in rows if r["svname"]=="FRONTEND"}}
 assert call("traffic-haproxy",rows)==expected;count+=1
 now=1234
 owners={"x":"remote","z":"unavailable"}
 endpoints={"x":{"local":{"rx_bytes":111,"tx_bytes":222},"remote":{"rx_bytes":i,"tx_bytes":i+1}},"y":{"local":{"rx_bytes":-1,"tx_bytes":2}},"z":{"local":{"rx_bytes":4,"tx_bytes":4}},"overflow":{"local":{"rx_bytes":2**63,"tx_bytes":1}}}
 assert call("traffic-tunnels",{"now":now,"owners":owners,"endpoints":endpoints})==[["tunnel","x","remote",i,i+1,i,i+1,now],["tunnel","y","local",0,2,0,2,now]];count+=1
 f=[{"server_id":"local","id":"ok","bytes_in":i,"bytes_out":i+1},{"server_id":"local","id":"overflow","bytes_in":2**63,"bytes_out":0},{"server_id":"local","id":"INVALID!","bytes_in":0,"bytes_out":0}]
 assert call("traffic-forwards",{"now":now,"rows":f})==[["forward:local","ok","local",i,i+1,i,i+1,now]];count+=1

# Test actual database entry points with identical history and reset semantics.
def scenario(root,enabled,primary=False):
 with patch.object(panel,"BASE",root),patch.object(panel,"DB",root/"db.sqlite"), \
      patch.object(native,"BINARY",binpath),patch.object(native,"_trusted_binary",return_value=True),\
      patch.dict(os.environ,{"AVAMESH_GO_READONLY_SHADOW":"1","AVAMESH_GO_TRAFFIC_SHADOW":"1" if enabled else "0","AVAMESH_GO_NATIVE_PRIMARY":"1" if primary else "0"}):
  def tun(ident,rx,tx):return {"id":ident,"traffic_raw":{"rx_bytes":rx,"tx_bytes":tx}}
  panel.update_tunnel_traffic([tun("demo",100,200)],[])
  panel.update_tunnel_traffic([tun("demo",120,230)],[{"id":"other","reachable":True,"tunnels":[tun("demo",999,999)]}])
  panel.update_tunnel_traffic([tun("demo",5,7)],[]) # counter reset, not loss of history
  panel.update_tunnel_traffic([], [{"id":"other","reachable":True,"tunnels":[tun("demo",500,600)]}]) # never change owner
  panel.update_forward_traffic_many([("local",{"f":{"bytes_in":100,"bytes_out":200}})])
  panel.update_forward_traffic_many([("local",{"f":{"bytes_in":3,"bytes_out":4}})])
  with panel.db() as c:
   return [tuple(r) for r in c.execute("SELECT scope,entity_id,server_id,rx_raw,tx_raw,rx_total,tx_total FROM traffic_counters ORDER BY scope,entity_id")]
with tempfile.TemporaryDirectory() as td:
 root=Path(td);a=root/"a";b=root/"b";c=root/"c";a.mkdir();b.mkdir();c.mkdir()
 # Capture equality events, not just unchanged database results due to fallback.
 old=native._MATCHED.copy()
 ref=scenario(a,False);shadow=scenario(b,True);primary=scenario(c,True,True)
 assert ref==shadow==primary==[("forward:local","f","local",3,4,103,204),("tunnel","demo","local",5,7,125,237)]
 assert {"traffic-tunnels","traffic-forwards","primary:traffic-tunnels","primary:traffic-forwards"}.issubset(native._MATCHED-old)
print(f"PASS: {count} native/Python traffic fixtures; real SQLite owner/reset/history parity")

# Actual HAProxy/status and interface/IPsec RPC handlers, with only host I/O
# mocked. Verify secret XFRM fields never appear in native input.
import io,struct,types
from unittest.mock import Mock
with patch("pwd.getpwnam",return_value=types.SimpleNamespace(pw_uid=0,pw_gid=0)):
 import privd
real_run=subprocess.run
with tempfile.TemporaryDirectory() as td, \
     patch.dict(os.environ,{"AVAMESH_GO_READONLY_SHADOW":"1","AVAMESH_GO_TRAFFIC_SHADOW":"1"}), \
     patch.object(native,"BINARY",binpath),patch.object(native,"_trusted_binary",return_value=True):
 root=Path(td)
 counters=root/"statistics";counters.mkdir()
 for k,v in {"rx_packets":20,"tx_packets":30,"rx_bytes":2**54,"tx_bytes":2**53+1}.items():
  (counters/k).write_text(str(v)+"\n")
 class FakeSocket:
  def __init__(self,body):self.body=body;self.output=b""
  def getsockopt(self,*_):return struct.pack('3i',1,privd.APP_UID,0)
  def makefile(self,_):return io.BytesIO((json.dumps(self.body)+"\n").encode())
  def sendall(self,value):self.output+=value
  def close(self):pass
 socket=FakeSocket({"op":"interface-stats","id":"fixture","interface":"amw12345678"})
 actual_runs=[]
 def run(args,**kw):
  if str(args[0])==str(binpath):
   actual_runs.append((args[1],kw.get("input",b"")))
   return real_run(args,**kw)
  if "xfrm" in args:
   return types.SimpleNamespace(returncode=0,stderr="",stdout="src 192.0.2.1 dst 192.0.2.2\n auth-trunc hmac(sha256) FIXTURE-SECRET-KEY\n lifetime current: 123(bytes)\nsrc 192.0.2.2 dst 192.0.2.1\n lifetime current: 456(bytes)\n")
  if "is-active" in args:return types.SimpleNamespace(returncode=0,stdout="active",stderr="")
  raise AssertionError(args)
 real_path=privd.Path
 def fake_path(value):
  if str(value)=="/sys/class/net":return root.parent
  return real_path(value)
 # Path fixture exactly points to the synthetic interface directory.
 iface=root.parent/"amw12345678"
 if iface.exists():raise RuntimeError("fixture path already exists")
 iface.symlink_to(root,target_is_directory=True)
 try:
  with patch.object(privd.socket,"SO_PEERCRED",17,create=True),patch.object(privd,"Path",side_effect=fake_path),patch.object(privd.subprocess,"run",side_effect=run):
   privd.handle(socket)
   got=json.loads(socket.output)
   assert got["rx_bytes"]==2**54 and got["tx_bytes"]==2**53+1,got
   socket=FakeSocket({"op":"ipsec-stats","id":"fixture","local":"192.0.2.1","peer":"192.0.2.2"})
   privd.handle(socket)
   got=json.loads(socket.output)
   assert (got["rx_bytes"],got["tx_bytes"],got["matched_states"])==(456,123,2),got
   assert not any(b"FIXTURE-SECRET-KEY" in raw for _,raw in actual_runs)
   client=Mock();client.getresponse.return_value.status=200
   client.getresponse.return_value.read.return_value=b"# pxname,svname,status,bin,bout,\ntm_fwd_demo,FRONTEND,OPEN,123,456,\ntm_pool_demo,path1_mesh_a,UP,0,0,\n"
   with patch.object(privd,"stats_settings",return_value={"username":"fixture","password":"fixture-secret"}),patch.object(privd.http.client,"HTTPConnection",return_value=client):
    h=privd._haproxy_apply({"action":"status"})
    assert h["forwards"]["demo"]=={"bytes_in":123,"bytes_out":456}
   prefix="primary:" if os.environ.get("AVAMESH_GO_NATIVE_PRIMARY")=="1" else "";assert {prefix+x for x in ("traffic-interface","traffic-ipsec","traffic-haproxy")}.issubset(native._MATCHED)
 finally:iface.unlink()
print("PASS: actual RPC handlers, large counters, IPsec redaction, HAProxy live-stat projection")
