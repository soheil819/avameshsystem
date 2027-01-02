"""Explicit, session-approved native pair operations for the panel assistant."""
from contextlib import ExitStack
from hashlib import sha256
import ipaddress
import json
import os
import re
import tempfile
import zlib

import ai_access as ai
import tunnel_lifecycle
from mesh_wg_reconcile import base_profile_id

OPERATIONS = ("tunnel.delete", "tunnel.rebuild")
NATIVE = ai.TRANSPORTS - {"backhaul","pango"}


class PreviewBusy(ai.Invalid):
    """All network mutations are still ahead of the lock check."""


def validate(raw, aliases, allowed):
    # Reuse the exact two-node/id checks, without extending external Bearer grants.
    importable = ai.validate({**raw,"operation":"tunnel.delete"},allowed,aliases)
    return {**importable,"operation":raw["operation"]}


def ip(value):
    try:
        return ipaddress.ip_interface(value).ip
    except (ValueError,TypeError):
        return None


def counterpart(left,right,transport):
    paired = 0
    for local,peer in (("outer_local","outer_peer"),("inner_local","inner_peer")):
        values = [ip(cfg.get(k)) for cfg in (left,right) for k in (local,peer)]
        if all(v is not None for v in values):
            a,b,c,d=values
            ai.require(a!=b and a==d and b==c,"tunnel_endpoints_do_not_match",409)
            paired+=1
    ai.require(paired,"tunnel_endpoints_do_not_match",409)
    if transport=="l2tpv3":
        for local,peer in (("tunnel_id","peer_tunnel_id"),("session_id","peer_session_id")):
            a,b,c,d=(cfg.get(k) for cfg in (left,right) for k in (local,peer))
            ai.require(all(type(v) is int and v>0 for v in (a,b,c,d)) and a==d and b==c,
                       "tunnel_endpoints_do_not_match",409)


def checked_pair(p, params, servers):
    ident=params["id"]
    nodes=sorted((params["node_a"],params["node_b"]))
    ai.require(ident and not ident.startswith(("rmesh-","mesh-","amw")),
               "protected_tunnel",409)
    ai.require(all(sid=="local" or sid in servers for sid in nodes),"node_out_of_scope",403)
    ai.require(tunnel_lifecycle.pending_update(p,ident) is None,"tunnel_update_pending",409)
    configs={}
    try:
        for sid in nodes:
            configs[sid]=p.tunnel_config(ident) if sid=="local" else p.server_remote(
                servers[sid],{"op":"config","id":ident})
    except Exception:
        raise ai.Invalid(409,"tunnel_pair_not_verified") from None
    ai.require(all(type(c) is dict and c.get("id")==ident for c in configs.values()),
               "tunnel_pair_not_verified",409)
    transport=configs[nodes[0]].get("transport")
    ai.require(isinstance(transport,str) and transport in NATIVE and all(
        c.get("transport")==transport and c.get("kind")==transport for c in configs.values()),
        "native_tunnel_pair_required",409)
    for cfg in configs.values():
        interface=cfg.get("interface")
        ai.require(isinstance(interface,str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,14}",interface)
                   and interface!="lo" and not interface.startswith(("amw","rmesh","mesh")),
                   "protected_tunnel",409)
    counterpart(*configs.values(),transport)
    try:
        signature=sha256(json.dumps(configs,sort_keys=True,separators=(",",":")).encode()).hexdigest()
    except (TypeError,ValueError):
        raise ai.Invalid(409,"tunnel_pair_not_verified") from None
    return transport, configs, signature


