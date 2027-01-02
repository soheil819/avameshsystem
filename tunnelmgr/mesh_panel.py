"""Session-scoped panel actions. Network changes are serialized by the caller."""
import secrets

import mesh_identity as identity
import mesh_wg_enrollment as wg
import mesh_removal as removal


class Notice(ValueError):
    pass


def live(p):
    return wg.roster(p.server_rows(),p.BASE)


def path_digest(plan,evidence):
    rows=[(ident,sid,vars(path)) for (ident,sid),path in sorted(evidence.items())]
    links=sorted((l['id'],s,end['tunnel_id']) for l in plan['links'] for s,end in l['underlay'].items())
    membership=sorted((n['id'],n['mesh_ip']) for n in plan['nodes'])
    return removal.digest([membership,links,rows,plan['address_pools']])


def snapshot(p,nodes,scope):
    servers={s['id']:dict(s,_wg_pinned=True) for s in p.server_rows()}
    result={}
    for node in nodes:
        try:
            rows=p._routed_mesh_profile_snapshot(node.name,servers,phase='maintenance.review')
        except Exception:
            raise Notice(node.name+' — خواندن مالکیت پروفایل‌ها ممکن نشد.') from None
        prefix='rmesh-wg-' if scope=='active' else 'rmesh-ipsec-'
        result[node.name]={k:v['config'] for k,v in rows.items() if k.startswith(prefix)}
    if scope=='active' and any(result.values()):
        from mesh_wg_reconcile import installed_generation,compute_updates
        leases,edges=installed_generation(result)
        compute_updates(leases,edges,set(edges))
    return result


def ready(p,nodes):
    configs=snapshot(p,nodes,'active')
    if any(configs.values()):
        return dict(mode='existing',digest=removal.digest(configs),excluded_nodes=sorted(sid for sid,rows in configs.items() if not rows))
    try:
        plan,_,evidence,_=p.routed_mesh_wireguard_preflight(material=True,static=True)
    except Exception as error:
        # Only the controller's translated, bounded readiness messages can reach this view.
        if ' — ' in str(error) and set(str(error).split(' — ')[0].split(' ↔ ')) <= ({n.name for n in nodes}|{'Core (local)'}):
            raise Notice(str(error)[:230]) from None
        raise Notice('مسیرهای خصوصی و اتصال دو سر تونل‌های پایه تأیید نشدند.') from None
    return dict(mode='fresh',digest=path_digest(plan,evidence),endpoints=len(evidence),
                excluded_nodes=plan.get('excluded_nodes',[]))


def node_action(p,node,plan,action):
    req=dict(op='mesh-removal',id='mesh',action=action,node=node.name,
             digest=plan['digests'][node.name],transaction=plan['transaction'],
             scope=plan['scope'],version=wg.rpc.VERSION)
    removal.validate(req)
    if node.name=='local':
        return p.privileged(req,timeout=240)
    return wg._ssh(node,wg.RELAY,req,250)


def preview(p,nodes,scope,transaction):
    data=snapshot(p,nodes,scope)
    plan=dict(transaction=transaction,scope=scope,digests={k:removal.digest(v) for k,v in data.items()})
    rows=[]
    for node in nodes:
        items=sorted(data[node.name])
        row=dict(id=node.name,host=node.host,items=items,state='empty')
        try:
            result=node_action(p,node,plan,'inspect')
            if result.get('state')!='ready' or type(result.get('boot')) is not bool:
                raise ValueError()
            if items:
                row.update(state='ready',boot=result['boot'])
        except Exception:
            row.update(state='blocked')
        rows.append(row)
    plan['nodes']=rows
    return plan


def execute(p,nodes,plan,authorized,restore=False):
    rows={r['id']:dict(r,state='untouched' if r['items'] else 'empty') for r in plan['nodes']}
    def attempt(node,action):
        try:
            return node_action(p,node,plan,action)['state']
        except Exception:
            return 'uncertain'
    completed=[]
    failed=False
    for node in nodes:
        row=rows[node.name]
        if not row['items']:
            continue
        try:
            if not authorized() or live(p)!=nodes:
                raise ValueError()
        except Exception:
            failed=True
            break
        state=attempt(node,'restore' if restore else 'remove')
        expected='restored' if restore else 'removed'
        if state!=expected:
            failed=True
            row['state']='restored' if state=='restored' else 'uncertain'
            if restore:
                continue
            if state!='restored':
                completed.append(node)
            break
        completed.append(node)
        row['state']=state
    if failed and not restore:
        for node in reversed(completed):
            rows[node.name]['state']='restored' if attempt(node,'restore')=='restored' else 'uncertain'
    return dict(nodes=list(rows.values()),result='interrupted' if failed else ('restored' if restore else 'removed'))


