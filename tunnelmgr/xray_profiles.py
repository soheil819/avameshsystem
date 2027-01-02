"""Parse supported Xray share links and build isolated managed client configs."""
import base64
import ipaddress
import json
import re
import urllib.parse

ID_RE=re.compile(r'^[a-z0-9][a-z0-9_-]{0,47}$')

def _first(query,*names,default=''):
    for name in names:
        values=query.get(name)
        if values and values[0] != '':return values[0]
    return default

def _number(value,label,minimum=1,maximum=65535):
    try:number=int(value)
    except (TypeError,ValueError) as error:raise ValueError(f'{label} must be a number') from error
    if not minimum<=number<=maximum:raise ValueError(f'{label} must be {minimum}..{maximum}')
    return number

def _decode_vmess(value):
    encoded=value.strip()
    encoded+='='*((-len(encoded))%4)
    try:data=json.loads(base64.urlsafe_b64decode(encoded.encode()).decode())
    except Exception as error:raise ValueError('VMess link does not contain valid base64 JSON') from error
    if not isinstance(data,dict):raise ValueError('VMess configuration must be a JSON object')
    return data

def _stream(network,security,query,*,vmess=None):
    vmess=vmess or {}
    network=(network or 'tcp').lower()
    methods={'raw':'raw','tcp':'raw','ws':'websocket','websocket':'websocket','grpc':'grpc',
             'httpupgrade':'httpupgrade','xhttp':'xhttp','kcp':'mkcp','mkcp':'mkcp','http':'raw'}
    if network not in methods:
        raise ValueError(f'Xray transport {network!r} is not supported by managed proxy lines')
    method=methods[network]
    result={'method':method,'security':security or 'none'}
    if result['security']=='reality' and method not in ('raw','xhttp','grpc'):
        raise ValueError('REALITY requires TCP/RAW, gRPC or XHTTP transport')
    if method=='raw':
        header=_first(query,'headerType',default=str(vmess.get('type','http' if network=='http' else 'none')))
        if header and header!='none':result['rawSettings']={'header':{'type':header}}
    elif method=='websocket':
        path=_first(query,'path',default=str(vmess.get('path','/')))
        host=_first(query,'host',default=str(vmess.get('host','')))
        result['wsSettings']={'path':path or '/'}
        if host:result['wsSettings']['headers']={'Host':host}
    elif method=='grpc':
        service=_first(query,'serviceName','service_name',default=str(vmess.get('path','')))
        authority=_first(query,'authority','host',default=str(vmess.get('host','')))
        result['grpcSettings']={'serviceName':service}
        if authority:result['grpcSettings']['authority']=authority
        mode=_first(query,'mode',default='')
        if mode:result['grpcSettings']['multiMode']=mode.lower() in ('multi','mult')
    elif method=='httpupgrade':
        settings={'path':_first(query,'path',default=str(vmess.get('path','/'))) or '/'}
        host=_first(query,'host',default=str(vmess.get('host','')))
        if host:settings['host']=host
        result['httpupgradeSettings']=settings
    elif method=='xhttp':
        settings={'path':_first(query,'path',default=str(vmess.get('path','/'))) or '/'}
        host=_first(query,'host',default=str(vmess.get('host','')))
        if host:settings['host']=host
        mode=_first(query,'mode',default='')
        if mode:settings['mode']=mode
        result['xhttpSettings']=settings
    elif method=='mkcp':
        settings={}
        header=_first(query,'headerType',default=str(vmess.get('type','none')))
        if header:settings['header']={'type':header}
        seed=_first(query,'seed',default=str(vmess.get('path','')))
        if seed:settings['seed']=seed
        result['kcpSettings']=settings
    if result['security']=='tls':
        tls={'serverName':_first(query,'sni','serverName',default=str(vmess.get('sni',''))),
             'allowInsecure':_first(query,'allowInsecure','insecure',default='0').lower() in ('1','true')}
        fingerprint=_first(query,'fp',default=str(vmess.get('fp','')))
        if fingerprint:tls['fingerprint']=fingerprint
        alpn=_first(query,'alpn',default=str(vmess.get('alpn','')))
        if alpn:tls['alpn']=[x for x in alpn.split(',') if x]
        result['tlsSettings']={k:v for k,v in tls.items() if v not in ('',None)}
    elif result['security']=='reality':
        reality={'serverName':_first(query,'sni','serverName',default=str(vmess.get('sni',''))),
                 'fingerprint':_first(query,'fp',default=str(vmess.get('fp','chrome'))),
                 'password':_first(query,'pbk','password','publicKey'),
                 'shortId':_first(query,'sid','shortId'),
                 'spiderX':_first(query,'spx','spiderX',default='/')}
        if not reality['serverName'] or not reality['password']:
            raise ValueError('Reality links require sni and pbk parameters')
        result['realitySettings']=reality
    elif result['security'] not in ('none',''):
        raise ValueError(f'Xray security mode {result["security"]!r} is not supported')
    return result

