"""Private charon instances for new paired IKEv2 links; never use the default VICI."""
import fcntl
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import socket
import stat
import subprocess
from contextlib import contextmanager

from ike_port_allocation import PORT_FIRST, PORT_LAST

STATE = Path('/run/tunnelmgr-netstate/ike')
BUNDLE = Path('/opt/avamesh-ipsec-isolated')
SYSTEM_LIB = Path('/usr/lib/ipsec')
PLUGINS = 'random nonce aes sha1 sha2 hmac cmac kdf gmp openssl kernel-netlink socket-default vici'

def command(*args, timeout=15):
    return subprocess.run(args, timeout=timeout, text=True, capture_output=True, check=True).stdout

def ip(*args):
    return command('/usr/sbin/ip', *args)

def systemctl(*args):
    return command('/usr/bin/systemctl', *args, timeout=25)

def root_path(path, directory=False):
    st = path.stat()
    if st.st_uid or st.st_mode & 0o022 or not (stat.S_ISDIR(st.st_mode) if directory else stat.S_ISREG(st.st_mode)):
        raise ValueError('Unsafe AvaMesh strongSwan runtime path')
    return path

def bundle_paths():
    # The Ubuntu packages are extracted, not installed, on coexistence hosts.
    for prefix in (BUNDLE/'image', BUNDLE/'root', BUNDLE):
        daemon, ctl, lib = (prefix/'usr/sbin/charon-systemd', prefix/'usr/sbin/swanctl', prefix/'usr/lib/ipsec')
        if all(x.exists() for x in (daemon, ctl, lib/'plugins')):
            root_path(BUNDLE, True)
            for x in (prefix, prefix/'usr', prefix/'usr/sbin', prefix/'usr/lib', lib, lib/'plugins'):
                if x.is_symlink():raise RuntimeError('AvaMesh strongSwan runtime must not use symlinks for its directories')
                root_path(x, True)
            for x in (daemon, ctl):
                if x.is_symlink():raise RuntimeError('AvaMesh strongSwan binaries must be private files')
                root_path(x)
            if not SYSTEM_LIB.is_dir():raise RuntimeError('The strongSwan library mount point is unavailable')
            target = SYSTEM_LIB.resolve(strict=True)
            if target == Path('/') or not str(target).startswith('/usr/'):
                raise RuntimeError('Unsafe strongSwan library mount point')
            return daemon, ctl, [f'--property=BindReadOnlyPaths={lib}:{target}']
    if not SYSTEM_LIB.is_dir() or SYSTEM_LIB.resolve() != SYSTEM_LIB:
        raise RuntimeError('Install the private AvaMesh strongSwan runtime before creating an IKEv2 pair; the system library belongs to another installation')
    daemon, ctl = Path('/usr/sbin/charon-systemd'), Path('/usr/sbin/swanctl')
    for x in (daemon, ctl):root_path(x)
    return daemon, ctl, []

def require_system_ike():
    """Never send legacy profile commands to an external IPsec installation."""
    if SYSTEM_LIB.is_symlink() and SYSTEM_LIB.resolve() != SYSTEM_LIB:
        raise RuntimeError('Legacy AvaMesh IPsec is unavailable on this host; use a new isolated IKEv2 pair. The existing VPN was not changed.')


def capability():
    try:
        bundle_paths()
        if SYSTEM_LIB.resolve() != SYSTEM_LIB:
            script=Path(__file__).resolve().parents[1]/'scripts/check-strongswan-preflight.sh'
            output=command('/bin/sh',str(script),'--runtime-check',timeout=12)
            if 'AVATUN_IPSEC_RUNTIME=ready' not in output.splitlines():
                raise RuntimeError('The private AvaMesh strongSwan runtime did not pass its offline check')
    except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
        return {'error':'The private AvaMesh strongSwan runtime is not ready; the existing VPN was not changed.'}
    except (OSError,ValueError,RuntimeError) as error:
        return {'error':str(error)}
    return {'ok':True,'isolated_ike_version':1}

def validate(profile):
    port=profile.get('ike_udp_port')
    if type(port) is not int or not PORT_FIRST <= port <= PORT_LAST:
        raise ValueError('Invalid managed IKEv2 UDP port')
    if profile.get('kind')!='ipsec-ikev2':raise ValueError('Managed IKE port is only valid for IKEv2')
    return port

