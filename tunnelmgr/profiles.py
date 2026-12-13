"""Admin profile operations for the restricted local helper."""
import ipaddress
import json
import os
import re
import sys
from pathlib import Path
import subprocess
import tempfile
import time

import ike_runtime
from network import (apply, iface, openvpn_common_name, openvpn_material, private,
                     verify_tunnel_link, remove_managed_link)
from topology import mesh_plan
from mesh_bgp import render_bird_config
from mesh_ipsec import render_mesh_ipsec_profile
from mesh_runtime import mesh_bgp_status, mesh_ipsec_status, prepare_ipsec_xfrm
from mesh_systemd import routes_unit_dropin

from mesh_wg_route_manager import PROFILE_IDS as STATIC_MESH_IDS, PROFILE_KINDS as STATIC_MESH_KINDS

NETWORK_KINDS=('gre','ipip','gretap','geneve','vxlan','sit-6to4','sit-isatap','erspan','gre-fou','ipip-fou','sit-fou','l2tpv3','ipsec-ikev2','ipsec-esp-udp','esp','wireguard','openvpn','openconnect','routes','ipsec-xfrm','mesh-bgp','mesh-wireguard')+tuple(sorted(STATIC_MESH_KINDS))
IPSEC_XFRM_RESTART_TIMEOUT=240

_NATIVE_IPIP_KINDS={'ipip','ipip-fou'}
_NATIVE_STOP_GUARDS=Path('/run/tunnelmgr-netstate/native-stop-guards')
_NATIVE_STOP_ERROR='AVAMESH_NATIVE_STOP_UNCONFIRMED'


def _native_stop_error(unit):
    return RuntimeError(f'{_NATIVE_STOP_ERROR}: {unit}: توقف تونل در کرنل تأیید نشد؛ '
                        'پروفایل حفظ شد. قبل از تلاش دوباره وضعیت نود را بررسی کنید.')


def _native_unit_state(unit):
    try:
        result=subprocess.run(['systemctl','show',unit,'-p','ActiveState','-p','SubState',
                               '-p','Result','-p','ControlPID','-p','MainPID'],
                              capture_output=True,text=True,timeout=8,check=True)
    except (OSError,subprocess.SubprocessError) as error:
        raise _native_stop_error(unit) from error
    state=dict(line.split('=',1) for line in result.stdout.splitlines() if '=' in line)
    if not {'ActiveState','SubState','Result','ControlPID','MainPID'} <= state.keys():
        raise _native_stop_error(unit)
    return state


def _check_native_ipip_guard(unit, marker):
    if marker.is_symlink() or marker.exists():
        raise _native_stop_error(unit)
    state=_native_unit_state(unit)
    if (state['ActiveState']=='deactivating' or state['Result']=='timeout'
            or state['ControlPID']!='0'
            or (state['ActiveState'] in ('inactive','failed') and state['MainPID']!='0')):
        raise _native_stop_error(unit)


def _stop_native_ipip(unit, marker, old):
    # The boot-scoped guard is written BEFORE asking systemd to stop. If this
    # RPC times out or is killed, do not infer completion from a missing
    # sysfs entry: unregister_netdevice can still be waiting on references.
    try:
        marker.touch(mode=0o600,exist_ok=False)
    except OSError as error:
        raise _native_stop_error(unit) from error
    try:
        subprocess.run(['systemctl','stop',unit],capture_output=True,text=True,timeout=45,check=True)
        state=_native_unit_state(unit)
        if (state['ActiveState'],state['SubState'],state['Result'],state['ControlPID'],state['MainPID']) != (
                'inactive','dead','success','0','0'):
            raise _native_stop_error(unit)
        # If an inactive oneshot skipped ExecStop, retain the orphan and its
        # configuration rather than running an unbounded 'ip link del' from
        # the privileged broker. A missing link alone is not a stop receipt.
        if (Path('/sys/class/net') / old['interface']).exists():
            raise _native_stop_error(unit)
    except (OSError,ValueError,RuntimeError,subprocess.SubprocessError) as error:
        raise _native_stop_error(unit) from error
    marker.unlink()


def ensure_kernel_modules(cfg):
    kind=cfg.get('kind')
    modules={
        'wireguard':('wireguard',),'mesh-wireguard':('wireguard',),'openvpn':('tun',),'openconnect':('tun',),
        'gre':('ip_gre',),'gretap':('ip_gre',),'gre-fou':('fou','ip_gre'),
        'ipip':('ipip',),'ipip-fou':('fou','ipip'),
        'geneve':('geneve',),'vxlan':('vxlan',),
        'sit-6to4':('sit',),'sit-isatap':('sit',),'sit-fou':('fou','sit'),
        'l2tpv3':('l2tp_core','l2tp_eth','l2tp_ip'),
        'ipsec-ikev2':('xfrm_user','esp4','esp6','xfrm4_tunnel','xfrm6_tunnel'),
        'ipsec-xfrm':('xfrm_interface','xfrm_user','esp4','esp6','xfrm4_tunnel','xfrm6_tunnel'),
        'ipsec-esp-udp':('xfrm_user','esp4','esp6','xfrm4_tunnel','xfrm6_tunnel'),
        'esp':('xfrm_user','esp4','esp6','xfrm4_tunnel','xfrm6_tunnel'),
    }.get(kind,())
    if kind=='ipsec-ikev2' and 'ike_udp_port' in cfg:modules+=('xfrm_interface',)
    for module in modules:
        result=subprocess.run(['/usr/sbin/modprobe',module],capture_output=True,text=True,timeout=15)
        if result.returncode:
            detail=result.stderr.strip() or result.stdout.strip() or 'module is unavailable for the running kernel'
            raise RuntimeError(f'Cannot load kernel module {module} required by {kind}: {detail}')

