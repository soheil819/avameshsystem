#!/usr/bin/env python3
"""Restricted root helper for validated Backhaul TUN instances."""
from profiles import manage
import pango_manager
import backpack_manager
from network import verify_tunnel_link, remove_managed_link
import tomllib
import mesh_wg_consent
import tempfile
import fcntl
import sys
import threading
from haproxy_stats import append_block as append_stats, without_block as without_stats, settings as stats_settings, PORT as STATS_PORT
from haproxy_stats import FORWARDS_BEGIN as HAPROXY_MARKER_START, FORWARDS_END as HAPROXY_MARKER_END, managed_rules, read_managed_rules
from xray_profiles import read_installed_inventory
from forward_algorithms import haproxy_balance_directives, is_balancing_algorithm, stable_server_id
import base64, http.client, ipaddress, json, os, pwd, re, shutil, socket, struct, subprocess, time, sqlite3, csv, secrets
from pathlib import Path
SOCKET='/run/tunnelmgr/privd.sock'
ID=re.compile(r'^[a-z0-9][a-z0-9_-]{0,47}$')
NAME=re.compile(r'^[a-zA-Z0-9_]{1,15}$')
APP_UID=pwd.getpwnam('tunnelmgr').pw_uid
FIELDS={'mode','listen','peer','tun_name','tun_local','tun_remote','tun_mtu','health_port','secret_file','replace','carrier','tun_carrier','ports','pool','accept_udp','proxy_protocol','edge','source_bind','cert','key','ca','sni','encapsulation','ipx_profile','local_ip','peer_ip','interface','spoof_source','expected_peer_source'}

def send(c,v):c.sendall((json.dumps(v)+'\n').encode())
def invoke(args,timeout=65):return subprocess.run(['/usr/local/bin/backhaul-manager',*args],text=True,capture_output=True,timeout=timeout)
def safe(value,limit,label):
    if not isinstance(value,str) or not value or len(value)>limit or any(ch in value for ch in '\r\n\x00'):raise ValueError('invalid '+label)
    return value
def integer(value,low,high,label):
    if type(value) is not int or not low<=value<=high:raise ValueError(label+' must be '+str(low)+'..'+str(high))
    return value

HAPROXY_CONFIG_LOCK=Path('/run/tunnelmgr/haproxy-config.lock')

def haproxy_unit_enabled():
    """Avoid asking systemd to reload its unit files on every forward update."""
    unit_dir=Path('/etc/systemd/system')
    return any((unit_dir/f'{target}.wants/haproxy.service').exists()
               or (unit_dir/f'{target}.wants/haproxy.service').is_symlink()
               for target in ('multi-user.target','default.target'))

def haproxy_enable_unit():
    if haproxy_unit_enabled():return
    try:
        result=subprocess.run(['/usr/bin/systemctl','enable','haproxy.service'],
                              capture_output=True,text=True,timeout=30)
    except subprocess.TimeoutExpired as error:
        # systemctl may create the enablement link before a slow daemon-reload
        # blocks. Accept that completed filesystem change; otherwise preserve
        # the existing HAProxy config and return a clear retryable error.
        if haproxy_unit_enabled():return
        raise RuntimeError('Timed out enabling HAProxy; its existing configuration was preserved.') from error
    if result.returncode:raise RuntimeError((result.stdout+result.stderr)[-1200:])

def haproxy_without_managed_block(text):
    start=text.find(HAPROXY_MARKER_START);end=text.find(HAPROXY_MARKER_END)
    if (start<0)!=(end<0) or (start>=0 and end<start):
        raise ValueError('managed HAProxy block markers are incomplete; configuration left unchanged')
    if start<0:return text
    end += len(HAPROXY_MARKER_END)
    return (text[:start].rstrip()+('\n' if text[:start].strip() else '')+text[end:].lstrip())

def haproxy_commit(candidate,previous,active):
    cfg=Path('/etc/haproxy/haproxy.cfg')
    # Preserve custom HAProxy configuration and a possible user-managed symlink.
    # Callers build candidate from the existing file, replacing only our markers.
    target=cfg.resolve(strict=True) if cfg.is_symlink() else cfg
    metadata=target.stat()
    fd,tmp_name=tempfile.mkstemp(prefix='.haproxy.cfg.avatun.',dir=str(target.parent))
    tmp=Path(tmp_name)
    with os.fdopen(fd,'w') as stream:
        stream.write(candidate);stream.flush();os.fsync(stream.fileno())
    tmp.chmod(metadata.st_mode & 0o7777)
    os.chown(tmp,metadata.st_uid,metadata.st_gid)
    try:
        check=subprocess.run(['/usr/sbin/haproxy','-c','-f',str(tmp)],capture_output=True,text=True,timeout=20)
        if check.returncode:raise ValueError((check.stdout+check.stderr)[-1800:])
        haproxy_enable_unit()
        os.replace(tmp,target)
        action='reload' if active else 'start'
        result=subprocess.run(['/usr/bin/systemctl',action,'haproxy.service'],capture_output=True,text=True,timeout=25)
        if result.returncode:
            fd,restore_name=tempfile.mkstemp(prefix='.haproxy.cfg.avatun.restore.',dir=str(target.parent))
            with os.fdopen(fd,'wb') as stream:
                stream.write(previous);stream.flush();os.fsync(stream.fileno())
            restore=Path(restore_name);restore.chmod(metadata.st_mode & 0o7777);os.chown(restore,metadata.st_uid,metadata.st_gid);os.replace(restore,target)
            subprocess.run(['/usr/bin/systemctl',action,'haproxy.service'],capture_output=True,text=True,timeout=25)
            raise RuntimeError((result.stdout+result.stderr)[-1500:])
    finally:tmp.unlink(missing_ok=True)