def args_for(profile, ident, if_id, state):
    port=validate(profile)
    li=profile.get('local_id') or profile['outer_local']
    ri=profile.get('remote_id') or profile['outer_peer']
    loc, rem = (ipaddress.IPv4Interface(profile[f'inner_{side}']).ip for side in ('local','peer'))
    if any(not re.fullmatch(r'[A-Za-z0-9_.@+-]{1,128}',x) for x in (li,ri)):
        raise ValueError('Invalid IKE identity')
    client = profile['role']=='client'
    # Non-standard ports on both sides force the non-ESP marker even in IKE_SA_INIT.
    conn=f"""
connections {{
 {ident} {{
  version = 2
  local_addrs = {ipaddress.IPv4Address(profile['outer_local'])}
  remote_addrs = {ipaddress.IPv4Address(profile['outer_peer'])}
  local_port = {port}
  {'remote_port = '+str(port) if client else ''}
  encap = yes
  mobike = no
  if_id_in = {if_id}
  if_id_out = {if_id}
  dpd_delay = 20s
  proposals = aes256-sha256-modp2048
  local {{ auth = psk
   id = {li} }}
  remote {{ auth = psk
   id = {ri} }}
  children {{
   {ident} {{
    local_ts = {loc}/32
    remote_ts = {rem}/32
    esp_proposals = aes256-sha256
    {'dpd_action = restart' if client else ''}
   }}
  }}
 }}
}}
secrets {{
 ike-{ident} {{
  id-1 = {li}
  id-2 = {ri}
  secret = 0x{profile['psk'].encode().hex()}
 }}
}}
"""
    settings=f"""
charon {{
 port = 0
 port_nat_t = {port}
 install_routes = no
 install_virtual_ip = no
 load_modular = no
 load = {PLUGINS}
 plugins {{
  socket-default {{
   use_ipv6 = no
  }}
  vici {{
   socket = unix://{state}/vici
  }}
 }}
}}
charon-systemd : charon {{
 journal {{
  default = 1
 }}
}}
"""
    return settings,conn

@contextmanager
def lock():
    STATE.mkdir(mode=0o700,parents=True,exist_ok=True)
    with (STATE/'lock').open('a') as f:
        fcntl.flock(f,fcntl.LOCK_EX)
        yield

def write(path, contents):
    with os.fdopen(os.open(path, os.O_CREAT|os.O_EXCL|os.O_WRONLY, 0o600),'w') as f:
        f.write(contents)

def owned_link(name, marker):
    links=json.loads(ip('-d','-j','link','show'))
    row=next((x for x in links if x['ifname']==name),None)
    return bool(row and row.get('ifalias')==marker
                and row.get('linkinfo',{}).get('info_kind')=='xfrm')

def state_for(ident):
    if not re.fullmatch(r'native-[a-zA-Z0-9][a-zA-Z0-9_-]{0,40}',ident or ''):
        raise ValueError('Invalid managed IKEv2 profile ID')
    return STATE/ident

def stop(ident, state, name, marker):
    if not state.exists():return
    unit='avamesh-ike-'+ident+'.service'
    load=systemctl('show','-p','LoadState','--value',unit).strip()
    if load!='not-found':
        systemctl('stop',unit)
        if systemctl('show','-p','MainPID','--value',unit).strip() not in ('0',''):
            raise RuntimeError('AvaMesh IKE process did not stop; retained its state for recovery')
    if owned_link(name,marker):ip('link','del','dev',name)
    for filename in ('strongswan.conf','swanctl.conf','vici'):
        (state/filename).unlink(missing_ok=True)
    state.rmdir()

def check_available(port):
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as probe:
        try:probe.bind(('0.0.0.0',port))
        except OSError as error:raise RuntimeError('AVAMESH_IKE_PORT_BUSY') from error