def dispatch(p,action,body,session,authorized):
    manager=p.MESH_CONSENT
    if action in ('identities','trust','trustfile'):
        def current():
            return identity.plan(p.server_rows(),p.BASE)
        try:
            nodes=current()
            if action=='identities' and not body:
                rows=[dict(id=n.name,host=n.host,unknown=n.pin=='pending',via=n.jump.name if n.jump else '')
                      for n in nodes]
                result={'nodes':rows}
                if any(r['unknown'] for r in rows):
                    result['ticket']=manager.issue(session,'trust',nodes)
                return result
            if action=='trustfile':
                if set(body)=={'known_hosts'}:
                    supplied=identity.trusted_file(nodes,body['known_hosts'])
                    rows=[dict(id=n.name,host=n.host,state=('known' if n.pin!='pending' else
                              'matched' if n.name in supplied else 'missing')) for n in nodes]
                    return dict(nodes=rows,ticket=manager.issue(session,'trustfile',nodes,supplied) if supplied else None)
                if set(body)=={'ticket','confirm'}:
                    supplied=manager.take(session,'trustfile',body,nodes)
                    identity.enroll(nodes,supplied,current,p.privileged,authorized,partial=True)
                    return dict(ok=True,registered=len(supplied),remaining=sum(n.pin=='pending' for n in current()))
            if action=='trust' and set(body)=={'ticket','confirm','fingerprints'}:
                manager.take(session,action,body,nodes)
                return identity.enroll(nodes,body['fingerprints'],current,p.privileged,authorized)
        except Exception as error:
            if action=='trustfile':
                if isinstance(error,ValueError) and str(error)==wg.STALE:
                    raise
                raise Notice('تطبیق فایل اعتماد با نود یا واسطه تأیید نشد. هیچ کلیدی جایگزین نمی‌شود.') from None
            raise Notice('کلید یا نشانی ثبت‌شده، هویت مدیریتی و اثر انگشت مستقل مقصد و واسطه را بررسی کنید. کلید قبلی تعویض نمی‌شود.') from None
        raise ValueError(wg.STALE)
    nodes=live(p)
    bad=next((n for n in nodes if n.problem),None)
    if bad:
        raise Notice(bad.name+' — ابتدا هویت میزبان را از مسیر ساخت مش تأیید کنید.')
    if action=='ready':
        digest=wg.generation(nodes)
        if not body:
            pass
        elif set(body)=={'generation'} and isinstance(body['generation'],str):
            if body['generation']!=digest:
                raise ValueError(wg.STALE)
        elif set(body)=={'ticket','generation','confirm'} and isinstance(body['generation'],str):
            expected=manager.take(session,'ready',body,nodes)
            if body['generation']!=digest or expected!=digest:
                raise ValueError(wg.STALE)
        else:
            raise ValueError(wg.STALE)
        states=wg.inspect(nodes,'inspect',digest,p.privileged)
        if any(s['state']!='enabled' for s in states.values()):
            raise Notice('مجوز یا سازگاری یکی از نودها تغییر کرده است. دوباره بررسی کنید.')
        approval=ready(p,nodes)
        if live(p)!=nodes or wg.generation(nodes)!=digest or not authorized():
            raise ValueError(wg.STALE)
        return dict(mode=approval['mode'],endpoints=approval.get('endpoints',0),excluded_nodes=approval.get('excluded_nodes',[]),
                    generation=digest,nodes=wg.report(nodes,states),
                    ticket=manager.issue(session,'build',nodes,(digest,approval)))
    if action=='build' and set(body) in ({'ticket','confirm'},{'ticket','confirm','generation'}):
        approval=manager.take(session,'build',body,nodes)
        digest=wg.generation(nodes)
        if ('generation' in body and body['generation']!=approval[0]) or approval[0]!=digest or not authorized():
            raise ValueError(wg.STALE)
        manager.reviews.clear()
        manager.pending.clear()
        return p.ROUTED_MESH_APPLY_OPERATION.start(session['name'],approval=approval)
    if action=='preview' and set(body)=={'scope'} and body['scope'] in removal.SCOPES:
        plan=preview(p,nodes,body['scope'],secrets.token_hex(32))
        rows=plan['nodes']
        result={'nodes':rows}
        if any(r['items'] for r in rows) and not any(r['state']=='blocked' for r in rows):
            result['ticket']=manager.issue(session,'remove',nodes,plan)
        return result
    if action in ('remove','restore') and set(body)=={'ticket','confirm','scope'}:
        plan=manager.take(session,action,body,nodes)
        if body['scope']!=plan['scope']:
            raise ValueError(wg.STALE)
        if action=='remove' and preview(p,nodes,plan['scope'],plan['transaction'])!=plan:
            raise ValueError(wg.STALE)
        manager.pending.clear()
        manager.reviews.clear()
        result=execute(p,nodes,plan,authorized,action=='restore')
        if result['result']=='removed':
            result['undo']=manager.issue(session,'restore',nodes,plan)
        return result
    raise ValueError(wg.STALE)
