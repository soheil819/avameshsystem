"""Controller transaction: validate both ends, remove both, then recreate both."""
import json
import os
import secrets
import ipaddress
import tempfile
import time


def native_stop_unconfirmed(error):
    # The privileged helper exposes errors via JSON or the remote dispatcher.
    return 'AVAMESH_NATIVE_STOP_UNCONFIRMED:' in str(error)


def startup_order(configs):
    def order(sid):
        cfg=configs[sid]
        return (cfg.get('role',cfg.get('mode'))=='client',sid)
    return sorted(configs,key=order)


def _pending_path(t, ident):
    return t.BASE/'pending-tunnel-updates'/(ident+'.json')


def _fsync_directory(path):
    directory_fd=os.open(path,os.O_RDONLY)
    try:os.fsync(directory_fd)
    finally:os.close(directory_fd)


def _write_pending(t, ident, state):
    directory=t.BASE/'pending-tunnel-updates'
    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    os.chmod(directory,0o700)
    _fsync_directory(t.BASE)
    path=_pending_path(t,ident)
    with tempfile.NamedTemporaryFile('w',dir=directory,delete=False) as f:
        pending=f.name
        try:
            os.fchmod(f.fileno(),0o600)
            json.dump(state,f,ensure_ascii=False,separators=(',',':'))
            f.flush();os.fsync(f.fileno())
            os.replace(pending,path)
            _fsync_directory(directory)
        finally:
            if os.path.exists(pending):os.unlink(pending)


def _clear_recovery_journals(t, ident):
    directory=t.BASE/'rebuild-journals'
    for path in directory.glob(ident+'-*.json'):
        path.unlink(missing_ok=True)


def pending_update(t, ident):
    if not isinstance(ident,str) or not t.ID.fullmatch(ident):raise ValueError('invalid tunnel id')
    path=_pending_path(t,ident)
    try:state=json.loads(path.read_text())
    except FileNotFoundError:return None
    if not isinstance(state,dict) or state.get('id')!=ident or not isinstance(state.get('desired'),dict):
        raise RuntimeError('Pending tunnel update record is invalid; inspect the protected recovery data before retrying.')
    return state


def pending_summary(t, ident):
    state=pending_update(t,ident)
    if state is None:return {'pending':False,'id':ident}
    visible=('transport','mode','role','outer_local','outer_peer','peer','listen','endpoint',
             'inner_local','inner_peer','tun_local','tun_remote','local_ip','peer_ip','interface')
    desired={sid:{key:cfg[key] for key in visible if key in cfg}
             for sid,cfg in state['desired'].items() if isinstance(cfg,dict)}
    return {'pending':True,'id':ident,'operation':state.get('operation'),
            'servers':state.get('servers',[]),'phase':state.get('phase'),
            'updated_at':state.get('updated_at'),'error':state.get('error'),
            'rollback_errors':state.get('rollback_errors',[]),'desired':desired}


def annotate_inventory(t, items):
    """Attach safe desired-state metadata without replacing live/config fields."""
    directory=t.BASE/'pending-tunnel-updates'
    pending={}
    try:paths=list(directory.glob('*.json'))
    except OSError:paths=[]
    for path in paths:
        ident=path.stem
        if not t.ID.fullmatch(ident):continue
        try:summary=pending_summary(t,ident)
        except (OSError,ValueError,RuntimeError,TypeError,json.JSONDecodeError):continue
        if summary.get('pending'):pending[ident]=summary
    annotated=[]
    for item in items:
        row=dict(item)
        state=pending.get(str(row.get('id','')))
        server_id=str(row.get('server_id') or 'local')
        if not state or server_id not in state['desired']:
            annotated.append(row);continue
        row['desired_update']={
            'pending':True,'applied':False,'phase':state['phase'],
            'runtime_state':'not_verified_up',
            'desired_config':state['desired'][server_id],
            'desired_by_server':state['desired'],'servers':state['servers']}
        annotated.append(row)
    return annotated


