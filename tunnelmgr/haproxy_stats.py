"""Managed HAProxy stats/exporter block; credentials stay in root-owned runtime config."""
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import tempfile

SETTINGS=Path('/etc/avatun/haproxy-stats.json')
BEGIN='# BEGIN AVATUN HAPROXY STATS'
END='# END AVATUN HAPROXY STATS'
PORT=18404


def settings(create=True):
    if SETTINGS.exists():data=json.loads(SETTINGS.read_text())
    elif not create:raise FileNotFoundError('HAProxy stats credentials are not configured')
    else:
        data={'username':'admin','password':secrets.token_urlsafe(24)}
        SETTINGS.parent.mkdir(mode=0o755,parents=True,exist_ok=True)
        with tempfile.NamedTemporaryFile('w',dir=SETTINGS.parent,delete=False) as file:
            pending=Path(file.name)
            try:
                json.dump(data,file);file.flush();os.fsync(file.fileno());os.replace(pending,SETTINGS)
            finally:pending.unlink(missing_ok=True)
    if not isinstance(data,dict) or not all(isinstance(data.get(k),str) and re.fullmatch(r'[A-Za-z0-9_.@+%=-]{1,160}',data[k]) for k in ('username','password')):
        raise ValueError('Invalid HAProxy statistics credentials in runtime configuration')
    if create:SETTINGS.chmod(0o600)
    return data


def without_block(text):
    start=text.find(BEGIN);end=text.find(END)
    if start<0 and end<0:return text
    if start<0 or end<start or text.count(BEGIN)!=1 or text.count(END)!=1:
        raise ValueError('Managed HAProxy statistics markers are incomplete or duplicated')
    return text[:start].rstrip()+'\n'+text[end+len(END):].lstrip()


def append_block(text):
    base=without_block(text)
    if re.search(r'^\s*frontend\s+haproxy_stats\s*$',base,re.M):
        raise ValueError('An unmanaged haproxy_stats frontend already exists; rename it before enabling managed statistics')
    auth=settings()
    return base.rstrip()+'\n\n'+ '\n'.join([
        BEGIN,'frontend haproxy_stats',f'    bind 0.0.0.0:{PORT}','    mode http',
        '    stats enable','    stats uri /stats','    stats refresh 5s',
        '    stats show-legends','    stats show-node',
        '    stats auth '+auth['username']+':'+auth['password'],
        '    http-request use-service prometheus-exporter if { path /metrics }',END,''])


FORWARDS_BEGIN='# BEGIN TUNNELMGR FORWARDS'
FORWARDS_END='# END TUNNELMGR FORWARDS'
RULE_ID=r'[a-z0-9][a-z0-9_-]{0,47}'
PATH_ID=r'(?:mesh_)?'+RULE_ID
CONFIG_LIMIT=2_000_000


def _endpoint(value):
    address,port=value.rsplit(':',1)
    ip=str(ipaddress.ip_address(address.strip('[]')))
    number=int(port)
    if not 1<=number<=65535:raise ValueError('invalid managed HAProxy port')
    return ip,number