def routed_mesh_firewall(cfg, profile_id, enable):
    ufw='/usr/sbin/ufw'
    manages_profile=(cfg.get('kind') in ('wireguard','ipsec-xfrm') and profile_id.startswith('rmesh-')) or (cfg.get('kind')=='routes' and profile_id=='rmesh-routes')
    if not manages_profile or not Path(ufw).is_file():return
    try:
        service=subprocess.run(['/usr/bin/systemctl','is-active','--quiet','ufw.service'],capture_output=True,timeout=2)
    except (OSError,subprocess.TimeoutExpired):return
    if service.returncode:return
    try:status=subprocess.run([ufw,'status'],capture_output=True,text=True,timeout=10)
    except (OSError,subprocess.TimeoutExpired) as error:
        print(f'routed Mesh firewall skipped: {error}',file=sys.stderr,flush=True)
        return
    if status.returncode or not status.stdout.startswith('Status: active'):return
    rules=[]
    if cfg.get('kind')=='wireguard' and profile_id.startswith('rmesh-'):
        peer=ipaddress.IPv4Address(cfg['outer_peer']);port=int(cfg['listen_port'])
        rules.append((['allow','in','proto','udp','from',str(peer),'to','any','port',str(port)],False))
    elif cfg.get('kind')=='ipsec-xfrm' and profile_id.startswith('rmesh-'):
        peer=ipaddress.IPv4Address(cfg['remote_underlay'])
        for port in (500,4500):
            rules.append((['allow','in','proto','udp','from',str(peer),'to','any','port',str(port)],False))
        peer_inner=ipaddress.IPv4Interface(cfg['inner_peer']).ip
        incoming=iface(cfg['interface'])
        rules.append((['allow','in','on',incoming,'proto','tcp','from',str(peer_inner),'to','any','port','179'],False))
        for port in (3784,4784):
            rules.append((['allow','in','on',incoming,'proto','udp','from',str(peer_inner),'to','any','port',str(port)],False))
    elif cfg.get('kind')=='routes' and profile_id=='rmesh-routes':
        mesh_pool=str(ipaddress.IPv4Network(cfg['mesh_pool'],strict=True))
        interfaces=[]
        for dependency in cfg.get('requires',[]):
            saved=Path('/etc/tunnelmgr/network')/(dependency+'.json')
            if saved.is_file():
                interface=json.loads(saved.read_text()).get('interface')
                if interface and interface not in interfaces:interfaces.append(iface(interface))
        # The link configs may already be gone while route-profile cleanup is
        # still pending. These state files are created only when Mesh disabled
        # rp_filter on the corresponding link interface.
        for state in Path('/run/tunnelmgr-netstate/mesh-rp-filter').glob('*.state'):
            interface=iface(state.stem)
            if interface not in interfaces:interfaces.append(interface)
        for incoming in interfaces:
            rules.append((['allow','in','on',incoming,'from',mesh_pool],False))
            for outgoing in interfaces:
                if incoming!=outgoing:rules.append((['route','allow','in','on',incoming,'out','on',outgoing,'from',mesh_pool,'to',mesh_pool],True))
    applied=[]
    for command,_is_route in rules:
        full=[ufw] if enable else [ufw,'--force','delete']
        full+=command+['comment','tunnelmgr-rmesh']
        result=subprocess.run(full,capture_output=True,text=True,timeout=15)
        if result.returncode and enable:
            for prior in reversed(applied):
                subprocess.run([ufw,'--force','delete',*prior,'comment','tunnelmgr-rmesh'],capture_output=True,text=True,timeout=15)
            raise RuntimeError((result.stderr or result.stdout).strip() or 'Could not add routed mesh firewall rule')
        if enable:applied.append(command)