def retry_pending(t, ident):
    state=pending_update(t,ident)
    if state is None:raise ValueError('No pending tunnel update exists for this ID.')
    servers={item['id']:item for item in t.server_rows()}
    fallback={}
    for sid in state.get('servers',[]):
        if sid=='local':
            if not t.find(ident):fallback[sid]=state['previous'][sid]
            continue
        inventory=t.server_remote(servers[sid],{'op':'list'})
        if not isinstance(inventory,dict) or not isinstance(inventory.get('items'),list):
            raise RuntimeError(f'Could not verify the current tunnel inventory on {sid}; desired config remains pending.')
        if not any(item.get('id')==ident for item in inventory['items'] if isinstance(item,dict)):
            fallback[sid]=state['previous'][sid]
    return rebuild(t,ident,state.get('servers'),state['desired'],'update',previous_configs=fallback)


def rebuild(t, ident, server_ids, configs=None, operation='restart', *, previous_configs=None):
    if not isinstance(ident,str) or not t.ID.fullmatch(ident):raise ValueError('invalid tunnel id')
    if operation not in ('restart','update'):raise ValueError('invalid rebuild operation')
    if not isinstance(server_ids,list) or any(not isinstance(sid,str) for sid in server_ids) or len(server_ids)!=2 or len(set(server_ids))!=2:
        raise ValueError('Exactly two different managed tunnel endpoints are required.')
    servers={s['id']:s for s in t.server_rows()}
    if any(not isinstance(sid,str) or (sid!='local' and sid not in servers) for sid in server_ids):
        raise ValueError('Both tunnel endpoints must be managed servers.')
    if operation=='update' and (not isinstance(configs,dict) or set(configs)!=set(server_ids)):
        raise ValueError('Updated configurations for both tunnel endpoints are required.')
    def call(sid,op,config=None):
        if sid=='local':
            if op=='config':return t.tunnel_config(ident)
            if op=='validate':return t.validate_tunnel_config(config)
            if op=='delete':return t.remove_tunnel_endpoint(ident,for_rebuild=True)
            if op=='restart':return t.privileged({'op':'pango','id':ident,'action':'restart'})
            if op=='create' and config.get('transport')=='pango':return t.create_pango_endpoint(config,replace=True)
            return t.create_instance(config) if config['transport']=='backhaul' else t.create_native(config)
        if op=='restart' and config is None:
            payload={'op':'pango','id':ident,'action':'restart'}
            result=t.server_remote(servers[sid],payload)
            if isinstance(result,dict) and result.get('ok') is False:raise RuntimeError(result.get('error') or result.get('output') or 'restart failed')
            return result
        if op=='create' and config.get('transport')=='pango':
            result=t.server_remote(servers[sid],{'op':'pango','id':ident,'action':'create','config':config,'replace':True})
            if isinstance(result,dict) and result.get('ok') is False:raise RuntimeError(result.get('error') or result.get('output') or 'create failed')
            return result
        payload={'op':op,'id':ident}
        if config is not None:payload['data']=config
        if op=='delete':
            inventory=t.server_remote(servers[sid],{'op':'list'})
            if not isinstance(inventory,dict) or not isinstance(inventory.get('items'),list):
                raise RuntimeError('Could not inspect remote endpoint before removal')
            if not any(item.get('id')==ident for item in inventory['items'] if isinstance(item,dict)):
                return {'ok':True,'already_removed':True}
            payload={'op':'operate','id':ident,'action':'delete'}
            if previous[sid].get('transport')=='backhaul':payload['for_rebuild']=True
        result=t.server_remote(servers[sid],payload)
        if isinstance(result,dict) and result.get('ok') is False:
            raise RuntimeError(result.get('error') or result.get('output') or op+' failed')
        return result
    with t.NATIVE_PAIR_LOCK:
        # Read and validate *all* endpoints before the first destructive call.
        previous={sid:(previous_configs[sid] if previous_configs and sid in previous_configs
                       else call(sid,'config')) for sid in server_ids}
        if any((previous[sid] or {}).get('transport')=='backpack' for sid in server_ids):
            if (operation!='restart' or configs is not None or not all(
                (previous[sid] or {}).get('transport')=='backpack' for sid in server_ids)):
                raise ValueError('BackPack pilot supports restart, not in-place edits')
            for sid in server_ids:
                if previous[sid].get('backpack_peer_server')!=next(other for other in server_ids if other!=sid):
                    raise ValueError('BackPack tunnel endpoints do not match')
            for sid in startup_order(previous):
                payload={'op':'backpack','id':ident,'action':'restart'}
                r=t.privileged(payload) if sid=='local' else t.server_remote(servers[sid],payload)
                if not isinstance(r,dict) or not r.get('ok'):
                    raise RuntimeError(f'BackPack restart unconfirmed on {sid}')
            return {'ok':True,'id':ident,'operation':'restart','servers':server_ids,'lifecycle':'systemd-restart'}
        if operation=='restart' and configs is None and all((previous[sid] or {}).get('transport')=='pango' for sid in server_ids):
            for sid in server_ids:call(sid,'restart')
            return {'ok':True,'id':ident,'operation':'restart','servers':server_ids,'lifecycle':'systemd-restart'}
        if configs and all(configs[sid].get('transport')=='backhaul' and configs[sid].get('carrier')=='tun' for sid in server_ids) and any(not configs[sid].get('tun_local') or not configs[sid].get('tun_remote') for sid in server_ids):
            interface,local,peer=t.allocate_pair_resources([t.allocation_snapshot(sid,servers) for sid in server_ids],prefix='bh')
            configs={sid:dict(configs[sid]) for sid in server_ids}
            configs[server_ids[0]].update(tun_name=interface,tun_local=local,tun_remote=peer)
            configs[server_ids[1]].update(tun_name=interface,tun_local=peer,tun_remote=local)
        desired={sid:t.normalize_rebuild_config(ident,(configs or previous)[sid],previous[sid]) for sid in server_ids}
        a,b=[desired[sid] for sid in server_ids]
        if a['transport']=='pango' and (a.get('pango_transport')!=b.get('pango_transport') or a.get('pango_type')!=b.get('pango_type')):
            raise ValueError('Both Pango endpoints must use the same mode and transport')
        if a['transport']!=b['transport']:raise ValueError('Both tunnel endpoints must use the same transport')
        if a['transport'] in ('backhaul','openvpn','ipsec-ikev2','ipsec-esp-udp'):
            roles={cfg.get('role',cfg.get('mode')) for cfg in (a,b)}
            if roles!={'client','server'}:raise ValueError('The tunnel needs one responder and one initiator')
        for left,right in (('inner_local','inner_peer'),('tun_local','tun_remote'),('local_ip','peer_ip')):
            if all(cfg.get(key) for cfg in (a,b) for key in (left,right)):
                if ipaddress.ip_interface(a[left]).ip!=ipaddress.ip_interface(b[right]).ip or ipaddress.ip_interface(a[right]).ip!=ipaddress.ip_interface(b[left]).ip:
                    raise ValueError('Local and peer addresses must be inverse on the two endpoints')
        if a['transport']=='backhaul' and any(a.get(key,'tcp' if key=='tun_carrier' else 'tun')!=b.get(key,'tcp' if key=='tun_carrier' else 'tun') for key in ('carrier','tun_carrier')):raise ValueError('Both Backhaul peers must use the same carrier')
        for key in ('psk','preshared_key'):
            if a.get(key) and b.get(key) and a[key]!=b[key]:raise ValueError('The peers must use the same shared key')
        for sid in server_ids:call(sid,'validate',desired[sid])
        journal_dir=t.BASE/'rebuild-journals';journal_dir.mkdir(mode=0o700,parents=True,exist_ok=True);os.chmod(journal_dir,0o700)
        _fsync_directory(t.BASE)
        journal=journal_dir/(ident+'-'+secrets.token_hex(8)+'.json')
        state={'id':ident,'operation':operation,'servers':server_ids,'previous':previous,'desired':desired,'phase':'prepared'}
        def checkpoint(phase):
            state['phase']=phase
            with tempfile.NamedTemporaryFile('w',dir=journal_dir,delete=False) as f:
                pending=f.name
                try:
                    os.fchmod(f.fileno(),0o600)
                    json.dump(state,f);f.flush();os.fsync(f.fileno())
                    os.replace(pending,journal)
                    _fsync_directory(journal_dir)
                finally:
                    if os.path.exists(pending):os.unlink(pending)
        checkpoint('prepared')
        pending=None
        if operation=='update':
            pending={'id':ident,'operation':'update','servers':server_ids,'previous':previous,
                     'desired':desired,'phase':'applying','updated_at':int(time.time())}
            _write_pending(t,ident,pending)
        touched=[];created=[];blocked_stop=None
        try:
            for sid in server_ids:
                touched.append(sid)
                checkpoint('removing:'+sid)
                try:call(sid,'delete')
                except Exception as error:
                    if native_stop_unconfirmed(error):blocked_stop=sid
                    raise
            checkpoint('both_removed')
            for sid in startup_order(desired):
                checkpoint('creating:'+sid)
                call(sid,'create',desired[sid]);created.append(sid)
            checkpoint('complete')
        except Exception as error:
            # Clean attempted new endpoints before restoring saved configs. Never
            # delete shared secrets: the original credentials are reused.
            rollback_errors=[];ready=[]
            for sid in touched:
                if sid==blocked_stop:
                    # The old profile is still on the host. A second stop or
                    # recreate during an unconfirmed kernel stop is unsafe.
                    rollback_errors.append(sid+': '+str(error))
                    continue
                try:
                    current=(t.find(ident) if sid=='local' else
                             next((x for x in t.server_remote(servers[sid],{'op':'list'}).get('items',[]) if x.get('id')==ident),None))
                    if current:call(sid,'delete')
                    ready.append(sid)
                except Exception as rollback:rollback_errors.append(sid+': '+str(rollback))
            for sid in startup_order(previous):
                if sid not in ready:continue
                try:call(sid,'create',t.normalize_rebuild_config(ident,previous[sid],previous[sid]))
                except Exception as rollback:rollback_errors.append(sid+': '+str(rollback))
            if rollback_errors:
                state['rollback_errors']=rollback_errors;checkpoint('rollback_incomplete')
                suffix='بازگردانی ناقص بود: '+' | '.join(rollback_errors)+'. نسخهٔ پشتیبان: '+str(journal)
            else:
                journal.unlink(missing_ok=True)
                suffix='تنظیمات قبلی هر دو سمت بازگردانده شد.'
            if pending is not None:
                pending.update(phase='rollback_incomplete' if rollback_errors else 'runtime_failed',
                               error=str(error)[:1200],rollback_errors=rollback_errors,
                               updated_at=int(time.time()))
                _write_pending(t,ident,pending)
                suffix+=' تنظیم IP دلخواه برای سرور مرکزی امن ذخیره شد؛ وضعیت تونل ممکن است ناقص باشد و بالا بودن آن تأیید نشده است. پس از رفع خطا می‌توان با /api/v1/tunnels/'+ident+'/retry-update دوباره اعمال کرد.'
            raise RuntimeError('بازسازی تونل ناموفق بود: '+str(error)+' · '+suffix) from error
        journal.unlink(missing_ok=True)
        if operation=='update':
            _pending_path(t,ident).unlink(missing_ok=True)
            _clear_recovery_journals(t,ident)
        return {'ok':True,'id':ident,'operation':operation,'servers':server_ids,
                'lifecycle':'remove-both-then-create','startup_order':startup_order(desired)}