def inspect_shadowsocks_link(link):
    """Offline syntax check only; return a redacted capability summary."""
    methods={'aes-128-gcm','aes-256-gcm','chacha20-ietf-poly1305'}
    try:
        if not isinstance(link,str) or not 1<=len(link)<=16384 or any(ord(c)<32 or ord(c)==127 for c in link):raise ValueError()
        parsed=urllib.parse.urlsplit(link)
        if parsed.scheme.lower()!='ss' or parsed.query or parsed.path not in ('','/') or not parsed.hostname or '@' not in parsed.netloc:raise ValueError()
        _safe_host(parsed.hostname)
        _number(parsed.port,'proxy port')
        info=urllib.parse.unquote(parsed.netloc.rsplit('@',1)[0])
        if ':' not in info:
            if not re.fullmatch(r'[A-Za-z0-9_+/\-]+={0,2}',info):raise ValueError()
            info=base64.b64decode(info+'='*((-len(info))%4),altchars=b'-_',validate=True).decode('utf-8')
        method,sep,password=info.partition(':')
        if not sep or method not in methods or not password or len(password)>1024 or any(ord(c)<32 or ord(c)==127 for c in password):raise ValueError()
    except (ValueError,TypeError,UnicodeError):
        raise ValueError('invalid or unsupported Shadowsocks profile; only SIP002 AEAD without plugins is recognized') from None
    # Do not expose server, label, password or the original URI; no outbound is produced.
    return {'protocol':'shadowsocks','syntax_valid':True,'runtime_supported':False}


def parse_link(ident,link):
    if not isinstance(ident,str) or not ID_RE.fullmatch(ident):raise ValueError('invalid proxy line ID')
    if not isinstance(link,str) or not link.strip() or len(link)>16384:raise ValueError('paste one VLESS, VMess or Trojan share link')
    link=link.strip()
    if '\n' in link or '\r' in link:raise ValueError('paste one proxy link at a time')
    tag='line_'+ident
    if link.lower().startswith('vmess://'):
        data=_decode_vmess(link.split('://',1)[1].split('#',1)[0])
        address=_safe_host(str(data.get('add','')).strip());port=_number(data.get('port'), 'proxy port')
        user=str(data.get('id','')).strip()
        if not address or not user:raise ValueError('VMess link is missing its server or user ID')
        alter_id=_number(data.get('aid',0),'VMess alterId',0,65535)
        outbound={'tag':tag,'protocol':'vmess','settings':{'address':address,'port':port,
                  'id':user,'security':str(data.get('scy') or data.get('cipher') or 'auto'),
                  **({'alterId':alter_id} if alter_id else {})}}
        query={}
        for source,target in (('sni','sni'),('fp','fp'),('alpn','alpn'),('host','host'),('path','path'),('serviceName','serviceName')):
            if data.get(source):query[target]=[str(data[source])]
        security=str(data.get('tls','') or 'none').lower()
        if security in ('tls','reality'):
            for key in ('pbk','sid','spx'):
                if data.get(key):query[key]=[str(data[key])]
        stream=_stream(str(data.get('net','tcp')),security,query,vmess=data)
        label=str(data.get('ps') or address)
        protocol='vmess'
    else:
        try:parsed=urllib.parse.urlsplit(link)
        except ValueError as error:raise ValueError('invalid proxy share link') from error
        protocol=parsed.scheme.lower()
        if protocol=='ss':
            inspect_shadowsocks_link(link)
            raise ValueError('Shadowsocks syntax recognized; managed runtime is not enabled in this Stable build') from None
        if protocol in ('masterdns','masterdnsvpn','cottendns','stormdns','dnst'):
            raise ValueError('DNS tunnel profiles are not supported by this managed proxy importer; no profile was created') from None
        if protocol not in ('vless','trojan'):raise ValueError('only VLESS, VMess and Trojan links are supported')
        if not parsed.hostname:raise ValueError('proxy link is missing its server address')
        address=_safe_host(parsed.hostname)
        port=_number(parsed.port,'proxy port')
        query=urllib.parse.parse_qs(parsed.query,keep_blank_values=True)
        network=_first(query,'type','network',default='tcp')
        security=_first(query,'security',default='none').lower()
        if protocol=='vless':
            user=urllib.parse.unquote(parsed.username or '')
            if not user:raise ValueError('VLESS link is missing its UUID/user ID')
            settings={'address':address,'port':port,'id':user,'encryption':_first(query,'encryption',default='none')}
            flow=_first(query,'flow')
            if flow:settings['flow']=flow
            outbound={'tag':tag,'protocol':'vless','settings':settings}
        else:
            password=urllib.parse.unquote(parsed.username or '')
            if not password:raise ValueError('Trojan link is missing its password')
            outbound={'tag':tag,'protocol':'trojan','settings':{'address':address,'port':port,'password':password}}
        stream=_stream(network,security,query)
        label=urllib.parse.unquote(parsed.fragment) or address
    outbound['streamSettings']=stream
    return {'id':ident,'tag':tag,'protocol':protocol,'address':address,'port':port,'label':label[:120],
            'outbound':outbound,'created_at':None}