def managed_rules(text):
    """Read only the app-generated HAProxy block, never arbitrary config details."""
    lines=text.splitlines()
    begins=[i for i,line in enumerate(lines) if line.strip()==FORWARDS_BEGIN]
    ends=[i for i,line in enumerate(lines) if line.strip()==FORWARDS_END]
    if not begins and not ends:return []
    if len(begins)!=1 or len(ends)!=1 or begins[0]>=ends[0]:
        raise ValueError('invalid managed HAProxy block')
    frontends={};pools={};section=None
    for line in lines[begins[0]+1:ends[0]]:
        words=line.split()
        if not words or words[0].startswith('#'):continue
        directive=words[0]
        if not line[0].isspace():
            section=None
            if directive=='defaults':continue
            frontend=directive=='frontend'
            prefix='tm_fwd_' if frontend else 'tm_pool_'
            if directive not in ('frontend','backend') or len(words)!=2 or not words[1].startswith(prefix):
                raise ValueError('unexpected managed HAProxy section')
            ident=words[1][len(prefix):];sections=frontends if frontend else pools
            if not re.fullmatch(RULE_ID,ident) or ident in sections or len(sections)>=100:
                raise ValueError('invalid managed HAProxy rule id')
            section=sections[ident]={} if frontend else {'backends':[]}
            continue
        if section is None:continue
        if directive=='bind' and 'listen_port' not in section:
            section['listen_ip'],section['listen_port']=_endpoint(words[1])
        elif directive=='default_backend':
            section['pool']=words[1]
        elif directive=='balance':
            section['algorithm']=words[1]
        elif words[:2]==['hash-type','consistent']:
            section['consistent']=True
        elif directive=='server':
            match=re.fullmatch(r'path[0-9]+_('+PATH_ID+r')',words[1])
            if not match or len(section['backends'])>=32:raise ValueError('invalid managed HAProxy backend')
            address,port=_endpoint(words[2])
            identity=match[1]
            backend={'runtime_id':identity,'address':address,'port':port,'role':'backup' if 'backup' in words[3:] else 'primary'}
            section['backends'].append(backend)
    if frontends.keys()!=pools.keys():raise ValueError('managed HAProxy frontends and pools disagree')
    rules=[]
    for ident,frontend in frontends.items():
        pool=pools[ident]
        if frontend.pop('pool',None)!='tm_pool_'+ident or 'listen_port' not in frontend or not pool['backends']:
            raise ValueError('incomplete managed HAProxy rule')
        algorithm='consistent' if pool.get('consistent') and pool.get('algorithm')=='source' else pool.get('algorithm')
        rules.append({'id':ident,**frontend,'algorithm':algorithm,'backends':pool['backends']})
    return sorted(rules,key=lambda rule:rule['id'])


def read_managed_rules(path):
    try:
        with path.open('rb') as stream:raw=stream.read(CONFIG_LIMIT+1)
    except FileNotFoundError:return []
    if len(raw)>CONFIG_LIMIT:raise ValueError('HAProxy configuration is too large')
    text = raw.decode()
    if os.environ.get("AVAMESH_GO_READONLY_SHADOW") == "1":
        from native_readonly import compare, primary, primary_enabled
        lines=text.splitlines()
        begins=[i for i,line in enumerate(lines) if line.strip()==FORWARDS_BEGIN]
        ends=[i for i,line in enumerate(lines) if line.strip()==FORWARDS_END]
        if begins or ends:
            if len(begins)!=1 or len(ends)!=1 or begins[0]>=ends[0]:
                raise ValueError('invalid managed HAProxy block')
        block="\n".join(lines[begins[0]:ends[0]+1]) if begins and ends else ""
        def valid_rules(value):
            if not isinstance(value,list) or len(value)>100:return False
            try:
                return all(isinstance(r,dict) and set(r)=={'id','listen_ip','listen_port','algorithm','backends'}
                    and re.fullmatch(RULE_ID,r['id']) and type(r['listen_port']) is int
                    and 1<=r['listen_port']<=65535 and isinstance(r['listen_ip'],str)
                    and str(ipaddress.ip_address(r['listen_ip']))==r['listen_ip']
                    and (r['algorithm'] is None or isinstance(r['algorithm'],str))
                    and isinstance(r['backends'],list) and 1<=len(r['backends'])<=32
                    and all(isinstance(b,dict) and set(b)=={'runtime_id','address','port','role'}
                            and re.fullmatch(PATH_ID,b['runtime_id']) and type(b['port']) is int
                            and 1<=b['port']<=65535 and str(ipaddress.ip_address(b['address']))==b['address']
                            and b['role'] in ('primary','backup') for b in r['backends']) for r in value
                ) and len({r['id'] for r in value})==len(value)
            except (TypeError,ValueError,KeyError):return False
        if primary_enabled("haproxy-inventory"):
            result=primary("haproxy-inventory",input_text=block,validate=valid_rules)
            if result is not None:return result
        return compare(managed_rules(text),"haproxy-inventory",input_text=block)
    return managed_rules(text)