def validate(group, cfg):
    if group == 'mesh':
        if set(cfg) - {'nodes','endpoints','topology','direction','hub','pool'}:
            raise ValueError('Unexpected mesh property')
        private(ipaddress.IPv4Network(cfg['pool']))
        plan = mesh_plan(**cfg)
        if not plan['ready_to_configure'] or set(cfg['nodes']) != set(cfg['endpoints']):
            raise ValueError('Every node needs a reachable SSH endpoint')
        return
    kind=cfg.get('kind')
    if kind=='mesh-wireguard':
        from mesh_wg_profile import validate as validate_mesh_wireguard
        validate_mesh_wireguard(cfg)
        return
    if kind=='ipsec-xfrm':
        allowed={'kind','local_node','remote_node','connection_name','child_name','interface','if_id','local_underlay','remote_underlay','inner_local','inner_peer','psk','swanctl_conf','active','initiator','force_udp_encapsulation'}
        if set(cfg)-allowed or allowed-{'initiator','force_udp_encapsulation'}-set(cfg):raise ValueError('Invalid route-based Mesh IPsec profile properties')
        if type(cfg['active']) is not bool:raise ValueError('Mesh IPsec active flag must be boolean')
        if 'initiator' in cfg and type(cfg['initiator']) is not bool:raise ValueError('Mesh IPsec initiator flag must be boolean')
        if 'force_udp_encapsulation' in cfg and type(cfg['force_udp_encapsulation']) is not bool:raise ValueError('Mesh IPsec UDP encapsulation flag must be boolean')
        rendered=render_mesh_ipsec_profile(local_node=cfg['local_node'],remote_node=cfg['remote_node'],
            local_underlay=cfg['local_underlay'],remote_underlay=cfg['remote_underlay'],
            local_inner=cfg['inner_local'],remote_inner=cfg['inner_peer'],
            if_id=cfg['if_id'],psk=cfg['psk'],
            force_udp_encapsulation=cfg.get('force_udp_encapsulation',True))
        if (rendered.interface_name!=cfg['interface'] or rendered.connection_name!=cfg['connection_name']
                or rendered.child_name!=cfg['child_name'] or rendered.swanctl_conf!=cfg['swanctl_conf']):
            raise ValueError('Mesh IPsec profile does not match its validated XFRM configuration')
        return
    if kind=='mesh-bgp':
        allowed={'kind','mesh_ip','mesh_pool','asn','router_id','peers','bird_conf'}
        if set(cfg)!=allowed:raise ValueError('Invalid Mesh BGP profile properties')
        pool=ipaddress.IPv4Network(cfg['mesh_pool'],strict=True);private(pool)
        mesh_ip=ipaddress.IPv4Address(cfg['mesh_ip'])
        if mesh_ip not in pool:raise ValueError('Mesh IP must be within mesh_pool')
        rendered=render_bird_config(cfg['asn'],cfg['router_id'],[str(pool)],cfg['peers'])
        if rendered!=cfg['bird_conf']:raise ValueError('Mesh BGP configuration does not match the validated peer plan')
        return
    if kind=='routes':
        if set(cfg)-{'kind','mesh_ip','mesh_pool','routes','requires','fallback_metric'}:raise ValueError('Unexpected routed mesh property')
        try:
            mesh_ip=ipaddress.IPv4Address(cfg.get('mesh_ip'))
            mesh_pool=ipaddress.IPv4Network(cfg.get('mesh_pool'),strict=True)
        except (ipaddress.AddressValueError,ipaddress.NetmaskValueError,TypeError) as exc:
            raise ValueError('invalid routed mesh address pool') from exc
        private(ipaddress.IPv4Network(f'{mesh_ip}/32'))
        private(mesh_pool)
        if mesh_ip not in mesh_pool:raise ValueError('mesh IP must be inside mesh_pool')
        metric=cfg.get('fallback_metric',256)
        if not isinstance(metric,int) or isinstance(metric,bool) or not 1<=metric<=4096:
            raise ValueError('fallback_metric must be an integer from 1 to 4096')
        rows=cfg.get('routes')
        if not isinstance(rows,list) or len(rows)>4096:raise ValueError('routes must be a list of at most 4096 entries')
        seen=set()
        for row in rows:
            if not isinstance(row,dict) or set(row)-{'prefix','nexthops'}:raise ValueError('invalid route row')
            try:prefix=ipaddress.IPv4Network(row.get('prefix'),strict=True)
            except (ipaddress.AddressValueError,ipaddress.NetmaskValueError,TypeError) as exc:raise ValueError('invalid route prefix') from exc
            private(prefix)
            if prefix in seen:raise ValueError('route prefixes must be unique')
            seen.add(prefix)
            hops=row.get('nexthops')
            if not isinstance(hops,list) or not 1<=len(hops)<=16:raise ValueError('each route needs 1..16 next hops')
            for hop in hops:
                if not isinstance(hop,dict) or set(hop)-{'via','interface'}:raise ValueError('invalid route next hop')
                try:gateway=ipaddress.IPv4Address(hop.get('via'))
                except (ipaddress.AddressValueError,TypeError) as exc:raise ValueError('invalid route next-hop address') from exc
                private(ipaddress.IPv4Network(f'{gateway}/32'))
                iface(hop.get('interface'))
        requires=cfg.get('requires',[])
        if not isinstance(requires,list) or len(requires)>512 or any(not isinstance(x,str) or not re.fullmatch(r'rmesh-[a-z0-9][a-z0-9_-]{0,42}',x) for x in requires):
            raise ValueError('requires must list managed routed-mesh profiles')
        if len(requires)!=len(set(requires)):raise ValueError('required profiles must be unique')
        return
    if kind not in ('gre','gretap','geneve','vxlan','ipip','sit-6to4','sit-isatap','erspan','gre-fou','ipip-fou','sit-fou','l2tpv3','ipsec-ikev2','ipsec-esp-udp','esp','wireguard','openvpn','openconnect'):
        raise ValueError('Unsupported tunnel type')
    iface(cfg['interface'])
    if kind in ('gre','ipip','gretap','gre-fou','ipip-fou','l2tpv3','sit-fou') and any(not cfg.get(key) for key in ('inner_local','inner_peer')):
        if kind=='sit-fou':raise ValueError('SIT FoU به دو آدرس داخلی IPv6 نیاز دارد؛ دو آدرس متفاوت با یک پیشوند وارد کن.')
        raise ValueError('این نوع تونل به IP داخلی هر دو سمت نیاز دارد؛ برای نمونه 10.250.0.1/30 و 10.250.0.2/30 را وارد کن.')
    if kind=='openvpn':
        if cfg.get('role') not in ('server','client'):raise ValueError('OpenVPN role must be server or client')
        local=ipaddress.IPv4Interface(cfg['inner_local']);peer=ipaddress.IPv4Interface(cfg['inner_peer'])
        private(local.network)
        if local.network!=peer.network or local.ip==peer.ip:raise ValueError('OpenVPN peer addresses must be distinct hosts in one private subnet')
        ipaddress.IPv4Address(cfg['outer_local']);ipaddress.IPv4Address(cfg['outer_peer'])
        if not 1<=int(cfg.get('port',0))<=65535:raise ValueError('OpenVPN UDP port must be 1..65535')
        openvpn_material(cfg)
        for field in ('common_name','peer_common_name'):
            openvpn_common_name(cfg.get(field))
    elif kind=='openconnect':
        if cfg.get('role') not in ('server','client'):raise ValueError('OpenConnect role must be server or client')
        local=ipaddress.IPv4Interface(cfg['inner_local']);peer=ipaddress.IPv4Interface(cfg['inner_peer'])
        if local.network!=peer.network or local.ip==peer.ip or local.network.prefixlen not in (30,31):
            raise ValueError('OpenConnect requires the two distinct addresses of one /30 or /31 subnet')
        hosts={local.network.network_address,local.network.broadcast_address} if local.network.prefixlen==31 else {local.network.network_address+1,local.network.network_address+2}
        if {local.ip,peer.ip}!=hosts:raise ValueError('OpenConnect addresses must be the two point-to-point hosts of the pool')
        if not local.network.network_address.is_private:raise ValueError('OpenConnect pool must be private')
        ipaddress.IPv4Address(cfg['outer_local']);ipaddress.IPv4Address(cfg['outer_peer'])
        if not 1<=int(cfg.get('port',0))<=65535:raise ValueError('OpenConnect TCP/UDP port must be 1..65535')
        for field,marker in (('ca_cert','BEGIN CERTIFICATE'),('cert','BEGIN CERTIFICATE'),('private_key_pem','PRIVATE KEY')):
            if marker not in cfg.get(field,''):raise ValueError('OpenConnect certificate material is incomplete')
        for field in ('common_name','peer_common_name'):
            if not re.fullmatch(r'[A-Za-z0-9_.-]{1,64}',cfg.get(field,'')):raise ValueError('invalid OpenConnect certificate name')
    elif kind=='wireguard':
        import base64
        for field in ('private_key','peer_public_key'):
            try:
                key=base64.b64decode(cfg.get(field,''),validate=True)
            except Exception as exc:raise ValueError('WireGuard keys must be base64-encoded 32-byte values') from exc
            if len(key)!=32:raise ValueError('WireGuard keys must be base64-encoded 32-byte values')
        local=ipaddress.ip_interface(cfg['inner_local']);peer=ipaddress.ip_interface(cfg['inner_peer'])
        if local.version!=peer.version or local.ip==peer.ip:raise ValueError('WireGuard peer addresses must be distinct and use the same IP version')
        allowed_ips=cfg.get('allowed_ips',[])
        if not isinstance(allowed_ips,list) or len(allowed_ips)>64:raise ValueError('WireGuard allowed_ips must be a list of at most 64 networks')
        for value in allowed_ips:
            network=ipaddress.ip_network(value,strict=True)
            if network.version!=peer.version:raise ValueError('WireGuard allowed IP networks must match the peer IP version')
            private(network)
        if not 1<=int(cfg.get('listen_port',0))<=65535 or not 1<=int(cfg.get('endpoint_port',0))<=65535:raise ValueError('WireGuard UDP ports must be 1..65535')
        ipaddress.ip_address(cfg['outer_peer'])
        if cfg.get('preshared_key'):
            try:
                if len(base64.b64decode(cfg['preshared_key'],validate=True))!=32:raise ValueError()
            except Exception as exc:raise ValueError('WireGuard preshared key must be a base64-encoded 32-byte value') from exc
        if not 0<=int(cfg.get('keepalive',25))<=65535:raise ValueError('WireGuard keepalive must be 0..65535')
    elif kind=='esp':
        a,b=[ipaddress.IPv4Address(cfg[k]) for k in ('outer_local','outer_peer')]
        local,peer=[ipaddress.IPv4Interface(cfg[k]) for k in ('inner_local','inner_peer')]
        if a==b or local.ip==peer.ip:raise ValueError('ESP outer and inner endpoint pairs must differ')
        for k in ('spi','peer_spi'):
            if not 256<=int(cfg[k])<=4294967295:raise ValueError('ESP SPI must be 256..4294967295')
        if int(cfg['spi'])==int(cfg['peer_spi']):raise ValueError('ESP peer SPIs must differ')
        for k in ('enc_key','auth_key','peer_enc_key','peer_auth_key'):
            if not re.fullmatch(r'[0-9a-fA-F]{64}',cfg.get(k,'')):raise ValueError('ESP AES-256 and HMAC-SHA256 keys must each be 64 hex characters')
    elif kind in ('ipsec-ikev2','ipsec-esp-udp'):
        if 'ike_udp_port' in cfg:ike_runtime.validate(cfg)
        if cfg.get('role') not in ('server','client'):raise ValueError('Select server or client role')
        a,b=[ipaddress.IPv4Address(cfg[k]) for k in ('outer_local','outer_peer')]
        if a==b or len(cfg.get('psk',''))<16:raise ValueError('IPsec requires distinct outer IPs and a PSK of at least 16 characters')
        local,peer=[ipaddress.IPv4Interface(cfg[k]) for k in ('inner_local','inner_peer')]
        if local.ip==peer.ip:raise ValueError('IPsec inner addresses must differ')
        if not re.fullmatch(r'[A-Za-z0-9_.@+-]{1,128}',cfg.get('local_id',str(a))) or not re.fullmatch(r'[A-Za-z0-9_.@+-]{1,128}',cfg.get('remote_id',str(b))):raise ValueError('Invalid IKE identity')
    elif kind=='l2tpv3':
        for k in ('tunnel_id','peer_tunnel_id','session_id','peer_session_id'):
            if not 1<=int(cfg[k])<=4294967295:raise ValueError('L2TP identifiers must be 1..4294967295')
        if cfg['tunnel_id']==cfg['peer_tunnel_id'] or cfg['session_id']==cfg['peer_session_id']:raise ValueError('Peer and local identifiers must differ')
        if cfg.get('encap','udp') not in ('udp','ip'):raise ValueError('L2TPv3 encapsulation must be udp or ip')
        if cfg.get('encap','udp')=='udp' and any(not 1<=int(cfg[k])<=65535 for k in ('udp_sport','udp_dport')):raise ValueError('UDP ports must be 1..65535')
        local=ipaddress.IPv4Interface(cfg['inner_local']);private(local.network)
        a,b=[ipaddress.IPv4Address(cfg[k]) for k in ('outer_local','outer_peer')]
        if a==b:raise ValueError('Outer addresses must differ')
    elif kind in ('sit-6to4','sit-isatap'):
        outer_local,outer_peer=[ipaddress.IPv4Address(cfg[key]) for key in ('outer_local','outer_peer')]
        if outer_local==outer_peer:raise ValueError('SIT tunnel outer endpoints must differ')
        if kind=='sit-isatap':
            try:local,peer=[ipaddress.IPv6Interface(cfg[key]) for key in ('inner_local','inner_peer')]
            except KeyError as error:raise ValueError('SIT-ISATAP requires an IPv6 inner address for each peer') from error
            if local.ip==peer.ip or local.network!=peer.network:
                raise ValueError('SIT-ISATAP peers need distinct IPv6 addresses in one prefix')
    elif kind=='sit-fou':
        a,b=[ipaddress.IPv4Address(cfg[k]) for k in ('outer_local','outer_peer')]
        local,peer=[ipaddress.IPv6Interface(cfg[k]) for k in ('inner_local','inner_peer')]
        if a==b or local.ip==peer.ip or local.network!=peer.network:raise ValueError('SIT FoU requires distinct outer endpoints and peer IPv6 addresses in one prefix')
    else:
        a,b=[ipaddress.IPv4Address(cfg[k]) for k in ('outer_local','outer_peer')]
        if a==b:raise ValueError('Outer addresses must differ')
        if kind in ('gre','ipip','gretap','gre-fou','ipip-fou','l2tpv3'):
            local,peer=[ipaddress.IPv4Interface(cfg[k]) for k in ('inner_local','inner_peer')]
            private(local.network)
            if local.network.prefixlen!=30 or local.network!=peer.network or {local.ip,peer.ip}!=set(local.network.hosts()):raise ValueError('Use both host addresses of one private /30')
        if kind in ('geneve','vxlan'):
            if not 1<=int(cfg['vni'])<=16777215:raise ValueError('VNI must be 1..16777215')
            default_port=4789 if kind=='vxlan' else 6081
            if not 1<=int(cfg.get('port',default_port))<=65535:raise ValueError('UDP destination port must be 1..65535')
            if bool(cfg.get('inner_local')) != bool(cfg.get('inner_peer')):raise ValueError('Both inner VXLAN/Geneve addresses are required together')
            if cfg.get('inner_local'):
                local,peer=[ipaddress.IPv4Interface(cfg[key]) for key in ('inner_local','inner_peer')]
                private(local.network)
                if local.network.prefixlen!=30 or local.network!=peer.network or {local.ip,peer.ip}!=set(local.network.hosts()):
                    raise ValueError('Use both host addresses of one private /30 for the VXLAN/Geneve overlay')
        if kind=='erspan' and (int(cfg['erspan_index'])<1 or not 0<=int(cfg['erspan_key'])<=4294967295):raise ValueError('ERSPAN index and key are invalid')
        if kind=='erspan' and cfg.get('mirror_interface'):iface(cfg['mirror_interface'])
        if kind in ('gre','gretap','gre-fou') and cfg.get('key') and not 0<=int(cfg['key'])<=4294967295:raise ValueError('GRE key must be a 32-bit value')
        if kind.endswith('-fou') and not 1<=int(cfg['fou_port'])<=65535:raise ValueError('FoU port must be 1..65535')
    if not 576<=int(cfg['mtu'])<=9000:raise ValueError('MTU must be 576..9000')