def apply(profile, up, ident):
    port=validate(profile)
    state=state_for(ident)
    name=profile['interface']
    if not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,14}',name):
        raise ValueError('Invalid XFRM interface name')
    marker='avamesh-ike:'+ident
    with lock():
        if not up:return stop(ident,state,name,marker)
        daemon,ctl,bindings=bundle_paths()
        if state.exists():raise RuntimeError('AvaMesh IKE state already exists; stop the old profile before restarting it')
        check_available(port)
        local, peer=(str(ipaddress.IPv4Interface(profile[f'inner_{side}']).ip) for side in ('local','peer'))
        existing=json.loads(ip('-4','-j','addr','show'))
        if any(a.get('local')==local for dev in existing for a in dev.get('addr_info',[])):
            raise RuntimeError('IKEv2 internal address is already assigned')
        if json.loads(ip('-4','-j','route','show','table','all','exact',peer+'/32')):
            raise RuntimeError('IKEv2 peer address already has a managed host route')
        outer=json.loads(ip('-4','-j','route','get',str(ipaddress.IPv4Address(profile['outer_peer']))))[0]
        if_id=0x40000000+secrets.randbelow(0x40000000)
        if any(row.get('linkinfo',{}).get('info_data',{}).get('if_id') in (if_id,hex(if_id))
               for row in json.loads(ip('-d','-j','link','show','type','xfrm'))):
            raise RuntimeError('IKEv2 interface ID collision; retry creation')
        state.mkdir(mode=0o700)
        untagged=False
        unit='avamesh-ike-'+ident+'.service'
        if systemctl('show','-p','LoadState','--value',unit).strip()!='not-found':
            state.rmdir()
            raise RuntimeError('AvaMesh IKE service name is already in use')
        try:
            settings,conn=args_for(profile,ident,if_id,state)
            write(state/'strongswan.conf',settings)
            write(state/'swanctl.conf',conn)
            ip('link','add','name',name,'type','xfrm','dev',outer['dev'],'if_id',str(if_id))
            untagged=True
            ip('link','set','dev',name,'alias',marker)
            untagged=False
            ip('addr','add',local+'/32','dev',name)
            ip('link','set','dev',name,'mtu',str(int(profile['mtu'])),'up')
            ip('-4','route','add',peer+'/32','dev',name,'src',local)
            run=['/usr/bin/systemd-run','--quiet','--collect','--property=PrivateMounts=yes',
                 '--property=NoNewPrivileges=yes','--property=UMask=0077',*bindings,
                 f'--setenv=STRONGSWAN_CONF={state}/strongswan.conf']
            command(*run,'--service-type=notify','--property=TimeoutStartSec=12s',
                    '--property=TimeoutStopSec=10s','--unit='+unit,str(daemon),timeout=17)
            pid=systemctl('show','-p','MainPID','--value',unit).strip()
            sockets=command(*run,'--wait','--pipe','/usr/bin/ss','-4','-H','-lunp',f'sport = :{port}')
            owners=re.findall(r'pid=(\d+)',sockets)
            if not pid.isdecimal() or pid=='0' or set(owners)!={pid}:
                raise RuntimeError('AVAMESH_IKE_PORT_BUSY')
            def vici(*args):
                return command(*run,'--wait','--pipe',str(ctl),*args,
                               '--uri','unix://'+str(state/'vici'),timeout=50)
            vici('--load-all','--file',str(state/'swanctl.conf'))
            if profile['role']=='client':
                vici('--initiate','--ike',ident,'--child',ident,'--timeout','30')
        except Exception as error:
            if untagged:ip('link','del','dev',name)
            try:stop(ident,state,name,marker)
            except Exception as cleanup:
                raise RuntimeError('AvaMesh IKE setup failed and cleanup needs attention') from cleanup
            if isinstance(error,(subprocess.CalledProcessError,subprocess.TimeoutExpired)):
                raise RuntimeError('AvaMesh IKE setup or negotiation failed. Check the dedicated service journal and the UDP firewall on both endpoints.') from error
            raise

def verify(profile, ident):
    validate(profile)
    name=profile['interface']
    if not owned_link(name,'avamesh-ike:'+ident):
        raise RuntimeError('AvaMesh XFRM interface is not ready')
    peer=str(ipaddress.IPv4Interface(profile['inner_peer']).ip)
    try:command('/usr/bin/ping','-4','-n','-I',name,'-c','2','-W','2',peer,timeout=8)
    except (subprocess.CalledProcessError,subprocess.TimeoutExpired) as error:
        raise RuntimeError('IKEv2 negotiation did not pass traffic through the AvaMesh XFRM interface') from error
    return {'ok':True}
