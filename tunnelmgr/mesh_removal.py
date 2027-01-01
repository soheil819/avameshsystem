"""Exact, reversible retirement. Only the node's root helper reads its rollback copy."""
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile

from mesh_wg_retirement import _read, _fsync_dir
from mesh_wg_route_manager import _durable_replace
from mesh_wg_migration import is_cold
import mesh_wg_cold_boot as boot
import mesh_wg_profile as link
import mesh_wg_route_profile as routes

DIRECTORY=Path('/etc/tunnelmgr/network')
SELECT='rmesh-wg-route-select'
ADDRESS='rmesh-wg-route-address'
SCOPES=('legacy','active')
HEX=re.compile('[0-9a-f]{64}')
ERROR='مالکیت یا وضعیت دقیق منابع Mesh تأیید نشد.'


def require(value):
    if not value:
        raise ValueError(ERROR)


def digest(data):
    return hashlib.sha256(json.dumps(data,sort_keys=True,separators=(',',':')).encode()).hexdigest()


def validate(req):
    require(isinstance(req,dict) and set(req)=={'op','id','action','scope','transaction','digest','version','node'}
            and req['op']=='mesh-removal' and req['id']=='mesh' and req['scope'] in SCOPES
            and req['action'] in ('inspect','remove','restore') and HEX.fullmatch(req['transaction'])
            and HEX.fullmatch(req['digest']) and re.fullmatch('[a-z0-9][a-z0-9_-]{0,47}',req['node']))
    from mesh_wg_consent import VERSION
    require(req['version']==VERSION)


def inventory(scope):
    result={}
    pattern='rmesh-ipsec-*.json' if scope=='legacy' else 'rmesh-wg-*.json'
    for path in DIRECTORY.glob(pattern):
        require(path.lstat().st_nlink==1)
        result[path.stem]=json.loads(_read(path))
    return result


def unit(ident):
    return 'tunnelmgr-network@'+ident+'.service'


def run(program,args):
    return subprocess.run([{'ip':'/usr/sbin/ip','wg':'/usr/bin/wg'}[program],*args],
                          check=True,timeout=10,capture_output=True,text=True).stdout


def owned_link(ident,cfg):
    from mesh_wg_link import deactivate
    left,_=link.validate(cfg,ident)
    device=cfg['interface']
    require(boot._state(unit(ident))=='active' and boot._unit_file_state(unit(ident))=='enabled')
    require(run('wg',('show',device,'peers')).split()==[cfg['peer_key']])
    require(run('wg',('show',device,'listen-port')).strip()==str(cfg['listen_port']))
    require(deactivate(call=run,overlay_id=device,left=left,slot=cfg['slot'],inspect_only=True))


def foreign_routes(rows):
    """Deleting a device also removes its dependent routes. Refuse extra consumers."""
    source=rows[ADDRESS]['manifest']['source']
    devices={'ama'+rows[ADDRESS]['token'][:12]:ipaddress.ip_interface(source+'/32')}
    devices.update({cfg['interface']:ipaddress.ip_interface(cfg['inner_local'])
                    for cfg in rows.values() if cfg['kind']=='mesh-wireguard'})
    for family in ('-4','-6'):
        for entry in json.loads(run('ip',('-json',family,'route','show','table','all'))):
            require(not any(h.get('dev') in devices for h in entry.get('nexthops',[])))
            dev=entry.get('dev')
            if dev not in devices:
                continue
            if str(entry.get('table'))=='54000' and family=='-4':
                continue  # Checked against the entire selected manifest by verify_live_generation.
            network=ipaddress.ip_network(entry['dst'],strict=False)
            if network.version==6:
                require(entry.get('protocol')=='kernel' and (network.is_link_local or network.is_multicast))
            else:
                require(entry.get('protocol')=='kernel' and network.subnet_of(devices[dev].network)
                        and str(entry.get('table','main')) in ('local','main','254','255'))


def inspect(rows,scope,node):
    if scope=='legacy':
        from profiles import validate as validate_profile
        for ident,cfg in rows.items():
            require(re.fullmatch('rmesh-ipsec-[a-z0-9_-]{1,36}',ident) and cfg['kind']=='ipsec-xfrm'
                    and cfg['local_node']==node and cfg['remote_node']!=node)
            validate_profile('network',cfg)
            require(is_cold(ident,cfg))
        for path in DIRECTORY.glob('*.json'):
            if path.stem in rows:
                continue
            config=json.loads(_read(path,allow_group_read=True))
            require(not set(config.get('requires',[])).intersection(rows))
        return None
    link.require_lab_opt_in()
    address=rows[ADDRESS]
    require('borrowed' not in address and address['table']==54000 and address['priority']==3200
            and not os.path.lexists(DIRECTORY/(ADDRESS+'.pending'))
            and routes.verify_live_generation(address,rows[SELECT]))
    peers={ident:cfg for ident,cfg in rows.items() if ident not in (ADDRESS,SELECT)}
    if not peers:
        # A node can lose its last carrier during reconciliation and still
        # own its Mesh IP, selector and fail-closed table. Retire that lease
        # only when the exact owned table has no remote routes left.
        require(not address['manifest']['routes'])
    for ident,cfg in peers.items():
        owned_link(ident,cfg)
    foreign_routes(rows)
    path=DIRECTORY.parent/'mesh-wireguard-retired'/'wireguard-boot.json'
    journal=boot._load_enrollment(path,address)
    if journal:
        require(journal['phase']=='armed' and boot._boot_status()==boot._TARGET
                and set(journal['before'].values())=={'disabled'})
    else:
        require(boot._unit_file_state(boot._RECOVERY)=='disabled')
    return journal


