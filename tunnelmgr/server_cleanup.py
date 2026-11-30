"""Plan cleanup of panel configuration owned by a removed managed server."""


def plan_forward_cleanup(server_id, rules, tunnel_ids=()):
    """Return per-listener HAProxy rules with removed-server references pruned."""
    tunnel_ids=set(tunnel_ids)
    desired_by_server={}
    updated=[]
    removed=[]
    grouped={}
    for rule in rules:
        owner=rule.get('server_id','local') or 'local'
        grouped.setdefault(owner,[]).append(rule)
        if owner==server_id:
            removed.append(rule['id'])
            continue
        backends=rule.get('backends',[])
        remaining=[backend for backend in backends if not (
            (backend.get('target_type')=='mesh' and backend.get('node_id')==server_id)
            or (backend.get('target_type','tunnel')=='tunnel' and backend.get('tunnel_id') in tunnel_ids)
        )]
        if len(remaining)==len(backends):
            continue
        if not remaining:
            removed.append(rule['id'])
            continue
        if rule.get('algorithm')=='first' and not any(backend.get('role','primary')=='primary' for backend in remaining):
            remaining[0]={**remaining[0],'role':'primary'}
        updated_rule={**rule,'backends':remaining}
        updated.append(updated_rule)
    changed_ids=set(removed)|{rule['id'] for rule in updated}
    for owner,owner_rules in grouped.items():
        if owner==server_id or any(rule['id'] in changed_ids for rule in owner_rules):
            desired_by_server[owner]=[
                next((item for item in updated if item['id']==rule['id']),rule)
                for rule in owner_rules if rule['id'] not in removed
            ]
    return {'desired_by_server':desired_by_server,'updated':updated,'removed':removed}


def server_proxy_forward_ids(server_id, proxy_forwards):
    return [item['id'] for item in proxy_forwards if item.get('server_id','local')==server_id]


def orphaned_server_ids(server_ids, rules):
    known=set(server_ids)|{'local'}
    orphaned=set()
    for rule in rules:
        owner=rule.get('server_id','local') or 'local'
        if owner not in known:
            orphaned.add(owner)
        for backend in rule.get('backends',[]):
            if backend.get('target_type')=='mesh':
                node=backend.get('node_id')
                if node and node not in known:
                    orphaned.add(node)
    return sorted(orphaned)