def tunnel_create(req,ident):
    cfg=req.get('config')
    if not isinstance(cfg,dict) or set(cfg)-FIELDS:raise ValueError('invalid config fields')
    mode=cfg.get('mode')
    if mode not in ('server','client'):raise ValueError('mode must be server or client')
    secret=cfg.get('secret_file')
    if not isinstance(secret,str) or not secret.startswith('/etc/backhaul/secrets/') or '..' in secret.split('/'):
        raise ValueError('secret_file must point inside /etc/backhaul/secrets')
    transport=cfg.get('carrier','tun')
    allowed=('tcp','tcpmux','xtcpmux','ws','wss','wsmux','wssmux','xwsmux','anytls','tun')
    if transport not in allowed:raise ValueError('unsupported Backhaul transport')
    args=['create',ident,'--mode',mode,'--transport',transport,'--secret-file',secret]
    if transport=='tun':
        tun_carrier=cfg.get('tun_carrier','tcp')
        if tun_carrier not in allowed or tun_carrier=='tun':raise ValueError('unsupported TUN carrier')
        args += ['--tun-carrier',tun_carrier]
        if mode=='client':
            binds=cfg.get('source_bind',[])
            if not isinstance(binds,list) or len(binds)>32:raise ValueError('invalid source_bind')
            for bind in binds:args += ['--source-bind',str(ipaddress.ip_address(bind))]
        for field,flag in ((('cert','--cert'),('key','--key')) if mode=='server' else (('ca','--ca'),('sni','--sni'),('edge','--edge'))):
            if cfg.get(field):args += [flag,safe(cfg[field],512,field)]
        encapsulation=cfg.get('encapsulation','tcp')
        if encapsulation not in ('tcp','ipx'):raise ValueError('TUN encapsulation must be TCP or IPX')
        args += ['--encapsulation',encapsulation,'--tun-name',safe(cfg.get('tun_name','bh0'),15,'interface name')]
        mtu=cfg.get('tun_mtu',1400)
        if type(mtu) is not int or not 576<=mtu<=9000:raise ValueError('MTU must be 576..9000')
        args += ['--tun-mtu',str(mtu)]
        health=cfg.get('health_port',19080)
        if type(health) is not int or not 1<=health<=65535:raise ValueError('health port must be 1..65535')
        if encapsulation=='tcp':
            local=ipaddress.ip_interface(cfg.get('tun_local',''));remote=ipaddress.ip_interface(cfg.get('tun_remote',''))
            if local.version!=remote.version or local.network!=remote.network or local.ip==remote.ip:raise ValueError('local and remote addresses must be distinct peers in the same subnet')
            if local.ip in (local.network.network_address,local.network.broadcast_address) or remote.ip in (remote.network.network_address,remote.network.broadcast_address):raise ValueError('both tunnel addresses must be usable host addresses')
            if not local.ip.is_private or not remote.ip.is_private:raise ValueError('use private internal tunnel IP addresses')
            args += ['--tun-local',str(local),'--tun-remote',str(remote),'--health-port',str(health)]
            if cfg.get('replace') is not True:
                probe=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
                try:probe.bind(('127.0.0.1',health))
                except OSError as e:raise ValueError(f'health port {health} is already in use; choose a unique port') from e
                finally:probe.close()
        else:
            if bool(cfg.get('tun_local')) != bool(cfg.get('tun_remote')):raise ValueError('both IPX TUN addresses are required together')
            if cfg.get('tun_local'):
                inner=ipaddress.ip_interface(cfg['tun_local']);other=ipaddress.ip_interface(cfg['tun_remote'])
                if inner.version!=4 or inner.network!=other.network or inner.ip==other.ip or not inner.ip.is_private or not other.ip.is_private:raise ValueError('invalid IPX inner address pair')
                args += ['--tun-local',str(inner),'--tun-remote',str(other)]
            profile=cfg.get('ipx_profile','udp')
            if profile not in ('icmp','ipip','udp','tcp','gre','bip'):raise ValueError('unsupported IPX profile')
            local=ipaddress.IPv4Address(cfg.get('local_ip',''));remote=ipaddress.IPv4Address(cfg.get('peer_ip',''))
            health=cfg.get('health_port',19080)
            if type(health) is not int or not 1<=health<=65535:raise ValueError('invalid IPX health port')
            args += ['--health-port',str(health)]
            args += ['--ipx-profile',profile,'--local-ip',str(local),'--peer-ip',str(remote),'--interface',safe(cfg.get('interface','eth0'),15,'interface')]
            for field,flag in (('spoof_source','--spoof-source'),('expected_peer_source','--expected-peer-source')):
                if cfg.get(field):args += [flag,str(ipaddress.IPv4Address(cfg[field]))]
    else:
        args += ['--pool',str(integer(cfg.get('pool',8),1,4096,'connection pool'))]
        ports=cfg.get('ports','')
        if not isinstance(ports,str) or len(ports)>4096 or not re.fullmatch(r'[0-9,=: -]*',ports):raise ValueError('invalid port mappings')
        if ports:args += ['--ports',ports]
        if mode=='server':
            for field,flag in (('accept_udp','--accept-udp'),('proxy_protocol','--proxy-protocol')):
                if cfg.get(field):args.append(flag)
        for field,flag in ((('cert','--cert'),('key','--key')) if mode=='server' else (('ca','--ca'),('sni','--sni'),('edge','--edge'))):
            if cfg.get(field):args += [flag,safe(cfg[field],512,field)]
        binds=cfg.get('source_bind',[])
        if mode=='client':
            if not isinstance(binds,list) or len(binds)>32:raise ValueError('source_bind must be a list of at most 32 IPs')
            for bind in binds:args += ['--source-bind',str(ipaddress.ip_address(bind))]
    if mode=='server':
        listen=cfg.get('listen','0.0.0.0:18443')
        if not isinstance(listen,str) or len(listen)>128:raise ValueError('invalid listen address')
        args += ['--listen',listen]
    else:
        peer=cfg.get('peer')
        if not isinstance(peer,str) or len(peer)>255 or ':' not in peer:raise ValueError('client requires peer HOST:PORT')
        args += ['--peer',peer]
    if cfg.get('replace') is True:args.append('--replace')
    if req.get('validate_only'):
        if not Path(secret).is_file():raise ValueError('The saved Backhaul secret file is missing')
        if transport=='tun':
            name=cfg.get('tun_name','bh0');path=Path('/sys/class/net')/name
            if path.exists():
                saved=Path('/etc/backhaul')/(ident+'.toml')
                previous=tomllib.loads(saved.read_text()) if saved.is_file() else {}
                if previous.get('tun',{}).get('name')!=name:raise ValueError('The requested Backhaul TUN interface is already in use')
                verify_tunnel_link(name,'backhaul')
        return {'ok':True}
    args.append('--start')
    p=invoke(args)
    if p.returncode:raise RuntimeError((p.stdout+p.stderr)[-3000:])
    return {'ok':True,'output':(p.stdout+p.stderr)[-4000:]}