def manage(req, ident):
    group = req['group']
    if group not in ('mesh','network'):
        raise ValueError('Unknown profile type')
    directory = Path('/etc/tunnelmgr') / group
    path = directory / (ident+'.json')
    action = req['action']
    if action == 'list':
        return {'items': sorted(p.stem for p in directory.glob('*.json') if group=='mesh' or json.loads(p.read_text()).get('kind') in NETWORK_KINDS)}
    if group=='network' and action in ('mesh-legacy-routing-pause','mesh-legacy-routing-restore'):
        if ident!='rmesh-routes':
            raise ValueError('Only the dedicated legacy Mesh routing may be paused')
        from mesh_wg_legacy_switch import pause,restore
        return (pause if action=='mesh-legacy-routing-pause' else restore)(directory)
    if group=='network' and action=='mesh-legacy-address-attest':
        if ident!='rmesh-routes':
            raise ValueError('Only the managed Mesh routes may attest a legacy address')
        from mesh_wg_route_manager import attest_legacy_address
        return attest_legacy_address(directory)
    if group=='network' and action in ('mesh-wg-boot-arm','mesh-wg-boot-disarm'):
        from mesh_wg_cold_boot import rpc
        return rpc(directory,req,ident)
    if group=='network' and ident in STATIC_MESH_IDS:
        from mesh_wg_route_manager import manage as manage_static_mesh_routes
        return manage_static_mesh_routes(req,ident,path)
    cfg=req.get('config')
    if isinstance(cfg,dict) and cfg.get('kind') in STATIC_MESH_KINDS:
        raise ValueError('Static Mesh route profiles require a reserved name')
    old = json.loads(path.read_text()) if path.exists() else None
    if old and group=='network' and old.get('kind') not in NETWORK_KINDS:
        raise ValueError('Reserved network profile')
    if (group=='network' and old and action in ('prepare','start','stop','restart','delete')
            and old.get('kind') in ('ipsec-xfrm','ipsec-ikev2','ipsec-esp-udp')
            and 'ike_udp_port' not in old):
        ike_runtime.require_system_ike()
    if group=='network' and action=='status' and old and old.get('kind')=='ipsec-xfrm':
        try:
            ike_runtime.require_system_ike()
        except RuntimeError:
            # The imported record can still say active after an interrupted
            # rollback. On external-IPsec hosts, report inactive only when
            # systemd, config and the kernel all prove it, without swanctl.
            from mesh_wg_migration import is_cold
            if is_cold(ident,old):
                status={'child_sa_installed':False,'legacy_cold':True}
                return {'ok':True,'output':'ActiveState=inactive\nMESH_IPSEC_STATUS='+
                        json.dumps(status,separators=(',',':'))}
            raise
    if action=='prepare':
        if group!='network' or not old or old.get('kind')!='ipsec-xfrm':
            raise ValueError('Only an existing Mesh IPsec profile can be prepared')
        validate(group,old)
        prepare_ipsec_xfrm(old,ident)
        return {'ok':True,'output':'Mesh IPsec config loaded; initiation is deferred until both peers are prepared.'}
    if group=='network' and action=='ike-capability':return ike_runtime.capability()
    if group=='network' and action=='ike-verify' and old:return ike_runtime.verify(old,ident)
    if group=='network' and action=='mesh-l2tp-proof':
        from mesh_wg_underlay import _ip, kernel_l2tp_session
        if set(req)!={'op','group','id','action','interface','source','endpoint'} or (
                not old or old.get('kind')!='l2tpv3' or old.get('interface')!=req['interface']):
            raise ValueError('Not a matching managed L2TPv3 profile')
        validate(group,old)
        endpoints=tuple(str(ipaddress.IPv4Interface(old[k]).ip) for k in ('inner_local','inner_peer'))
        if (_ip(req['source']),_ip(req['endpoint']))!=endpoints:
            raise ValueError('L2TPv3 endpoints do not match the saved profile')
        result=subprocess.run(['/usr/sbin/ip','-json','l2tp','show','session'],
                              capture_output=True,text=True,timeout=8)
        return {'ok':result.returncode==0 and kernel_l2tp_session(
                json.loads(result.stdout),req['interface'],old) }
    if action=='read' and old is not None:
        return {'config':old}
    if action=='mesh-legacy-cold-retire' and group=='network':
        from mesh_wg_retirement import retire
        return retire(path,ident,req.get('previous'))
    if action=='mesh-legacy-cold-check' and group=='network':
        from mesh_wg_profile import require_lab_opt_in
        from mesh_wg_migration import is_cold
        require_lab_opt_in()
        return {'ok':True,'cold':is_cold(ident,old)}
    unit = f'tunnelmgr-{group}@{ident}.service'
    ipip_guard=None
    if (group=='network' and re.fullmatch(r'native-[a-z0-9][a-z0-9_-]{0,40}',ident)
            and any(isinstance(c,dict) and c.get('kind') in _NATIVE_IPIP_KINDS for c in (old,cfg))):
        # Key the boot-scoped guard by device, not profile name: a rename
        # must not recreate an interface that is still unregistering.
        markers=tuple(dict.fromkeys(_NATIVE_STOP_GUARDS/iface(c['interface'])
                       for c in (old,cfg) if isinstance(c,dict) and c.get('kind') in _NATIVE_IPIP_KINDS))
        ipip_guard=markers[0]
        if action in ('validate','create','update','start','stop','restart','delete'):
            for marker in markers:_check_native_ipip_guard(unit,marker)
    if (group=='network' and action in ('validate','create','update')
            and isinstance(req.get('config'),dict) and req['config'].get('kind')=='ipsec-xfrm'):
        # Refuse the legacy Mesh backend before any profile writes on an MMD
        # host. The private runtime for base IKEv2 is not a Mesh backend.
        ike_runtime.require_system_ike()
    if (group=='network' and action in ('validate','create','update')
            and isinstance(req.get('config'),dict) and req['config'].get('kind')=='mesh-wireguard'):
        from mesh_wg_profile import require_lab_opt_in, validate as validate_mesh_wireguard
        require_lab_opt_in()
        validate_mesh_wireguard(req['config'],ident)
    if action=='validate' and group=='network':
        cfg=req['config'];validate(group,cfg)
        if cfg.get('kind') not in ('routes','mesh-bgp','mesh-wireguard','ipsec-xfrm','ipsec-ikev2','ipsec-esp-udp','esp','sit-6to4','sit-isatap'):
            device=Path('/sys/class/net')/cfg['interface']
            if device.exists():
                if not old or old.get('interface')!=cfg['interface']:raise ValueError('The requested tunnel interface is already in use')
                verify_tunnel_link(cfg['interface'],cfg['kind'])
        return {'ok':True}
    if action in ('create','update'):
        cfg = req['config']
        validate(group,cfg)
        if action=='create' and old is not None:raise ValueError('Profile already exists')
        if action=='update' and (old is None or req.get('previous') != old):raise ValueError('Reload the profile before editing')
        if group=='network' and cfg.get('kind') in ('openvpn','openconnect'):
            device=Path('/sys/class/net')/cfg['interface']
            if device.exists():
                if cfg['interface']=='lo' or (device/'device').exists():
                    raise ValueError('OpenVPN/OpenConnect requires an unused virtual TUN interface, not a physical or loopback interface')
                verify_tunnel_link(cfg['interface'],cfg['kind'])
                if action=='create' or old.get('interface')!=cfg['interface']:
                    raise ValueError('The requested VPN interface is already in use; choose an unused TUN interface')
        state=subprocess.check_output(['systemctl','show','-p','ActiveState','--value',unit],text=True).strip()
        if (action=='update' and state=='active' and old.get('kind')=='mesh-bgp'
                and cfg.get('kind')=='mesh-bgp'):
            with tempfile.NamedTemporaryFile('w',dir=directory,delete=False) as f:
                try:
                    json.dump(cfg,f);f.flush();os.fsync(f.fileno());os.replace(f.name,path)
                finally:Path(f.name).unlink(missing_ok=True)
            try:apply(cfg,True,ident)
            except Exception:
                with tempfile.NamedTemporaryFile('w',dir=directory,delete=False) as f:
                    try:json.dump(old,f);f.flush();os.fsync(f.fileno());os.replace(f.name,path)
                    finally:Path(f.name).unlink(missing_ok=True)
                try:apply(old,True,ident)
                except Exception as rollback_error:raise RuntimeError(f'Mesh BGP update failed and rollback needs attention: {rollback_error}')
                raise
            return {'ok':True,'output':'BIRD Mesh config reloaded without stopping the routing daemon.'}
        if state not in ('inactive','failed'):raise ValueError('Stop the service or wait for deployment before editing')
        with tempfile.NamedTemporaryFile('w',dir=directory,delete=False) as f:
            try:
                json.dump(cfg,f); f.flush(); os.fsync(f.fileno()); os.replace(f.name,path)
            finally:
                Path(f.name).unlink(missing_ok=True)
        dropdir=Path('/etc/systemd/system')/(unit+'.d')
        if group=='network' and cfg.get('kind')=='routes' and cfg.get('requires'):
            dropdir.mkdir(mode=0o755,parents=True,exist_ok=True)
            # A failed/restarting edge must not stop the node's remaining Mesh routes.
            content=routes_unit_dropin(cfg['requires'])
            with tempfile.NamedTemporaryFile('w',dir=dropdir,delete=False) as f:
                try:f.write(content);f.flush();os.fsync(f.fileno());os.replace(f.name,dropdir/'mesh.conf')
                finally:Path(f.name).unlink(missing_ok=True)
        else:
            (dropdir/'mesh.conf').unlink(missing_ok=True)
            if dropdir.is_dir() and not any(dropdir.iterdir()):dropdir.rmdir()
        subprocess.run(['systemctl','daemon-reload'],check=True,capture_output=True,text=True,timeout=15)
        return {'ok':True}
    if old and group=='network' and action in ('start','stop','restart','status'):
        if ipip_guard is not None and action in ('stop','restart'):
            if action=='restart':ensure_kernel_modules(old)
            _stop_native_ipip(unit,ipip_guard,old)
            verb='disable' if action=='stop' else 'start'
            result=subprocess.run(['systemctl',verb,unit],capture_output=True,text=True,timeout=30)
            if result.returncode:
                raise RuntimeError(result.stderr.strip() or f'systemctl {verb} failed')
            return {'ok':True,'output':result.stdout.strip()}
        if action in ('start','restart'):ensure_kernel_modules(old)
        if action=='start':
            routed_mesh_firewall(old,ident,True)
            state=subprocess.run(['/usr/bin/systemctl','show','-p','ActiveState','--value',unit],capture_output=True,text=True,timeout=8).stdout.strip()
            if old.get('kind')=='ipsec-xfrm' and state=='active':
                # A oneshot unit may remain active after strongSwan has lost its
                # CHILD_SA. systemctl start would then be a no-op, so reconcile
                # the actual SA directly before reporting the profile active.
                if mesh_ipsec_status(old).get('child_sa_installed'):
                    return {'ok':True,'output':'Mesh IPsec CHILD_SA is already installed.'}
                apply(old,True,ident)
                return {'ok':True,'output':'Mesh IPsec CHILD_SA initiation was retried.'}
            enabled=subprocess.run(['systemctl','enable',unit],capture_output=True,text=True,timeout=15)
            if enabled.returncode:
                routed_mesh_firewall(old,ident,False)
                raise ValueError(enabled.stderr.strip() or enabled.stdout.strip() or 'systemd could not enable the tunnel service')
            result=subprocess.run(['systemctl','start','--no-block',unit],capture_output=True,text=True,timeout=10)
        else:
            cmd={'stop':['disable','--now'],'restart':['restart'],'status':['show','-p','ActiveState','-p','Result']}[action]
            # XFRM teardown waits for strongSwan to release its SAs and for
            # the kernel to unregister the interface before systemd may start
            # it again. Keep the systemctl client alive for the full bounded
            # stop+start budget instead of returning while that transaction is
            # still running.
            operation_timeout=IPSEC_XFRM_RESTART_TIMEOUT if action=='restart' and old.get('kind')=='ipsec-xfrm' else 30
            result=subprocess.run(['systemctl',*cmd,unit],capture_output=True,text=True,timeout=operation_timeout)
        if result.returncode:
            if action=='start':
                try:apply(old,False,ident)
                except Exception:pass
                try:routed_mesh_firewall(old,ident,False)
                except Exception:pass
                status=subprocess.run(['systemctl','show',unit,'-p','Result','-p','ExecMainCode','-p','ExecMainStatus','-p','ActiveState'],capture_output=True,text=True,timeout=8)
                journal=subprocess.run(['journalctl','-u',unit,'-n','18','-o','cat','--no-pager'],capture_output=True,text=True,timeout=8)
                details='\n'.join(x.strip() for x in (status.stdout,journal.stdout) if x.strip())
                message=result.stderr.strip() or result.stdout.strip() or 'systemd could not start the tunnel service'
                if details:message += '\nService diagnostics:\n'+details[-5000:]
                raise ValueError(message)
            raise ValueError(result.stderr.strip() or result.stdout.strip() or f'systemctl {action} failed with exit code {result.returncode}')
        if action=='start':
            isolated='ike_udp_port' in old
            deadline=time.monotonic()+(100 if isolated else 20)
            while time.monotonic()<deadline:
                status=subprocess.run(['systemctl','show',unit,'-p','ActiveState','-p','Result','--no-pager'],capture_output=True,text=True,timeout=8)
                values=dict(line.split('=',1) for line in status.stdout.splitlines() if '=' in line)
                if values.get('ActiveState')=='active':
                    return {'ok':True,'output':'Tunnel service is active.'}
                if values.get('ActiveState')=='failed':
                    try:apply(old,False,ident)
                    except Exception:pass
                    try:routed_mesh_firewall(old,ident,False)
                    except Exception:pass
                    journal=subprocess.run(['journalctl','-u',unit,'-n','18','-o','cat','--no-pager'],capture_output=True,text=True,timeout=8)
                    message=journal.stdout.strip() or values.get('Result','systemd could not start the tunnel service')
                    if isolated:
                        current=journal.stdout.splitlines()
                        if any(line.strip().endswith(' failed: AVAMESH_IKE_PORT_BUSY') for line in current[-4:]):raise ValueError('AVAMESH_IKE_PORT_BUSY')
                        raise ValueError('AvaMesh IKE failed to start; check the dedicated profile and strongSwan service journals.')
                    raise ValueError(message[-5000:])
                time.sleep(0.5)
            if isolated:raise RuntimeError('AvaMesh IKE service did not finish starting; no tunnel confirmation was returned.')
            # Network-online dependencies can keep a one-shot unit activating
            # after systemd has accepted the start. Keep the profile registered
            # and let status polling report its eventual state instead of
            # rolling back a valid tunnel on a short client-side timeout.
            return {'ok':True,'output':'Tunnel service start was accepted and is still activating.'}
        if action=='stop':routed_mesh_firewall(old,ident,False)
        output=result.stdout.strip()
        if action=='status' and old.get('kind')=='ipsec-xfrm':
            output+='\nMESH_IPSEC_STATUS='+json.dumps(mesh_ipsec_status(old),separators=(',',':'))
        if action=='status' and old.get('kind')=='mesh-bgp':
            output+='\nMESH_BGP_STATUS='+json.dumps(mesh_bgp_status(),separators=(',',':'))
        return {'ok':True,'output':output}
    if old and group=='network' and action=='delete' and old.get('kind') in NETWORK_KINDS:
        if 'previous' in req and req['previous']!=old:
            raise ValueError('Mesh profile changed before cleanup; no existing profile was removed')
        if old.get('kind') not in ('routes','ipsec-xfrm','mesh-bgp','mesh-wireguard','ipsec-ikev2','ipsec-esp-udp','esp','sit-6to4','sit-isatap','openvpn','openconnect'):
            verify_tunnel_link(old['interface'],old['kind'])
        if ipip_guard is not None:
            _stop_native_ipip(unit,ipip_guard,old)
            # Do not disable the unit until the kernel has finished stopping
            # it. Retain the old JSON on failure so it can recover after boot.
            subprocess.run(['systemctl','disable',unit],capture_output=True,text=True,timeout=8,check=True)
            path.unlink()
            return {'ok':True}
        # XFRM teardown can spend 12s terminating the CHILD_SA, 20s reloading
        # swanctl, and 20s removing the interface. Allow additional systemd
        # scheduling and peer cleanup time instead of abandoning deletion early.
        stop_timeout=120 if old.get('kind')=='ipsec-xfrm' else 45
        stop_error=None
        try:
            stopped=subprocess.run(['systemctl','disable','--now',unit],capture_output=True,text=True,timeout=stop_timeout)
            if stopped.returncode:stop_error=stopped.stderr.strip() or 'Could not stop and disable '+unit
        except subprocess.TimeoutExpired as error:
            stop_error=str(error)
        if stop_error:
            interface=old.get('interface')
            device_missing=bool(interface and not (Path('/sys/class/net') / interface).exists())
            if not device_missing:raise RuntimeError(stop_error)
            enabled=subprocess.run(['systemctl','is-enabled',unit],capture_output=True,text=True,timeout=8)
            if enabled.returncode==0:
                disabled=subprocess.run(['systemctl','disable',unit],capture_output=True,text=True,timeout=8)
                if disabled.returncode:raise RuntimeError(disabled.stderr.strip() or stop_error)
            elif getattr(enabled,'stdout','').strip() not in ('disabled','not-found','static','indirect','generated','transient'):
                raise RuntimeError(stop_error)
            # A stop can time out after systemd has already removed the link.
            # Complete profile cleanup only when the managed interface is gone.
        routed_mesh_firewall(old,ident,False)
        # ExecStop is skipped for inactive/failed oneshot units. Explicit cleanup
        # must run while the old JSON still exists, even if systemd did nothing.
        apply(old,False,ident)
        if old.get('kind') not in ('routes','ipsec-xfrm','mesh-bgp','mesh-wireguard','ipsec-ikev2','ipsec-esp-udp','esp','sit-6to4','sit-isatap','openvpn','openconnect'):
            remove_managed_link(old['interface'],old['kind'])
        if old.get('kind') in ('ipsec-ikev2','ipsec-esp-udp') and 'ike_udp_port' not in old:
            safe=re.sub(r'[^a-zA-Z0-9_-]','_',old['interface'])
            Path('/etc/swanctl/conf.d/tunnelmgr-'+safe+'.conf').unlink(missing_ok=True)
            subprocess.run(['/usr/sbin/swanctl','--load-all'],capture_output=True,timeout=15)
        path.unlink()
        subprocess.run(['systemctl','reset-failed',unit],capture_output=True,text=True,timeout=10)
        subprocess.run(['systemctl','daemon-reload'],check=True,capture_output=True,text=True,timeout=10)
        dropdir=Path('/etc/systemd/system')/(unit+'.d')
        (dropdir/'mesh.conf').unlink(missing_ok=True)
        if dropdir.is_dir() and not any(dropdir.iterdir()):dropdir.rmdir()
        return {'ok':True}
    raise ValueError('Unknown profile or action')
