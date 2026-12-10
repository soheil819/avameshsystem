#!/usr/bin/env python3
"""Real two-peer strongSwan test. No production network, rules, or service restarts."""
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tunnelmgr'))
import ike_runtime as ike

nonce=secrets.token_hex(4)
ns=[f'avike-{nonce}-{i}' for i in range(2)]
ids=[f'native-lab-{nonce}-{i}' for i in range(2)]
processes=[]
base=ike.command
testdir=Path(tempfile.mkdtemp(prefix='avike-lab-',dir='/run'))
port=ike.PORT_FIRST+secrets.randbelow(ike.PORT_LAST-ike.PORT_FIRST+1)

def run(*args,**kwargs):return base(*args,**kwargs)
def net(i,*args,**kwargs):return base('/usr/sbin/ip','netns','exec',ns[i],*args,**kwargs)
def patches(i):
    def execute(*args,**kwargs):
        if args[0]=='/usr/bin/systemd-run':
            return base(args[0],'--property=NetworkNamespacePath=/run/netns/'+ns[i],*args[1:],**kwargs)
        if args[0] in ('/usr/sbin/ip','/usr/bin/ping'):return net(i,*args,**kwargs)
        return base(*args,**kwargs)
    def available(p):
        net(i,sys.executable,'-c','import socket,sys; s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.bind(("0.0.0.0",int(sys.argv[1])))',str(p))
    return patch.multiple(ike,command=execute,check_available=available,STATE=testdir)

def system_snapshot():
    return (base('/usr/bin/systemctl','show','-p','MainPID','-p','ActiveState','vpn-ui.service'),
            Path('/usr/lib/ipsec').resolve())

profiles=[]
old=system_snapshot()
try:
    for name in ns:run('/usr/sbin/ip','netns','add',name)
    run('/usr/sbin/ip','-n',ns[0],'link','add','wan0','type','veth','peer','name','wan1','netns',ns[1])
    secret=secrets.token_hex(24)
    for i,name in enumerate(ns):
        net(i,'/usr/sbin/ip','link','set','lo','up')
        net(i,'/usr/sbin/ip','addr','add',f'192.0.2.{i+1}/30','dev',f'wan{i}')
        net(i,'/usr/sbin/ip','link','set',f'wan{i}','up')
        # Occupy both legacy ports, proving alternate sockets do not replace them.
        p=subprocess.Popen(['/usr/sbin/ip','netns','exec',name,sys.executable,'-u','-c',
          'import socket,time; a,b=[socket.socket(socket.AF_INET,socket.SOCK_DGRAM) for _ in range(2)]; a.bind(("0.0.0.0",500)); b.bind(("0.0.0.0",4500)); print("ready"); time.sleep(120)'],
          stdout=subprocess.PIPE,text=True)
        processes.append(p)
        if p.stdout.readline().strip()!='ready':raise RuntimeError('Legacy socket fixtures did not start')
        profiles.append({'kind':'ipsec-ikev2','role':'server' if i==0 else 'client',
             'interface':'avikelab','outer_local':f'192.0.2.{i+1}','outer_peer':f'192.0.2.{2-i}',
             'inner_local':f'10.253.218.{i+1}/30','inner_peer':f'10.253.218.{2-i}/30',
             'ike_udp_port':port,'mtu':1400,'psk':secret})
    for i,profile in enumerate(profiles):
        with patches(i):ike.apply(profile,True,ids[i])
    for i,profile in enumerate(profiles):
        with patches(i):assert ike.verify(profile,ids[i])['ok']
    print('Two-peer encrypted traffic passes in both directions.',flush=True)
    for i,profile in reversed(list(enumerate(profiles))):
        with patches(i):ike.apply(profile,False,ids[i])
        assert all(f':{value} ' in net(i,'/usr/bin/ss','-4','-H','-lun') for value in (500,4500))
    assert old==system_snapshot()
    print('Legacy listeners and MMD host service unchanged after cleanup.',flush=True)
except Exception:
    for ident in ids:
        result=subprocess.run(['/usr/bin/journalctl','--no-pager','-o','cat','-n','25','-u','avamesh-ike-'+ident+'.service'],text=True,capture_output=True)
        if result.stdout.strip():print(result.stdout,file=sys.stderr)
    raise
finally:
    for i,profile in reversed(list(enumerate(profiles))):
        with patches(i):ike.apply(profile,False,ids[i])
    for process in processes:
        process.terminate();process.wait(timeout=3)
    for name in ns:
        subprocess.run(['/usr/sbin/ip','netns','del',name],capture_output=True,check=False)
    (testdir/'lock').unlink(missing_ok=True)
    testdir.rmdir()