def _safe_host(value):
    if not isinstance(value,str) or not value or len(value)>253 or any(c.isspace() for c in value):raise ValueError('destination host is invalid')
    if value.startswith('[') and value.endswith(']'):value=value[1:-1]
    try:return str(ipaddress.ip_address(value))
    except ValueError:
        if not re.fullmatch(r'(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*\.?',value):raise ValueError('destination must be an IP address or DNS name')
        return value.rstrip('.').lower()

MANAGEMENT_PROTOCOLS=frozenset(('socks5','https'))


def management_only(line):
    return line.get('protocol') in MANAGEMENT_PROTOCOLS or bool(line.get('management_server_id'))


def parse_management_link(ident, link, server):
    """An SSH-only profile for one already registered, independently trusted node.

    This is deliberately separate from share-link import and general forwarding.
    No arbitrary routing rules or public listeners can be supplied by a caller.
    """
    if not isinstance(ident,str) or not ID_RE.fullmatch(ident):raise ValueError('invalid proxy line ID')
    if not isinstance(server,dict) or not isinstance(server.get('id'),str) or not ID_RE.fullmatch(server['id']) or server['id']=='local':raise ValueError('select a registered SSH server')
    try:target=ipaddress.ip_address(server['host'])
    except (ValueError,TypeError,KeyError) as error:raise ValueError('SSH management target must have a registered IP address') from error
    if str(target)!=server['host'] or target.is_loopback or target.is_unspecified or target.is_multicast or target.is_link_local or target.is_reserved:raise ValueError('invalid registered SSH target')
    if not isinstance(link,str) or not 1<=len(link)<=2048 or any(ord(ch)<32 for ch in link):raise ValueError('invalid management proxy URL')
    try:
        parsed=urllib.parse.urlsplit(link.strip()); protocol=parsed.scheme.lower()
        if protocol not in MANAGEMENT_PROTOCOLS or parsed.path not in ('','/') or parsed.query or parsed.fragment:raise ValueError()
        address=_safe_host(parsed.hostname);port=_number(parsed.port,'proxy port')
        user=urllib.parse.unquote(parsed.username or '');password=urllib.parse.unquote(parsed.password or '')
        if bool(user)!=bool(password) or any(ord(ch)<32 or ord(ch)==127 for ch in user+password) or max(len(user),len(password))>255:raise ValueError()
    except (ValueError,TypeError,AttributeError) as error:raise ValueError('invalid SOCKS5 or HTTPS proxy URL (explicit port required)') from error
    if protocol=='socks5':
        # SOCKS5 does not protect its authentication exchange. Accept only
        # loopback or literal RFC1918/ULA addresses on an existing trusted network.
        try:proxy_ip=ipaddress.ip_address(address)
        except ValueError as error:raise ValueError('SOCKS5 requires a private IP; use HTTPS for an external proxy') from error
        private=(proxy_ip.is_loopback or any(proxy_ip in ipaddress.ip_network(net) for net in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','fc00::/7')))
        if not private:raise ValueError('SOCKS5 requires a private IP; use HTTPS for an external proxy')
    settings={'address':address,'port':port}
    if user:settings.update({'user':user,'pass':password})
    tag='line_'+ident
    outbound={'tag':tag,'protocol':'socks' if protocol=='socks5' else 'http','settings':settings}
    if protocol=='https':outbound['streamSettings']={'security':'tls','tlsSettings':{'serverName':address,'allowInsecure':False}}
    return {'id':ident,'tag':tag,'protocol':protocol,'address':address,'port':port,'label':address,'outbound':outbound,'created_at':None,'management_server_id':server['id'],'management_host':str(target)}


def build_config(lines,ssh_lines=(),forwards=()):
    """Create a fail-closed Xray config for exactly the supplied managed paths."""
    by_id={line['id']:line for line in lines}
    needed={str(x) for x in ssh_lines}
    for item in forwards:needed.add(item['line_id'])
    missing=needed-by_id.keys()
    if missing:raise ValueError('unknown proxy line(s): '+', '.join(sorted(missing)))
    config={'log':{'loglevel':'warning'},'inbounds':[],'outbounds':[{'tag':'blocked','protocol':'blackhole'}],
            'routing':{'domainStrategy':'AsIs','rules':[]}}
    for ident in sorted(needed):config['outbounds'].append(by_id[ident]['outbound'])
    for ident in sorted(set(map(str,ssh_lines))):
        port=by_id[ident]['socks_port']
        tag='ssh_'+ident
        config['inbounds'].append({'listen':'127.0.0.1','port':port,'protocol':'socks','settings':{'auth':'noauth','udp':False},'tag':tag})
        route={'type':'field','inboundTag':[tag],'outboundTag':by_id[ident]['tag']}
        if management_only(by_id[ident]):
            target=ipaddress.ip_address(by_id[ident]['management_host'])
            route.update(ip=[str(target)+('/32' if target.version==4 else '/128')],port='22',network='tcp')
        config['routing']['rules'].append(route)
    seen=set()
    for item in forwards:
        ident=item['id'];line_id=item['line_id']
        if management_only(by_id[line_id]):raise ValueError('SSH management profile cannot be used for port forwarding')
        if not ID_RE.fullmatch(ident):raise ValueError('invalid proxy forward ID')
        listen=_safe_host(item.get('listen_ip','0.0.0.0'))
        port=_number(item.get('listen_port'),'listen port')
        target=_safe_host(item.get('target_host',''))
        target_port=_number(item.get('target_port'),'destination port')
        network=item.get('network','tcp')
        if network not in ('tcp','udp'):raise ValueError('proxy forward protocol must be TCP or UDP')
        try:bind_ip=ipaddress.ip_address(listen)
        except ValueError:raise ValueError('listen address must be an IP address')
        key=(str(bind_ip),port,network)
        if key in seen:raise ValueError(f'duplicate {network.upper()} listener {listen}:{port}')
        seen.add(key)
        tag='fwd_'+ident
        config['inbounds'].append({'listen':listen,'port':port,'protocol':'tunnel','settings':{'allowedNetwork':network,'rewriteAddress':target,'rewritePort':target_port,'followRedirect':False},'tag':tag})
        config['routing']['rules'].append({'type':'field','inboundTag':[tag],'outboundTag':by_id[line_id]['tag']})
    return config


def installed_inventory(config):
    """Summarize only AvaMeshSystem-managed configuration, without credentials."""
    if not isinstance(config,dict):raise ValueError('invalid Xray config')
    outbounds=config.get('outbounds');inbounds=config.get('inbounds');routing=config.get('routing',{})
    if not isinstance(outbounds,list) or not isinstance(inbounds,list) or not isinstance(routing,dict):
        raise ValueError('invalid Xray config structure')
    lines={};forwards={}
    for item in outbounds:
        if not isinstance(item,dict):continue
        tag=item.get('tag','');protocol=item.get('protocol')
        if not isinstance(tag,str) or not tag.startswith('line_') or not ID_RE.fullmatch(tag[5:]):continue
        if protocol not in ('vless','vmess','trojan','socks','http'):continue
        if protocol=='socks':protocol='socks5'
        elif protocol=='http':
            if item.get('streamSettings',{}).get('security')!='tls' or item.get('streamSettings',{}).get('tlsSettings',{}).get('allowInsecure') is not False:raise ValueError('invalid managed HTTPS outbound')
            protocol='https'
        settings=item.get('settings')
        if not isinstance(settings,dict):raise ValueError('invalid managed outbound')
        ident=tag[5:]
        if ident in lines:raise ValueError('duplicate managed outbound')
        lines[ident]={'id':ident,'protocol':protocol,'address':_safe_host(settings.get('address')),
                      'port':_number(settings.get('port'),'proxy port')}
    routes={}
    rules=routing.get('rules',[])
    if not isinstance(rules,list):raise ValueError('invalid Xray routes')
    for rule in rules:
        if not isinstance(rule,dict):continue
        outbound=rule.get('outboundTag','')
        inbound_tags=rule.get('inboundTag',[])
        if not isinstance(outbound,str) or not outbound.startswith('line_') or outbound[5:] not in lines or not isinstance(inbound_tags,list):continue
        for tag in inbound_tags:
            if isinstance(tag,str):routes[tag]=outbound[5:]
    for item in inbounds:
        if not isinstance(item,dict):continue
        tag=item.get('tag','');proto=item.get('protocol')
        if not isinstance(tag,str) or not tag.startswith(('ssh_','fwd_')) or not ID_RE.fullmatch(tag[4:]):continue
        ident=tag[4:];line_id=routes.get(tag)
        if not line_id:raise ValueError('missing managed Xray route')
        settings=item.get('settings')
        if not isinstance(settings,dict):raise ValueError('invalid managed inbound')
        address=str(ipaddress.ip_address(item.get('listen','0.0.0.0')))
        port=_number(item.get('port'),'listen port')
        if tag.startswith('ssh_'):
            if proto!='socks' or address!='127.0.0.1' or ident!=line_id:raise ValueError('invalid managed SSH inbound')
            lines[line_id]['socks_port']=port
            if management_only(lines[line_id]):
                matches=[rule for rule in rules if isinstance(rule,dict) and tag in rule.get('inboundTag',[])]
                if len(matches)!=1 or matches[0].get('outboundTag')!='line_'+line_id or matches[0].get('port')!='22' or matches[0].get('network')!='tcp':raise ValueError('invalid management-only route')
                ips=matches[0].get('ip')
                if not isinstance(ips,list) or len(ips)!=1:raise ValueError('invalid management-only destination')
                network=ipaddress.ip_network(ips[0],strict=True)
                if network.num_addresses!=1:raise ValueError('management route must target one host')
                lines[line_id]['management_host']=str(network.network_address)
        else:
            if management_only(lines[line_id]):raise ValueError('SSH management profile cannot be forwarded')
            network=settings.get('allowedNetwork')
            if proto not in ('tunnel','dokodemo-door') or network not in ('tcp','udp') or ident in forwards:
                raise ValueError('invalid managed Xray forward')
            forwards[ident]={'id':ident,'line_id':line_id,'listen_ip':address,'listen_port':port,
                             'network':network,'target_host':_safe_host(settings.get('rewriteAddress')),
                             'target_port':_number(settings.get('rewritePort'),'destination port')}
    return {'lines':sorted(lines.values(),key=lambda item:item['id']),
            'forwards':sorted(forwards.values(),key=lambda item:item['id'])}


def read_installed_inventory(path):
    try:
        with path.open('rb') as stream:raw=stream.read(1_000_001)
    except FileNotFoundError:return {'lines':[],'forwards':[]}
    if len(raw)>1_000_000:raise ValueError('managed Xray config exceeds 1 MB')
    return installed_inventory(json.loads(raw))