def create(path,data):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as tmp:
        try:
            tmp.write(data)
            tmp.flush()
            os.fsync(tmp.fileno())
            os.link(tmp.name,path)
            _fsync_dir(path.parent)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def operate(ident,action,cfg):
    from profiles import manage
    request=dict(op='profile',id=ident,group='network',action=action,previous=cfg)
    require(manage(request,ident).get('ok') is True)


def save(path,record,phase):
    record['phase']=phase
    _durable_replace(path,record)


def restore(path,req):
    record=json.loads(_read(path))
    require(record['request']==dict(req,action='remove') and record['phase'] in ('removing','removed','recovering'))
    rows=record['rows']
    scope=req['scope']
    require(digest(rows)==req['digest'])
    current=inventory(scope)
    require(all(k in rows and rows[k]==v for k,v in current.items()))
    if record['phase']=='removed':
        require(not current)
    if scope=='active':
        link.require_lab_opt_in()
        require(not os.path.lexists(DIRECTORY/(ADDRESS+'.pending')))
    save(path,record,'recovering')
    for ident in reversed(record['order']):
        config=rows[ident]
        target=DIRECTORY/(ident+'.json')
        if scope=='legacy':
            require(is_cold(ident,config))
        if not os.path.lexists(target):
            create(target,json.dumps(config).encode())
        require(json.loads(_read(target))==config)
        if scope=='active' and boot._state(unit(ident))!='active':
            operate(ident,'start',config)
    if record['boot']:
        boot._boot_operation(DIRECTORY,'arm',expected_token=rows[ADDRESS]['token'])
    require(inventory(scope)==rows)
    inspect(rows,scope,req['node'])
    save(path,record,'restored')
    return {'state':'restored'}


def handle(req):
    validate(req)
    require(os.geteuid()==0 and link._safe_directory(DIRECTORY.lstat()) and
            link._safe_directory(DIRECTORY.parent.lstat()))
    scope=req['scope']
    folder=DIRECTORY.parent/'mesh-wireguard-retired'
    path=folder/('removal-'+req['transaction']+'.json')
    if os.path.lexists(folder):
        props=folder.lstat()
        require(stat.S_ISDIR(props.st_mode) and not props.st_uid and not props.st_mode&0o077)
    if req['action']=='restore':
        return restore(path,req)
    rows=inventory(scope)
    require(digest(rows)==req['digest'])
    journal=inspect(rows,scope,req['node'])
    if req['action']=='inspect':
        return {'state':'ready','boot':bool(journal)}
    require(rows)
    order=sorted(rows) if scope=='legacy' else [SELECT,ADDRESS,*sorted(rows.keys()-{ADDRESS,SELECT})]
    record=dict(request=req,rows=rows,order=order,boot=journal,phase='removing')
    data=json.dumps(record).encode()
    require(len(data)<=2*1024*1024)
    folder.mkdir(mode=0o700,exist_ok=True)
    create(path,data)
    require(_read(path)==data)
    try:
        if journal:
            boot._boot_operation(DIRECTORY,'disarm',expected_token=rows[ADDRESS]['token'])
            receipt=folder/'wireguard-boot.json'
            require(boot._load_enrollment(receipt,rows[ADDRESS])==dict(journal,phase='restored'))
            receipt.unlink()
            _fsync_dir(folder)
        for ident in order:
            cfg=rows[ident]
            target=DIRECTORY/(ident+'.json')
            require(json.loads(_read(target))==cfg)
            if scope=='legacy':
                require(is_cold(ident,cfg))
                target.unlink()
            else:
                if ident not in (SELECT,ADDRESS):
                    owned_link(ident,cfg)
                operate(ident,'delete',cfg)
            require(not os.path.lexists(target))
            _fsync_dir(DIRECTORY)
        require(not inventory(scope))
        save(path,record,'removed')
        return {'state':'removed'}
    except Exception:
        try:
            return restore(path,req)
        except Exception:
            return {'state':'uncertain'}