def delete_backhaul(ident,delete_secret_kind=None):
    config=Path('/etc/backhaul')/(ident+'.toml')
    unit=Path('/etc/systemd/system')/('backhaul-'+ident+'.service')
    marker_dir=Path('/var/lib/backhaul-manager/removals')
    marker=marker_dir/(ident+'.json')
    saved=json.loads(marker.read_text()) if marker.is_file() else None
    if config.is_file():
        owned=invoke(['status',ident],timeout=15)
        if owned.returncode:raise RuntimeError((owned.stdout+owned.stderr)[-1500:])
        previous=tomllib.loads(config.read_text());saved={'tun_name':previous.get('tun',{}).get('name')}
        if saved['tun_name']:verify_tunnel_link(saved['tun_name'],'backhaul')
        marker_dir.mkdir(mode=0o700,parents=True,exist_ok=True)
        fd=os.open(marker,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
        with os.fdopen(fd,'w') as f:json.dump(saved,f)
    if saved is None:raise ValueError('The managed Backhaul cleanup record is missing')
    state_path=Path('/var/lib/backhaul-manager/state.json')
    state=json.loads(state_path.read_text()) if state_path.is_file() else {}
    if ident in state.get('tunnels',{}):
        result=invoke(['delete',ident,'--yes'])
        if result.returncode:raise RuntimeError((result.stdout+result.stderr)[-2000:])
    elif config.exists() or unit.exists():raise ValueError('Refusing to remove an unowned Backhaul service/config')
    if saved.get('tun_name'):remove_managed_link(saved['tun_name'],'backhaul')
    if delete_secret_kind is not None:
        if delete_secret_kind not in ('token','psk'):raise ValueError('invalid managed Backhaul secret kind')
        secret_dir=Path('/etc/backhaul/secrets')
        (secret_dir/(ident+'.'+delete_secret_kind)).unlink(missing_ok=True)
        (secret_dir/(ident+'.preserved.'+delete_secret_kind)).unlink(missing_ok=True)
    marker.unlink(missing_ok=True)
    return {'ok':True}

def preserve_backhaul_secret(ident):
    owned=invoke(['status',ident],timeout=15)
    if owned.returncode:raise RuntimeError((owned.stdout+owned.stderr)[-1500:])
    config=tomllib.loads((Path('/etc/backhaul')/(ident+'.toml')).read_text())
    security=config.get('security') or {};kind='psk' if security.get('psk') else 'token'
    value=security.get(kind)
    if not isinstance(value,str) or not value.isascii() or not 16<=len(value)<=4096:
        raise ValueError('The owned Backhaul config has no valid saved secret')
    path=Path('/etc/backhaul/secrets')/(ident+'.preserved.'+kind)
    path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile('w',dir=path.parent,delete=False) as file:
        pending=Path(file.name)
        try:
            file.write(value+'\n');file.flush();os.fsync(file.fileno());os.replace(pending,path)
        finally:pending.unlink(missing_ok=True)
    return {'ok':True,'secret_file':str(path)}

def haproxy_apply(req):
    action=req.get('action','status')
    if action=='status':return _haproxy_apply(req)
    HAPROXY_CONFIG_LOCK.parent.mkdir(mode=0o750,parents=True,exist_ok=True)
    os.chmod(HAPROXY_CONFIG_LOCK.parent,0o750)
    os.chown(HAPROXY_CONFIG_LOCK.parent,0,pwd.getpwnam('tunnelmgr').pw_gid)
    fd=os.open(HAPROXY_CONFIG_LOCK,os.O_CREAT|os.O_RDWR,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX)
        return _haproxy_apply(req)
    finally:
        fcntl.flock(fd,fcntl.LOCK_UN);os.close(fd)

def forward_route_get(req):
    """Read the route selected for an IP on the HAProxy host."""
    try:address=ipaddress.ip_address(req.get('address',''))
    except ValueError as error:raise ValueError('invalid route target address') from error
    ipbin=shutil.which('ip') or '/usr/sbin/ip';family='-6' if address.version==6 else '-4'
    route=subprocess.run([ipbin,family,'-json','route','get',str(address)],capture_output=True,text=True,timeout=8)
    if route.returncode:return {'ok':True,'reachable':False,'dev':None}
    try:routes=json.loads(route.stdout or '[]')
    except ValueError as error:raise ValueError('could not parse route lookup') from error
    return {'ok':True,'reachable':bool(routes),'dev':routes[0].get('dev') if routes else None}

def _haproxy_apply(req):
    action=req.get('action','status')
    if action=='status':
        p=subprocess.run(['/usr/bin/systemctl','is-active','haproxy.service'],capture_output=True,text=True,timeout=8)
        active=p.stdout.strip()=='active';paths={};forwards={};listeners={};stats_available=False
        if active:
            try:
                auth=stats_settings(create=False);token=base64.b64encode((auth['username']+':'+auth['password']).encode()).decode()
                client=http.client.HTTPConnection('127.0.0.1',STATS_PORT,timeout=1.5)
                client.request('GET','/stats;csv',headers={'Authorization':'Basic '+token})
                response=client.getresponse()
                try:
                    if response.status!=200:raise RuntimeError(f'HAProxy statistics returned HTTP {response.status}')
                    data=response.read(2_000_001)
                finally:client.close()
                if len(data)>2_000_000:raise ValueError('HAProxy statistics are too large')
                rows=csv.reader(data.decode(errors='replace').splitlines());header=[]
                projections=[]
                from native_readonly import traffic_compare, traffic_primary, valid_counter
                for row in rows:
                    if not row:continue
                    if row[0].lstrip().startswith('#'):
                        header=[name.strip().lstrip('#').strip() for name in row]
                        continue
                    if not header or len(row)<len(header):continue
                    entry=dict(zip(header,row));pxname=entry.get('pxname','');svname=entry.get('svname','')
                    if pxname.startswith('tm_fwd_') or pxname.startswith('tm_pool_'):
                        projections.append({'pxname':pxname,'svname':svname,'status':entry.get('status',''),
                                            'bin':entry.get('bin','0'),'bout':entry.get('bout','0')})
                def valid_projection(value):
                    return (isinstance(value,dict) and set(value)=={'paths','forwards','listeners'}
                            and all(isinstance(value[k],dict) for k in value)
                            and all(isinstance(r,dict) and set(r)=={'bytes_in','bytes_out'}
                                    and all(valid_counter(x) for x in r.values()) for r in value['forwards'].values())
                            and all(isinstance(r,str) for r in value['listeners'].values())
                            and all(isinstance(r,dict) and all(isinstance(x,str) for x in r.values())
                                    for r in value['paths'].values()))
                measured=traffic_primary('traffic-haproxy',projections,valid_projection)
                if measured is None:
                    for entry in projections:
                        pxname=entry['pxname'];svname=entry['svname']
                        if pxname.startswith('tm_fwd_') and svname=='FRONTEND':
                            ident=pxname[len('tm_fwd_'):]
                            listeners[ident]=entry['status']
                            try:forwards[ident]={'bytes_in':max(0,int(entry['bin'])),'bytes_out':max(0,int(entry['bout']))}
                            except ValueError:continue
                        if not pxname.startswith('tm_pool_') or svname in ('BACKEND','FRONTEND'):continue
                        match=re.fullmatch(r'path[0-9]+_(.+)',svname)
                        if match:paths.setdefault(pxname[8:],{})[match[1]]=entry['status']
                    measured=traffic_compare({'paths':paths,'forwards':forwards,'listeners':listeners},
                                             'traffic-haproxy',projections)
                paths,forwards,listeners=measured['paths'],measured['forwards'],measured['listeners']
                stats_available={'pxname','svname','status'}.issubset(header)
            except Exception:paths={};forwards={};listeners={}
        result={'ok':p.returncode==0,'active':active,'status':p.stdout.strip() or p.stderr.strip(),'paths':paths,'forwards':forwards,'listeners':listeners,'stats_available':stats_available}
        if req.get('include_rules') is True:
            try:result.update(runtime_rules=read_managed_rules(Path('/etc/haproxy/haproxy.cfg')),inventory_available=True)
            except (OSError,ValueError,IndexError,KeyError,TypeError):
                result['inventory_available']=False
        return result
    if action=='ensure-stats':
        cfg=Path('/etc/haproxy/haproxy.cfg')
        if not cfg.is_file():raise ValueError('HAProxy configuration file is missing')
        previous=cfg.read_bytes();candidate=append_stats(previous.decode())
        active=subprocess.run(['/usr/bin/systemctl','is-active','--quiet','haproxy.service']).returncode==0
        haproxy_commit(candidate,previous,active)
        return {'ok':True,'stats_port':STATS_PORT,'metrics_path':'/metrics','stats_path':'/stats'}
    if action!='apply':raise ValueError('invalid HAProxy action')
    rules=req.get('rules')
    if not isinstance(rules,list) or len(rules)>100:raise ValueError('invalid HAProxy rule list')
    strict_rule_ids=req.get('strict_rule_ids')
    if strict_rule_ids is not None and (not isinstance(strict_rule_ids,list) or any(not isinstance(ident,str) or not ID.fullmatch(ident) for ident in strict_rule_ids)):
        raise ValueError('invalid strict HAProxy rule inventory')
    strict_rule_ids=set(strict_rule_ids) if strict_rule_ids is not None else None
    skipped_ipx_backends=[]
    cfg=Path('/etc/haproxy/haproxy.cfg')
    if not shutil.which('haproxy'):raise ValueError('HAProxy is not installed on the panel server')
    if not cfg.is_file():raise ValueError('HAProxy configuration file is missing')
    previous=cfg.read_bytes();current=previous.decode()
    if 'known_rule_ids' in req:
        known=req['known_rule_ids']
        if not isinstance(known,list) or any(not isinstance(item,str) or not ID.fullmatch(item) for item in known):
            raise ValueError('invalid local HAProxy rule inventory')
        if any(rule['id'] not in known for rule in managed_rules(current)):
            raise ValueError('این سرور فوروارد ثبت‌شده از پنل دیگری دارد؛ تغییر را از همان پنل انجام بده.')
    base=without_stats(haproxy_without_managed_block(current))
    active=subprocess.run(['/usr/bin/systemctl','is-active','--quiet','haproxy.service']).returncode==0
    if not rules:
        haproxy_commit(append_stats(base),previous,active)
        return {'ok':True,'active':True,'status':'statistics only','stats_port':STATS_PORT}
    if HAPROXY_MARKER_START in base or HAPROXY_MARKER_END in base:raise ValueError('nested managed markers found in HAProxy configuration')
    lines=[HAPROXY_MARKER_START,'','defaults','    log global','    mode tcp','    option tcplog','    timeout connect 5s','    timeout client 60s','    timeout server 60s']
    seen=set();loopback_ports=set()
    for rule in rules:
        if not isinstance(rule,dict):raise ValueError('invalid port-forward rule')
        ident=rule.get('id','')
        if not isinstance(ident,str) or not ID.fullmatch(ident):raise ValueError('invalid port-forward id')
        try:listen=ipaddress.ip_address(rule.get('listen_ip',''))
        except ValueError as e:raise ValueError('listen address must be an IP configured on this server') from e
        if not listen.is_unspecified:
            ipbin=shutil.which('ip')
            if not ipbin:raise ValueError('iproute2 is required to verify the listener address')
            addr_result=subprocess.run([ipbin,'-json','address','show'],capture_output=True,text=True,timeout=8)
            if addr_result.returncode:raise ValueError('could not inspect local IP addresses')
            local_addresses={a['local'] for iface in json.loads(addr_result.stdout) for item in iface.get('addr_info',[]) if (a:=item) and 'local' in a}
            if str(listen) not in local_addresses:raise ValueError('listener IP is not assigned to this server')
        port=rule.get('listen_port');backend_port=rule.get('backend_port')
        if port==STATS_PORT:raise ValueError('Port 18404 is reserved for HAProxy statistics and Prometheus metrics')
        if type(port) is not int or not 1<=port<=65535 or type(backend_port) is not int or not 1<=backend_port<=65535:raise ValueError('ports must be 1..65535')
        endpoint=(str(listen),port)
        if endpoint in seen:raise ValueError('duplicate listener address and port')
        seen.add(endpoint)
        # Make each managed TCP forward available locally as well. A wildcard
        # IPv4 bind already includes loopback; an explicit local bind is needed
        # for public or IPv6 listener addresses.
        add_loopback_bind=not (listen.version==4 and (listen.is_unspecified or listen==ipaddress.IPv4Address('127.0.0.1')))
        if port in loopback_ports:raise ValueError(f'only one HAProxy rule can use 127.0.0.1:{port}; choose a different listen port')
        loopback_ports.add(port)
        algorithm=rule.get('algorithm')
        if not is_balancing_algorithm(algorithm):raise ValueError('invalid balancing algorithm')
        proxy_protocol=rule.get('proxy_protocol','none')
        if proxy_protocol not in ('none','send-proxy-v2'):raise ValueError('invalid PROXY protocol mode')
        check_send_proxy=rule.get('check_send_proxy',False);shutdown_sessions=rule.get('shutdown_sessions',False)
        if type(check_send_proxy) is not bool or type(shutdown_sessions) is not bool:raise ValueError('invalid HA health-check options')
        backends=rule.get('backends')
        if not isinstance(backends,list) or not 1<=len(backends)<=32:raise ValueError('select 1..32 healthy tunnel paths')
        if algorithm=='first' and sum(1 for b in backends if isinstance(b,dict) and b.get('role','primary')=='primary')!=1:raise ValueError('failover requires exactly one primary backend')
        ipbin=shutil.which('ip') or '/usr/sbin/ip'
        bind=f'[{listen}]:{port}' if listen.version==6 else f'{listen}:{port}'
        rule_lines=['',f'frontend tm_fwd_{ident}','    mode tcp',f'    bind {bind}']
        if add_loopback_bind:rule_lines.append(f'    bind 127.0.0.1:{port}')
        if algorithm=='first':rule_lines.append('    option clitcpka')
        balance_directives=haproxy_balance_directives(algorithm)
        rule_lines += [f'    default_backend tm_pool_{ident}',f'backend tm_pool_{ident}','    mode tcp']
        rule_lines += [f'    {directive}' for directive in balance_directives]
        rule_lines.append('    option tcp-check')
        if algorithm=='first':
            rule_lines += ['    option redispatch 1','    option srvtcpka','    retries 1']
            default_server='    default-server inter 1200ms fastinter 600ms downinter 5s fall 2 rise 2'
            if check_send_proxy:default_server+=' check-send-proxy'
            rule_lines.append(default_server)
        path_names=set();used_tunnels=set();stable_server_ids=set();valid_backend_roles=[]
        for idx,backend in enumerate(backends,1):
            if not isinstance(backend,dict):raise ValueError('invalid backend entry')
            if backend.get('role','primary') not in ('primary','backup'):raise ValueError('invalid backend role')
            try:address=ipaddress.ip_address(backend.get('address',''))
            except ValueError as e:raise ValueError('backend address must be an IP address') from e
            target_type=backend.get('target_type','tunnel')
            if target_type=='mesh':
                node=backend.get('node_id','')
                if not isinstance(node,str) or not ID.fullmatch(node):raise ValueError('invalid Mesh node id in backend')
                identity='mesh_'+node
                if not address.is_private:raise ValueError('Mesh backend address must be private')
                # Mesh route health is runtime state, not a configuration prerequisite.
                # HAProxy's server check marks an unreachable backend down and recovers
                # it when IPsec/BGP restores a path, without rejecting other rules.
            elif target_type=='tunnel':
                tunnel=backend.get('tunnel_id','')
                if not isinstance(tunnel,str) or not ID.fullmatch(tunnel):raise ValueError('invalid tunnel id in backend')
                identity=tunnel
                with sqlite3.connect('/var/lib/tunnelmgr/state.sqlite3') as database:
                    row=database.execute('SELECT metadata FROM tunnels WHERE id=?',(tunnel,)).fetchone()
                if not row:raise ValueError('backend tunnel does not exist on this server')
                metadata=json.loads(row[0]);peer=metadata.get('tun_remote','')
                ipx=metadata.get('carrier')=='tun' and metadata.get('encapsulation')=='ipx'
                if metadata.get('transport')=='erspan':raise ValueError('backend address does not match an eligible tunnel peer')
                if ipx:
                    interface=metadata.get('tun_name','')
                    if not isinstance(interface,str) or not NAME.fullmatch(interface):raise ValueError('IPX tunnel interface is invalid')
                    family='-6' if address.version==6 else '-4'
                    route=subprocess.run([ipbin,family,'-json','route','get',str(address)],capture_output=True,text=True,timeout=8)
                    routes=[]
                    if not route.returncode:
                        try:routes=json.loads(route.stdout or '[]')
                        except ValueError as e:raise ValueError('could not verify IPX backend route') from e
                    reachable=bool(routes) and routes[0].get('dev')==interface
                    if not reachable:
                        if strict_rule_ids is not None and ident not in strict_rule_ids:
                            skipped_ipx_backends.append({'rule_id':ident,'tunnel_id':tunnel,'address':str(address)})
                            continue
                        if route.returncode:raise ValueError('IPX backend address has no route through its TUN interface')
                        raise ValueError('IPX backend address must be reachable through tunnel interface '+interface)
                elif not peer or str(ipaddress.ip_interface(peer).ip)!=str(address):raise ValueError('backend address does not match an eligible tunnel peer')
            else:raise ValueError('invalid backend target type')
            if identity in used_tunnels:raise ValueError('duplicate backend path')
            used_tunnels.add(identity)
            weight=backend.get('weight',1)
            if type(weight) is not int or not 1<=weight<=256:raise ValueError('backend weight must be 1..256')
            name=f'path{idx}_{identity}'
            if name in path_names:raise ValueError('duplicate tunnel path')
            path_names.add(name)
            target=f'[{address}]:{backend_port}' if address.version==6 else f'{address}:{backend_port}'
            options=['check']
            if algorithm=='consistent':
                backend_id=stable_server_id(identity)
                if backend_id in stable_server_ids:raise ValueError('consistent hash backend ID collision; rename one backend and retry')
                stable_server_ids.add(backend_id)
                options += ['id',str(backend_id)]
            if algorithm=='first' and backend.get('role')=='backup':options.append('backup')
            if proxy_protocol=='send-proxy-v2':options.append('send-proxy-v2')
            if algorithm!='first':options += ['inter','2s','fall','3','rise','2','weight',str(weight)]
            if shutdown_sessions:options += ['on-marked-down','shutdown-sessions']
            rule_lines.append(f'    server {name} {target} '+' '.join(options))
            valid_backend_roles.append(backend.get('role','primary'))
        # Do not let an invalid, unchanged IPX path block unrelated edits. An
        # unusable rule is omitted from HAProxy until its route is repaired;
        # the controller keeps its desired rule for a later retry.
        if algorithm=='first' and valid_backend_roles and 'primary' not in valid_backend_roles:
            for index,line in enumerate(rule_lines):
                if line.startswith('    server '):
                    rule_lines[index]=' '.join(part for part in line.split() if part!='backup')
                    break
        if any(line.startswith('    server ') for line in rule_lines):lines.extend(rule_lines)
    lines.append(HAPROXY_MARKER_END)
    content=base.rstrip()+'\n\n'+'\n'.join(lines)+'\n'
    haproxy_commit(append_stats(content),previous,active)
    result={'ok':True,'active':True,'status':'active'}
    if skipped_ipx_backends:result['skipped_ipx_backends']=skipped_ipx_backends
    return result

def xray_bound_sockets():
    rows=[]
    for family in ('tcp','tcp6','udp','udp6'):
        path=Path('/proc/net')/family
        if not path.is_file():continue
        proto='tcp' if family.startswith('tcp') else 'udp'
        ipv6=family.endswith('6')
        try:lines=path.read_text().splitlines()[1:]
        except OSError:continue
        for line in lines:
            fields=line.split()
            if len(fields)<10:continue
            if proto=='tcp' and fields[3]!='0A':continue
            local=fields[1].split(':')
            if len(local)!=2:continue
            try:
                raw=bytes.fromhex(local[0]);port=int(local[1],16)
                if not port:continue
                if ipv6:address=ipaddress.IPv6Address(b''.join(raw[i:i+4][::-1] for i in range(0,16,4)))
                else:address=ipaddress.IPv4Address(raw[::-1])
                rows.append((proto,address,port,fields[9]))
            except (ValueError,IndexError):continue
    return rows

def xray_container_ports():
    engine=shutil.which('docker')
    if not engine:return []
    try:
        listed=subprocess.run([engine,'ps','-q'],capture_output=True,text=True,timeout=5)
        containers=listed.stdout.split() if listed.returncode==0 else []
        if not containers:return []
        inspected=subprocess.run([engine,'inspect','--format={{.Id}}|{{.Name}}|{{json .NetworkSettings.Ports}}',*containers],capture_output=True,text=True,timeout=10)
        if inspected.returncode:return []
    except (OSError,subprocess.SubprocessError):return []
    rows=[]
    for line in inspected.stdout.splitlines():
        parts=line.split('|',2)
        if len(parts)!=3:continue
        ident,name,raw=parts
        try:mappings=json.loads(raw) or {}
        except ValueError:continue
        for container_port,bindings in mappings.items():
            if not isinstance(bindings,list):continue
            try:default_proto=container_port.rsplit('/',1)[1]
            except IndexError:default_proto='tcp'
            if default_proto not in ('tcp','udp'):continue
            for binding in bindings:
                if not isinstance(binding,dict):continue
                try:
                    address=ipaddress.ip_address(binding.get('HostIp') or '0.0.0.0')
                    port=int(binding.get('HostPort',''))
                except (ValueError,TypeError):continue
                if not 1<=port<=65535:continue
                owner='docker container '+(name.lstrip('/') or ident[:12])+f' ({container_port})'
                rows.append((default_proto,address,port,owner))
    return rows

def xray_listener_overlap(first,second):
    if first.version==second.version:return first.is_unspecified or second.is_unspecified or first==second
    v6=first if first.version==6 else second
    v4=first if first.version==4 else second
    if v6.ipv4_mapped:return v4.is_unspecified or v6.ipv4_mapped==v4
    if not v6.is_unspecified:return False
    try:return Path('/proc/sys/net/ipv6/bindv6only').read_text().strip()!='1'
    except OSError:return True

def check_xray_listener_conflicts(config):
    requested=[]
    for inbound in config.get('inbounds',[]):
        if not isinstance(inbound,dict):continue
        settings=inbound.get('settings') if isinstance(inbound.get('settings'),dict) else {}
        try:address=ipaddress.ip_address(inbound.get('listen','0.0.0.0'));port=integer(inbound.get('port'),1,65535,'Xray listener port')
        except (ValueError,TypeError):continue
        network=settings.get('allowedNetwork')
        protocols=[network] if network in ('tcp','udp') else (['tcp'] if inbound.get('protocol')=='socks' and not settings.get('udp') else ['tcp','udp'])
        requested.extend((proto,address,port) for proto in protocols)
    bound=xray_bound_sockets()+xray_container_ports()
    collisions=[(proto,address,port,inode) for proto,address,port in requested for bproto,baddress,bport,inode in bound
                if proto==bproto and port==bport and xray_listener_overlap(address,baddress)]
    if not collisions:return
    managed=subprocess.run(['/usr/bin/systemctl','show','tunnelmgr-xray.service','-p','MainPID','--value'],capture_output=True,text=True,timeout=8)
    try:managed_pid=int(managed.stdout.strip())
    except ValueError:managed_pid=0
    managed_inodes=xray_process_socket_inodes(managed_pid) or set()
    collisions=[item for item in collisions if item[3] not in managed_inodes]
    if not collisions:return
    wanted={item[3] for item in collisions if item[3].isdigit()};owners={}
    try:processes=Path('/proc').iterdir()
    except OSError:processes=()
    if wanted:
        for process in processes:
            if not process.name.isdigit() or int(process.name)==managed_pid:continue
            try:fds=(process/'fd').iterdir()
            except OSError:continue
            try:
                for fd in fds:
                    try:link=os.readlink(fd)
                    except OSError:continue
                    match=re.fullmatch(r'socket:\[(\d+)\]',link)
                    if match and match.group(1) in wanted:
                        try:name=(process/'comm').read_text().strip()
                        except OSError:name='process '+process.name
                        owners[match.group(1)]=(int(process.name),name)
            except OSError:continue
    details=[]
    for proto,address,port,inode in collisions:
        owner=owners.get(inode)
        suffix=f' ({inode})' if isinstance(inode,str) and not inode.isdigit() else (f' (PID {owner[0]}, {owner[1]})' if owner else '')
        detail=f'{proto.upper()} {address}:{port}{suffix}'
        if detail not in details:details.append(detail)
    raise ValueError('Xray listener port conflict: '+'; '.join(details)+'. Choose a free IP/port. The existing service was left untouched.')

XRAY_CONFIG_DIR=Path('/var/lib/tunnelmgr/xray')
XRAY_CONFIG_LOCK=Path('/run/tunnelmgr/xray-config.lock')


def xray_process_socket_inodes(pid):
    """Return only socket inodes proven to belong to the managed process."""
    if pid<=0:return None
    try:
        fds=list((Path('/proc')/str(pid)/'fd').iterdir())
        inodes=set()
        for fd in fds:
            try:match=re.fullmatch(r'socket:\[(\d+)\]',os.readlink(fd))
            except FileNotFoundError:continue
            if match:inodes.add(match[1])
        return inodes or None
    except OSError:return None


def xray_listener_snapshot(pid):
    """Return sockets owned by the managed process, or None if unobservable."""
    inodes=xray_process_socket_inodes(pid)
    if inodes is None:return None
    return [(proto,address,port) for proto,address,port,inode in xray_bound_sockets() if inode in inodes]


def xray_config(req):
    if req.get('action')=='status':return _xray_config(req)
    fd=os.open(XRAY_CONFIG_LOCK,os.O_CREAT|os.O_RDWR,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX)
        return _xray_config(req)
    finally:
        fcntl.flock(fd,fcntl.LOCK_UN);os.close(fd)


def _xray_config(req):
    action=req.get('action','apply');unit='tunnelmgr-xray.service'
    directory=XRAY_CONFIG_DIR;path=directory/'config.json'
    if action=='status':
        result=subprocess.run(['/usr/bin/systemctl','show',unit,'-p','ActiveState','-p','Result','-p','MainPID','--no-pager'],capture_output=True,text=True,timeout=8)
        values=dict(line.split('=',1) for line in result.stdout.splitlines() if '=' in line)
        status={'ok':result.returncode==0,'active':values.get('ActiveState')=='active','state':values.get('ActiveState','unknown'),'result':values.get('Result','')}
        if req.get('include_inventory') is True:
            try:inventory=read_installed_inventory(path)
            except (OSError,ValueError,TypeError):
                status['inventory_available']=False
                return status
            status.update(inventory=inventory,inventory_available=True)
            pid=values.get('MainPID','0')
            sockets=xray_listener_snapshot(int(pid)) if status['active'] and pid.isdecimal() else None
            def listening(network,address,port):
                if status['state'] in ('inactive','failed'):return False
                if sockets is None:return None
                wanted=ipaddress.ip_address(address)
                return any(network==proto and port==actual_port and
                           (wanted==actual or getattr(actual,'ipv4_mapped',None)==wanted or
                            (wanted.is_unspecified and actual.is_unspecified and xray_listener_overlap(wanted,actual)))
                           for proto,actual,actual_port in sockets)
            for rule in inventory['forwards']:rule['listening']=listening(rule['network'],rule['listen_ip'],rule['listen_port'])
            for line in inventory['lines']:
                if 'socks_port' in line:line['listening']=listening('tcp','127.0.0.1',line['socks_port'])
        return status
    if 'known_proxy_ids' in req:
        known=req['known_proxy_ids']
        if not isinstance(known,dict) or any(not isinstance(known.get(key),list) or any(not isinstance(item,str) or not ID.fullmatch(item) for item in known[key]) for key in ('lines','forwards')):
            raise ValueError('invalid local Xray inventory')
        inventory=read_installed_inventory(path)
        if any(row['id'] not in known[key] for key in ('lines','forwards') for row in inventory[key]):
            raise ValueError('این سرور خط یا فوروارد Xray ثبت‌شده از پنل دیگری دارد؛ تغییر را از همان پنل انجام بده.')
    if action=='remove':
        stopped=subprocess.run(['/usr/bin/systemctl','disable','--now',unit],capture_output=True,text=True,timeout=35)
        if stopped.returncode:
            state=subprocess.run(['/usr/bin/systemctl','show',unit,'-p','LoadState','--value'],capture_output=True,text=True,timeout=8).stdout.strip()
            if state!='not-found':raise RuntimeError((stopped.stderr or stopped.stdout).strip() or 'could not stop managed Xray')
        path.unlink(missing_ok=True)
        return {'ok':True,'active':False,'state':'removed'}
    if action!='apply':raise ValueError('invalid managed Xray action')
    config=req.get('config')
    if not isinstance(config,dict) or not isinstance(config.get('inbounds'),list) or not isinstance(config.get('outbounds'),list):raise ValueError('invalid managed Xray config')
    if len(config['inbounds'])>256 or len(config['outbounds'])>128:raise ValueError('managed Xray config is too large')
    if not config['inbounds'] or not config['outbounds']:raise ValueError('managed Xray config must contain listeners and outbounds')
    check_xray_listener_conflicts(config)
    directory.mkdir(mode=0o700,parents=True,exist_ok=True);os.chown(directory,APP_UID,pwd.getpwnam('tunnelmgr').pw_gid);os.chmod(directory,0o700)
    encoded=(json.dumps(config,ensure_ascii=False,separators=(',',':'))+'\n').encode()
    if len(encoded)>1_000_000:raise ValueError('managed Xray config exceeds 1 MB')
    previous=path.read_bytes() if path.is_file() else None
    fd,pending=tempfile.mkstemp(prefix='.config-',suffix='.json',dir=directory)
    try:
        os.fchmod(fd,0o600);os.fchown(fd,APP_UID,pwd.getpwnam('tunnelmgr').pw_gid)
        with os.fdopen(fd,'wb') as stream:stream.write(encoded);stream.flush();os.fsync(stream.fileno())
        check=subprocess.run(['/usr/bin/python3','/opt/tunnelmgr/tunnelmgr/xray_runtime.py','test',pending],capture_output=True,text=True,timeout=35)
        if check.returncode:raise ValueError((check.stderr or check.stdout).strip()[-2500:] or 'Xray rejected the managed config')
        os.replace(pending,path)
        os.chown(path,APP_UID,pwd.getpwnam('tunnelmgr').pw_gid);os.chmod(path,0o600)
        active=subprocess.run(['/usr/bin/systemctl','is-active','--quiet',unit]).returncode==0
        command=['/usr/bin/systemctl','restart',unit] if active else ['/usr/bin/systemctl','enable','--now',unit]
        result=subprocess.run(command,capture_output=True,text=True,timeout=40)
        if result.returncode:
            detail=(result.stderr or result.stdout).strip()
            if not detail:detail=subprocess.run(['/usr/bin/journalctl','-u',unit,'-n','18','-o','cat','--no-pager'],capture_output=True,text=True,timeout=8).stdout.strip()
            if previous is None:
                subprocess.run(['/usr/bin/systemctl','disable','--now',unit],capture_output=True,timeout=20)
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(previous);os.chown(path,APP_UID,pwd.getpwnam('tunnelmgr').pw_gid);os.chmod(path,0o600)
                subprocess.run(['/usr/bin/systemctl','restart',unit],capture_output=True,timeout=30)
            raise RuntimeError((detail or 'managed Xray did not start')[-2500:])
        return {'ok':True,'active':True,'state':'active','config_valid':True}
    finally:Path(pending).unlink(missing_ok=True)

def handle(c):
    try:
        _,uid,_=struct.unpack('3i',c.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,struct.calcsize('3i')))
        if uid!=APP_UID:return send(c,{'error':'peer not authorized'})
        raw=c.makefile("rb").readline(65537)
        if len(raw)>65536:return send(c,{'error':'request too large'})
        req=json.loads(raw);op=req.get('op');ident=req.get('id')
        if not isinstance(ident,str) or not ID.fullmatch(ident):return send(c,{'error':'invalid id'})
        if op=='mesh-removal':
            import mesh_removal
            return send(c,mesh_removal.handle(req))
        if op=='mesh-trust-add':
            import mesh_identity
            return send(c,mesh_identity.append(req))
        if op=='mesh-wg-consent':
            return send(c,mesh_wg_consent.handle(req))
        if op=='validate-backhaul':
            return send(c,tunnel_create({**req,'validate_only':True},ident))
        if op=='backhaul-secret-path':return send(c,preserve_backhaul_secret(ident))
        if op=='haproxy-stats' and req.get('action')=='read':
            return send(c,{'ok':True,'config':stats_settings()})
        if op=='probe':
            peer=ipaddress.ip_address(req.get('peer',''))
            iface=req.get('interface')
            local=req.get('local')
            if iface is not None and (not isinstance(iface,str) or not NAME.fullmatch(iface)):raise ValueError('invalid probe interface')
            if local is not None:local=str(ipaddress.ip_address(str(local).split('/',1)[0]))
            ping=shutil.which('ping') or '/usr/bin/ping'
            args=[ping,'-n','-c','1','-W','1']
            if peer.version==6:args.insert(1,'-6')
            if iface:args += ['-I',iface]
            elif local:args += ['-I',local]
            args.append(str(peer))
            result=subprocess.run(args,capture_output=True,text=True,timeout=3)
            match=re.search(r'time[=<]([0-9.]+)\s*ms',result.stdout)
            return send(c,{'state':'up' if result.returncode==0 else 'down','reachable':result.returncode==0,'rtt_ms':float(match.group(1)) if match else None,'checked_at':int(time.time()),'probe_error':None if result.returncode==0 else (result.stderr or result.stdout).strip()[-500:]})
        if op=='ipsec-stats':
            local=str(ipaddress.ip_address(req.get('local','')));peer=str(ipaddress.ip_address(req.get('peer','')))
            ipbin=shutil.which('ip') or '/usr/sbin/ip'
            result=subprocess.run([ipbin,'-s','xfrm','state'],capture_output=True,text=True,timeout=8)
            if result.returncode:raise RuntimeError(result.stderr.strip() or 'could not read IPsec state counters')
            source=destination=None;current=None
            from native_readonly import traffic_primary, traffic_compare, valid_counter
            states=[]
            def collect():
                if source is None or destination is None or current is None:return
                if source==local and destination==peer:states.append({'direction':'tx','bytes':current})
                elif source==peer and destination==local:states.append({'direction':'rx','bytes':current})
            for line in result.stdout.splitlines():
                pair=re.search(r'^\s*src\s+(\S+)\s+dst\s+(\S+)',line)
                if pair:
                    collect();source=pair.group(1);destination=pair.group(2);current=None;continue
                lifetime=re.search(r'lifetime current:\s*(\d+)\s*\(bytes\)',line)
                if lifetime:current=int(lifetime.group(1))
            collect()
            validator=lambda v:isinstance(v,dict) and set(v)=={'rx_bytes','tx_bytes','matched_states'} and all(valid_counter(x) for x in v.values()) and v['matched_states']==len(states)
            measured=traffic_primary('traffic-ipsec',states,validator)
            if measured is None:
                measured=traffic_compare({'rx_bytes':sum(r['bytes'] for r in states if r['direction']=='rx'),
                                          'tx_bytes':sum(r['bytes'] for r in states if r['direction']=='tx'),
                                          'matched_states':len(states)},'traffic-ipsec',states)
            return send(c,{'ok':True,'available':measured['matched_states']>0,**measured})
        if op in ('interface-stats','send-erspan-probe'):
            interface=req.get('interface')
            if not isinstance(interface,str) or not NAME.fullmatch(interface):raise ValueError('invalid interface')
            device=Path('/sys/class/net')/interface
            if not device.is_dir():raise ValueError('interface is not present')
            stats=device/'statistics'
            if op=='interface-stats':
                from native_readonly import traffic_compare, traffic_primary, valid_counter
                raw={key:(stats/key).read_text() for key in ('rx_packets','tx_packets','rx_bytes','tx_bytes')}
                measured=traffic_primary('traffic-interface',raw,
                    lambda v:isinstance(v,dict) and set(v)==set(raw) and all(valid_counter(x) for x in v.values()))
                if measured is None:measured=traffic_compare({key:int(value) for key,value in raw.items()},'traffic-interface',raw)
                return send(c,{'ok':True,'available':True,'interface':interface,**measured})
            address=bytes.fromhex((device/'address').read_text().strip().replace(':',''))
            if len(address)!=6:raise ValueError('interface has no Ethernet address')
            frame=b'\xff'*6+address+b'\x88\xb5'+b'TUNNELMGR-ERSPAN-PROBE'+os.urandom(8)
            probe=socket.socket(socket.AF_PACKET,socket.SOCK_RAW,socket.htons(0x0003))
            try:
                probe.bind((interface,0));sent=probe.send(frame)
            finally:probe.close()
            return send(c,{'ok':sent==len(frame),'interface':interface,'bytes':sent,'checked_at':int(time.time())})
        if op=='secret':
            action=req.get('action');kind=req.get('kind','token')
            if kind not in ('token','psk'):raise ValueError('invalid secret kind')
            path=Path('/etc/backhaul/secrets')/(ident+'.'+kind)
            if action=='create':
                value=req.get('value')
                if not isinstance(value,str) or not 16<=len(value)<=4096 or not value.isascii():raise ValueError('invalid shared secret')
                if kind=='psk':
                    import base64
                    try:
                        if len(base64.b64decode(value,validate=True))!=32:raise ValueError()
                    except Exception as e:raise ValueError('IPX PSK must encode exactly 32 random bytes') from e
                elif not re.fullmatch(r'[A-Za-z0-9_=-]+',value):
                    raise ValueError('invalid shared secret')
                path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
                fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
                with os.fdopen(fd,'w') as f:f.write(value+'\n')
                return send(c,{'ok':True,'path':str(path)})
            if action=='delete':
                path.unlink(missing_ok=True)
                (path.parent/(ident+'.preserved.'+kind)).unlink(missing_ok=True)
                return send(c,{'ok':True})
            raise ValueError('invalid secret action')
        if op=='profile':return send(c,manage(req,ident))
        if op=='xray-config':return send(c,xray_config(req))
        if op in ('mesh-apply','mesh-status'):
            if not os.path.isfile('/etc/tunnelmgr/mesh/'+ident+'.json'):raise ValueError('unknown deployment profile')
            unit='tunnelmgr-mesh@'+ident+'.service'
            cmd=['start','--no-block',unit] if op=='mesh-apply' else ['show','-p','ActiveState','-p','Result','-p','ExecMainStatus',unit]
            result=subprocess.run(['/usr/bin/systemctl',*cmd],capture_output=True,text=True,timeout=8)
            return send(c,{'ok':result.returncode==0,'output':(result.stdout+result.stderr).strip()})
        if op=='github-update':
            action=req.get('action')
            channel_path=Path('/etc/tunnelmgr/update-channel')
            if action=='channel':
                channel=req.get('channel')
                if channel not in ('stable','beta'):raise ValueError('کانال به‌روزرسانی نامعتبر است.')
                if subprocess.run(['/usr/bin/systemctl','is-active','--quiet','tunnelmgr-github-update.service'],timeout=5).returncode==0:
                    raise ValueError('در زمان نصب نمی‌توان کانال به‌روزرسانی را تغییر داد.')
                with tempfile.NamedTemporaryFile('w',dir=channel_path.parent,delete=False) as file:
                    pending=Path(file.name)
                    try:
                        os.fchmod(file.fileno(),0o644)
                        file.write(channel+'\n');file.flush();os.fsync(file.fileno());os.replace(pending,channel_path)
                    finally:pending.unlink(missing_ok=True)
                return send(c,{'ok':True,'channel':channel})
            if action=='check':
                active=subprocess.run(['/usr/bin/systemctl','is-active','--quiet','tunnelmgr-github-update-check.service']).returncode==0
                if not active:
                    result=subprocess.run(['/usr/bin/systemctl','start','--no-block','tunnelmgr-github-update-check.service'],capture_output=True,text=True,timeout=10)
                    if result.returncode:raise ValueError(result.stderr.strip() or 'بررسی GitHub شروع نشد.')
                return send(c,{'ok':True,'state':'checking','requested_at':time.time()})
            if action=='start':
                status_path=Path('/var/lib/tunnelmgr/github-update.json')
                status=json.loads(status_path.read_text()) if status_path.is_file() else {}
                channel='beta' if channel_path.is_file() and channel_path.read_text().strip()=='beta' else 'stable'
                if not status.get('update_available') or status.get('channel','stable')!=channel:
                    raise ValueError('ابتدا نسخهٔ جدید را در کانال انتخاب‌شده بررسی کن.')
                active=subprocess.run(['/usr/bin/systemctl','is-active','--quiet','tunnelmgr-github-update.service']).returncode==0
                if active:return send(c,{'ok':True,'state':'installing'})
                result=subprocess.run(['/usr/bin/systemctl','start','--no-block','tunnelmgr-github-update.service'],capture_output=True,text=True,timeout=10)
                if result.returncode:raise ValueError(result.stderr.strip() or 'شروع به‌روزرسانی ناموفق بود.')
                return send(c,{'ok':True,'state':'installing'})
            raise ValueError('invalid GitHub update action')
        if op=='create':return send(c,tunnel_create(req,ident))
        if op=='backpack':
            return send(c,backpack_manager.dispatch(ident,req.get('action'),req.get('config'),req.get('owner')))
        if op=='pango':
            action=req.get('action')
            if action=='create':return send(c,pango_manager.create(ident,req.get('config'),replace=req.get('replace') is True))
            if action=='validate':return send(c,pango_manager.validate(ident,req.get('config'),replace=req.get('replace') is True))
            if action=='status':return send(c,pango_manager.status(ident))
            if action=='config':return send(c,pango_manager.read_config(ident))
            if action=='logs':return send(c,pango_manager.logs(ident))
            if action=='delete':return send(c,pango_manager.delete(ident))
            if action in ('start','stop','restart'):return send(c,pango_manager.operate(ident,action))
            return send(c,{'error':'invalid Pango action'})
        if op=='forward-route-get':
            return send(c,forward_route_get(req))
        if op=='haproxy':return send(c,haproxy_apply(req))
        if op=='panel-tls':
            action=req.get('action')
            if action=='status':
                path=Path('/var/lib/tunnelmgr/panel-tls-status.json');request_path=Path('/etc/tunnelmgr/panel-tls-request.json')
                request=json.loads(request_path.read_text()) if request_path.is_file() else {}
                result=json.loads(path.read_text()) if path.is_file() else {'state':'unconfigured','port':8765}
                active=subprocess.run(['/usr/bin/systemctl','is-active','--quiet','avatun-panel-tls.service']).returncode==0
                if active and result.get('state') not in ('working','ready'):result={'state':'working','step':'starting','message':'در حال آماده‌سازی گواهی…',**{k:v for k,v in result.items() if k in ('domain','email','port')}}
                if not active and request and result.get('state') in ('unconfigured','working'):
                    outcome=subprocess.run(['/usr/bin/systemctl','show','avatun-panel-tls.service','-p','Result','--value'],capture_output=True,text=True,timeout=5).stdout.strip()
                    if outcome not in ('','success'):
                        journal=subprocess.run(['/usr/bin/journalctl','-u','avatun-panel-tls.service','-n','12','-o','cat','--no-pager'],capture_output=True,text=True,timeout=8).stdout.strip()[-1800:]
                        result={'state':'error','step':'failed','message':'سرویس صدور گواهی اجرا نشد: '+(journal or outcome),'domain':request.get('domain'),'email':request.get('email'),'port':request.get('port',8765)}
                for key in ('domain','email','port'):
                    if key not in result and key in request:result[key]=request[key]
                return send(c,{'ok':True,**result})
            if action=='apply':
                domain=req.get('domain');email=req.get('email');port=req.get('port')
                if not isinstance(domain,str) or len(domain)>253 or not re.fullmatch(r'(?i)(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}',domain):raise ValueError('دامنه یا زیردامنه معتبر وارد کن.')
                if not isinstance(email,str) or len(email)>254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email):raise ValueError('ایمیل معتبر وارد کن.')
                if type(port) is not int or not 1024<=port<=65535 or port==443:raise ValueError('پورت آزاد بین ۱۰۲۴ تا ۶۵۵۳۵ انتخاب کن؛ ۴۴۳ برای سرویس‌ها رزرو است.')
                active=subprocess.run(['/usr/bin/systemctl','is-active','--quiet','avatun-panel-tls.service']).returncode==0
                if active:raise ValueError('درخواست صدور گواهی دیگری در حال اجراست؛ کمی صبر کن.')
                request=Path('/etc/tunnelmgr/panel-tls-request.json');request.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
                tmp=request.with_suffix('.tmp');tmp.write_text(json.dumps({'domain':domain.lower(),'email':email,'port':port}));tmp.chmod(0o600);os.replace(tmp,request)
                subprocess.run(['/usr/bin/systemctl','start','--no-block','avatun-panel-tls.service'],check=True,capture_output=True,text=True,timeout=10)
                return send(c,{'ok':True,'state':'working','domain':domain.lower(),'port':port})
            raise ValueError('invalid panel TLS action')
        if op=='telegram-config':
            action=req.get('action');path=Path('/etc/avatun/telegram.json')
            if action=='status':
                config=json.loads(path.read_text()) if path.is_file() else {}
                admins=config.get('admins',[])
                status_path=Path('/var/lib/tunnelmgr/telegram-status.json')
                bot_status={}
                if status_path.is_file():
                    try:bot_status=json.loads(status_path.read_text())
                    except (OSError,ValueError):bot_status={}
                service=subprocess.run(['/usr/bin/systemctl','show','avatun-telegram.service',
                    '-p','ActiveState','-p','SubState','-p','MainPID','-p','Result'],
                    text=True,capture_output=True,timeout=5)
                service_values=dict(line.split('=',1) for line in service.stdout.splitlines() if '=' in line)
                updated=float(bot_status.get('updated_at') or 0)
                bot_state=bot_status.get('state','unknown')
                if updated and time.time()-updated>30 and bot_state in ('starting','ready'):
                    bot_state='stale'
                return send(c,{'ok':True,'configured':bool(config.get('bot_token')),
                    'admin_ids':admins if isinstance(admins,list) else [],'service_state':service_values.get('ActiveState','unknown'),
                    'service_substate':service_values.get('SubState','unknown'),'bot_state':bot_state,
                    'bot_updated_at':updated or None,'bot_error':bot_status.get('error')})
            if action=='save':
                token=req.get('bot_token','');admins=req.get('admin_ids')
                if not isinstance(token,str) or len(token)>256:raise ValueError('توکن ربات معتبر نیست.')
                if not isinstance(admins,list) or not 1<=len(admins)<=100 or any(type(user) is not int or user<=0 for user in admins):
                    raise ValueError('حداقل یک شناسهٔ عددی معتبر مدیر وارد کن.')
                if len(set(admins))!=len(admins):raise ValueError('شناسهٔ مدیر تکراری است.')
                if token and not re.fullmatch(r'[0-9]{5,15}:[A-Za-z0-9_-]{20,}',token):raise ValueError('قالب توکن BotFather معتبر نیست.')
                if path.is_file():
                    config=json.loads(path.read_text())
                else:
                    if not token:raise ValueError('برای راه‌اندازی اولیه، توکن BotFather را وارد کن.')
                    # The installer provides the bot code and unit, but older
                    # installations may not have the first config file yet.
                    # Create its dedicated panel account and starter config on
                    # the first save instead of asking for a separate install.
                    account_name='avatun-telegram'
                    cli='/opt/tunnelmgr/tunnelmgr/tunnelctl.py'
                    env=os.environ.copy();env['TUNNELMGR_HOME']='/var/lib/tunnelmgr'
                    listed=subprocess.run(['/usr/bin/python3',cli,'account','list'],capture_output=True,text=True,timeout=15,env=env)
                    if listed.returncode:raise ValueError('ساخت حساب داخلی ربات ناموفق بود؛ سرویس پنل را بررسی کن.')
                    try:accounts=json.loads(listed.stdout)
                    except ValueError:raise ValueError('فهرست حساب‌های پنل قابل‌خواندن نیست.') from None
                    action='password' if any(row.get('name')==account_name for row in accounts) else 'create'
                    password=secrets.token_urlsafe(32)
                    command=['/usr/bin/python3',cli,'account',action,account_name]
                    if action=='create':command.extend(['--role','admin'])
                    command.append('--password-stdin')
                    created=subprocess.run(command,input=password+'\n',capture_output=True,text=True,timeout=15,env=env)
                    if created.returncode:raise ValueError('ساخت حساب داخلی ربات ناموفق بود؛ سرویس پنل را بررسی کن.')
                    config={'bot_token':'','admins':[],'viewers':[],'panel_url':'http://127.0.0.1:8765',
                        'panel_username':account_name,'panel_password':password,'timezone':'Asia/Tehran',
                        'daily_report_hour':9,'state_path':'/var/lib/tunnelmgr/telegram.sqlite3'}
                if token:config['bot_token']=token
                config['admins']=admins
                config.setdefault('viewers',[])
                path.parent.mkdir(mode=0o750,parents=True,exist_ok=True)
                tmp=path.with_suffix('.tmp');tmp.write_text(json.dumps(config,ensure_ascii=False,indent=2)+'\n')
                os.chown(tmp,0,pwd.getpwnam('tunnelmgr').pw_gid);tmp.chmod(0o640);os.replace(tmp,path)
                unit=Path('/etc/systemd/system/avatun-telegram.service')
                if unit.is_file():
                    enabled=subprocess.run(['/usr/bin/systemctl','is-enabled','--quiet','avatun-telegram.service']).returncode==0
                    if not enabled:
                        subprocess.run(['/usr/bin/systemctl','enable','avatun-telegram.service'],check=True,capture_output=True,text=True,timeout=10)
                    subprocess.run(['/usr/bin/systemctl','restart','--no-block','avatun-telegram.service'],check=True,capture_output=True,text=True,timeout=10)
                return send(c,{'ok':True,'configured':bool(config.get('bot_token')),
                    'admin_ids':admins,'restarting':unit.is_file(),'restart_requested_at':time.time()})
            raise ValueError('invalid Telegram config action')
        if op in ('start','stop','restart','health'):
            p=invoke([op,ident]);return send(c,{'ok':p.returncode==0,'output':(p.stdout+p.stderr)[-8000:]})
        if op=='delete':
            secret_kind=req.get('delete_secret_kind')
            if secret_kind is not None and secret_kind not in ('token','psk'):raise ValueError('invalid managed Backhaul secret kind')
            return send(c,delete_backhaul(ident,secret_kind))
        if op=='reconcile-backhaul':
            p=invoke(['reconcile',ident],timeout=45)
            if p.returncode:raise RuntimeError((p.stdout+p.stderr)[-1500:])
            return send(c,{'ok':True})
        if op=='status':
            p=invoke(['status',ident],10)
            if p.returncode:return send(c,{'error':p.stderr[-2000:]})
            return send(c,{'status':json.loads(p.stdout)[0]})
        if op=='logs':
            p=subprocess.run(['/usr/bin/journalctl','--no-pager','-u',f'backhaul-{ident}.service','-n','100','-o','cat'],text=True,capture_output=True,timeout=10)
            return send(c,{'logs':p.stdout[-12000:]})
        return send(c,{'error':'operation not allowed'})
    except Exception as e:
        try:send(c,{'error':str(e)[:500]})
        except OSError:pass
    finally:c.close()
def main():
    os.makedirs('/run/tunnelmgr',mode=0o750,exist_ok=True)
    try:os.unlink(SOCKET)
    except FileNotFoundError:pass
    s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.bind(SOCKET);os.chown(SOCKET,0,pwd.getpwnam('tunnelmgr').pw_gid);os.chmod(SOCKET,0o660);s.listen(32)
    from mesh_wg_profile import peer_route_recovery_loop
    recovery_stop=threading.Event()
    recovery=threading.Thread(target=peer_route_recovery_loop,
        kwargs={'wait':recovery_stop.wait,'report':lambda line:print(line,file=sys.stderr,flush=True)},
        name='mesh-peer-route-recovery',daemon=True)
    recovery.start()
    try:
        while True:
            c,_=s.accept();handle(c)
    finally:
        recovery_stop.set()
if __name__=='__main__':main()