def unused(p, ident, servers, configs):
    for rule in p.forward_rows():
        if rule.get("server_id","local") not in configs:
            continue
        peers={ip(configs[rule.get("server_id","local")].get(key)) for key in ("inner_peer","outer_peer")} - {None}
        ai.require(not any(b.get("tunnel_id")==ident or ip(b.get("address")) in peers
                           for b in rule.get("backends",[]) if isinstance(b,dict)),
                   "tunnel_used_by_forward",409)
    wg_id=base_profile_id(ident)
    legacy_id="rmesh-link-"+format(zlib.crc32(ident.encode())&0xffffff,"06x")
    for sid,cfg in configs.items():
        try:
            rows=p._routed_mesh_profile_snapshot(sid,servers,include_status=False,phase="assistant_tunnel_delete")
        except Exception:
            raise ai.Invalid(409,"mesh_dependency_not_verified") from None
        ai.require(type(rows) is dict,"mesh_dependency_not_verified",409)
        ai.require(wg_id not in rows and legacy_id not in rows,"tunnel_used_by_mesh",409)
        for entry in rows.values():
            item=entry.get("config") if type(entry) is dict else None
            ai.require(type(item) is dict,"mesh_dependency_not_verified",409)
            for k in ("base_local","base_peer"):
                value=item.get(k)
                ai.require(not (type(value) is dict and value.get("device")==cfg["interface"]),
                           "tunnel_used_by_mesh",409)
            addresses={ip(cfg.get(k)) for k in ("inner_local","inner_peer")} - {None}
            ai.require(not any(ip(item.get(k)) in addresses for k in ("outer_peer","local_underlay","remote_underlay")),
                       "tunnel_used_by_mesh",409)


def prepare(p, action, servers):
    params=action["parameters"]
    transport,configs,signature=checked_pair(p,params,servers)
    if action["operation"]=="tunnel.delete":
        unused(p,params["id"],servers,configs)
    return {**params,"transport":transport}, {"operation":action["operation"],"parameters":params,"signature":signature}


def recovery_note(p,ident,configs):
    path=p.BASE/"assistant-tunnel-removal"
    path.mkdir(mode=0o700,parents=True,exist_ok=True)
    os.chmod(path,0o700)
    fd,name=tempfile.mkstemp(prefix=ident+"-",suffix=".json",dir=path)
    try:
        with os.fdopen(fd,"w") as file:
            json.dump({"id":ident,"saved_endpoints":configs},file)
            file.flush()
            os.fsync(file.fileno())
        tunnel_lifecycle._fsync_directory(path)
    except BaseException:
        os.unlink(name)
        raise
    return name


def apply(p, preview, private, aliases):
    params=private["parameters"]
    ident=params["id"]
    operation=private["operation"]
    ai.require(operation==preview["operation"] and operation in OPERATIONS,"tunnel_preview_changed",409)
    # Nonblocking acquisition avoids entangling existing Mesh/HAProxy locks.
    with ExitStack() as release:
        for lock in (p.ROUTED_MESH_APPLY_LOCK,p.NATIVE_PAIR_LOCK,p.FORWARD_LOCK):
            if not lock.acquire(blocking=False):
                raise PreviewBusy(409,"tunnel_change_busy")
            release.callback(lock.release)
        live_aliases,live_servers=ai.inventory(p)
        ai.require(live_aliases==aliases,"inventory_changed",409)
        transport, configs, signature=checked_pair(p,params,live_servers)
        ai.require(preview["parameters"]=={**params,"transport":transport}
                   and signature==private["signature"],"tunnel_changed_since_preview",409)
        if operation=="tunnel.rebuild":
            result=p.rebuild_tunnel_pair(ident,list(configs))
            if not isinstance(result,dict) or result.get("ok") is not True:
                raise RuntimeError("The controller did not confirm both endpoints")
        else:
            unused(p,ident,live_servers,configs)
            note=recovery_note(p,ident,configs)
            for sid in configs:
                result=(p.remove_tunnel_endpoint(ident) if sid=="local"
                        else p.server_remote(live_servers[sid],{"op":"operate","id":ident,"action":"delete"}))
                if not isinstance(result,dict) or result.get("ok") is not True or result.get("id")!=ident:
                    raise RuntimeError("Endpoint removal was not confirmed; recovery note retained")
            if "local" in configs:
                with p.db() as c:c.execute("DELETE FROM tunnel_speedtests WHERE id=?",(ident,))
            os.unlink(note)
    p.queue_mesh_reconcile("assistant-tunnel-changed:"+ident)
