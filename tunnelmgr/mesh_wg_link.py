"""AvaMesh-owned WireGuard link transaction, independent from strongSwan.

The caller supplies a privileged, checked command runner and owns a per-host
lock. Neither the existing base device nor its routing table is mutated.
"""
from __future__ import annotations

import base64
import ipaddress
import json
import re
from collections.abc import Callable

from mesh_wg_underlay import Underlay, compile_policy, overlay_mtu, verify_underlay, l2tp_link_candidate, kernel_l2tp_session


def _wg_key(key: str) -> str:
    try:
        raw = base64.b64decode(key, validate=True)
        if len(raw) != 32 or base64.b64encode(raw).decode() != key:
            raise ValueError
    except (ValueError, TypeError):
        raise ValueError("Invalid WireGuard key") from None
    return key


def _forward_guard_name(device):
    if not re.fullmatch(r"amw[a-f0-9]{8}", device):
        raise ValueError("Invalid managed overlay device")
    return "avam_" + device


def _install_forward_guard(call, device, pool):
    """Keep the per-link forwarding permission inside this Mesh's IPv4 pool."""
    table = _forward_guard_name(device)
    chain = f"inet {table} forward"
    marker = f'avamesh-forward:{device}'
    cmd = (
        f'create table inet {table} {{ comment "{marker}"; }}\n'
        f'add chain {chain} {{ type filter hook forward priority -5; policy accept; }}\n'
        f'add rule {chain} iifname "{device}" meta nfproto != ipv4 drop\n'
        f'add rule {chain} iifname "{device}" oifname != "amw*" drop\n'
        f'add rule {chain} iifname "{device}" ip saddr != {pool} drop\n'
        f'add rule {chain} iifname "{device}" ip daddr != {pool} drop\n'
    )
    # One atomic transaction: a conflicting table is never overwritten.
    call("nft", ("-f", "-"), data=cmd)


def _remove_forward_guard(call, device):
    table = _forward_guard_name(device)
    # "list tables" also works when upgrading from a pre-guard generation.
    inventory = json.loads(call("nft", ("-j", "list", "tables")))["nftables"]
    if not any(row.get("table", {}).get("family") == "inet"
               and row["table"].get("name") == table for row in inventory):
        return
    records = json.loads(call("nft", ("-j", "list", "table", "inet", table)))["nftables"]
    tables = [row["table"] for row in records if "table" in row]
    chains = [row["chain"] for row in records if "chain" in row]
    rules = [row["rule"] for row in records if "rule" in row]
    if (len(tables) != 1 or tables[0].get("comment") != f"avamesh-forward:{device}"
            or len(chains) != 1
            or any(chains[0].get(k) != v for k,v in
                   dict(name="forward", hook="forward", prio=-5, policy="accept", type="filter").items())
            or len(rules) != 4
            or any(row.keys() - {"metainfo","table","chain","rule"} for row in records)
            or any(rule.get("chain") != "forward" or rule.get("comment") is not None
                   or len(rule.get("expr",[])) != 3
                   or rule["expr"][0] != {"match":{"op":"==","left":{"meta":{"key":"iifname"}},"right":device}}
                   or rule["expr"][-1] != {"drop":None} for rule in rules)):
        raise ValueError("Refusing to remove a changed Mesh forwarding guard")
    call("nft", ("delete", "table", "inet", table))


def _enable_device_forwarding(call, device):
    # The knob lives and dies with this interface. Never change all/default,
    # the base interface, another VPN, or the host-wide ip_forward value.
    knob = f"net/ipv4/conf/{device}/forwarding"
    call("sysctl", ("-q", "-w", knob + "=1"))
    if call("sysctl", ("-n", knob)).strip() != "1":
        raise RuntimeError("Owned Mesh interface forwarding was not enabled")


def _check_base_path(ip, left):
    base_link=json.loads(ip("-json","-details","link","show","dev",left.device))
    base_addr=json.loads(ip("-json","-4","addr","show","dev",left.device))
    base_path=json.loads(ip("-json","-4","route","get",left.peer,"from",left.local))
    if any(len(rows)!=1 for rows in (base_link,base_addr,base_path)):
        raise ValueError("Base tunnel needs exactly one verified path")
    l2tp_attested=False
    if l2tp_link_candidate(base_link[0]):
        try:
            l2tp_attested=kernel_l2tp_session(json.loads(ip("-json","l2tp","show","session")),left.device)
        except (ValueError,RuntimeError,OSError):
            pass
    current=verify_underlay(left.device,left.local,left.peer,
                            link=base_link[0],address=base_addr[0],route=base_path[0],
                            l2tp_attested=l2tp_attested)
    if current!=left:
        raise ValueError("Base tunnel changed after the plan was formed")


def activate(*, call: Callable, overlay_id: str, left: Underlay, right: Underlay,
             inner_local: str, inner_peer: str, mesh_pool: str, slot: int, listen_port: int,
             peer_port: int, private_key: str, peer_key: str) -> str:
    """Create only a new owned link; never replace any existing device.

    `call(program, args, data=None)` must raise on error and return stdout.
    Inputs must come from a verified paired plan with both ends checked.
    """
    if not isinstance(overlay_id, str) or not re.fullmatch(r"amw[a-f0-9]{8}", overlay_id):
        raise ValueError("Invalid managed overlay device")
    if any(type(p) is not int or not 1 <= p <= 65535 for p in (listen_port, peer_port)):
        raise ValueError("Invalid WireGuard UDP port")
    private_key, peer_key = _wg_key(private_key), _wg_key(peer_key)
    local, peer = map(ipaddress.IPv4Interface, (inner_local, inner_peer))
    if (local.network.prefixlen != 31 or local.network != peer.network or local.ip == peer.ip
            or not any(local.network.subnet_of(ipaddress.IPv4Network(prefix))
                       for prefix in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))):
        raise ValueError("Overlay needs a distinct private /31 pair")
    pool=ipaddress.IPv4Network(mesh_pool, strict=True)
    if (not any(pool.subnet_of(ipaddress.IPv4Network(prefix))
                for prefix in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
            or pool.overlaps(local.network)
            or any(ipaddress.IPv4Address(endpoint) in pool for endpoint in (left.local,left.peer))):
        raise ValueError("Mesh pool must be private and disjoint from link endpoints")
    mtu = overlay_mtu(left,right)
    policy = compile_policy(left,slot)
    label = "avamesh-wg:" + overlay_id

    def ip(*args):
        return call("ip", args)

    devices = json.loads(ip("-json", "link", "show"))
    if any(row.get("ifname") == overlay_id for row in devices):
        raise ValueError("Overlay device already exists; preserve the active link")
    _check_base_path(ip,left)
    routes = sum((json.loads(ip("-json",family,"route","show","table","all"))
                  for family in ("-4","-6")), [])
    rules = sum((json.loads(ip("-json",family,"rule","show"))
                 for family in ("-4","-6")), [])
    if any(str(row.get("table")) == str(policy.table) for row in routes+rules):
        raise ValueError("Overlay routing table is already occupied")
    if any(row.get("priority") == policy.priority for row in rules):
        raise ValueError("Overlay rule priority is already occupied")

    config = (f"[Interface]\nPrivateKey = {private_key}\nListenPort = {listen_port}\n"
              f"FwMark = {policy.fwmark:#x}\n[Peer]\nPublicKey = {peer_key}\n"
              f"AllowedIPs = {peer.ip}/32, {pool}\n"
              f"Endpoint = {left.peer}:{peer_port}\n")
    installed = []
    created = False
    guarded = False
    try:
        # Also deny marked IPv6. An authenticated WireGuard peer can roam
        # and must not obtain a public IPv6 fallback path.
        v6_deny=("route","add","prohibit","default","table",str(policy.table))
        v6_rule=policy.install[-1]
        for family, step, inverse in (
            ("-6",v6_deny,("route","del",*v6_deny[2:])),
            ("-6",v6_rule,policy.remove[0]),
            *(("-4", step, inverse) for step, inverse in zip(policy.install, reversed(policy.remove))),
        ):
            ip(family, *step)
            installed.append((family,*inverse))
        paths = json.loads(ip("-json","-4","route","get",left.peer,"mark",hex(policy.fwmark)))
        if len(paths)!=1 or paths[0].get("dev")!=left.device or paths[0].get("prefsrc")!=left.local:
            raise ValueError("Marked WireGuard route does not use its base tunnel")
        ip("link", "add", overlay_id, "type", "wireguard")
        created = True
        ip("link", "set", "dev", overlay_id, "alias", label)
        call("wg", ("setconf",overlay_id,"/dev/stdin"), data=config)
        # No private key or raw wg stderr is intentionally returned.
        ip("-4","addr","add",str(local),"dev",overlay_id)
        _install_forward_guard(call, overlay_id, pool)
        guarded = True
        _enable_device_forwarding(call, overlay_id)
        ip("link","set","dev",overlay_id,"mtu",str(mtu),"up")
    except Exception:
        if created:
            try:
                ip("link","del","dev",overlay_id)
            except Exception:
                # The marked device may still exist. Fail closed and preserve
                # installed policy instead of reopening the fallback path.
                raise RuntimeError("Overlay cleanup failed; private routing policy retained") from None
        cleanup_failed=False
        if guarded:
            try:
                _remove_forward_guard(call, overlay_id)
            except Exception:
                cleanup_failed=True
        for inverse in reversed(installed):
            try:
                ip(*inverse)
            except Exception:
                cleanup_failed=True
        if cleanup_failed:
            raise RuntimeError("Overlay activation failed and policy cleanup needs attention") from None
        raise RuntimeError("Overlay activation failed; newly created resources were removed") from None
    return label


def deactivate(*, call: Callable, overlay_id: str, left: Underlay, slot: int, inspect_only=False) -> bool:
    """Remove a verified owned device and only its exact routing-policy rows."""
    if not isinstance(overlay_id, str) or not re.fullmatch(r"amw[a-f0-9]{8}", overlay_id):
        raise ValueError("Invalid managed overlay device")
    policy=compile_policy(left,slot)
    label="avamesh-wg:"+overlay_id

    def ip(*args):
        return call("ip",args)

    links=json.loads(ip("-json","-details","link","show"))
    owned=[row for row in links if row.get("ifname")==overlay_id]
    if not owned:
        return False
    if (len(owned)!=1 or owned[0].get("ifalias")!=label
            or (owned[0].get("linkinfo") or {}).get("info_kind")!="wireguard"):
        raise ValueError("Refusing to stop a device not owned by AvaMesh")
    mark=call("wg",("show",overlay_id,"fwmark")).strip()
    if mark!=hex(policy.fwmark):
        raise ValueError("Overlay fwmark differs from the owned routing policy")

    commands=[]
    for family in ("-4","-6"):
        rules=json.loads(ip("-json",family,"rule","show"))
        routes=json.loads(ip("-json",family,"route","show","table","all"))
        candidates=[row for row in rules if (row.get("priority")==policy.priority
                                            or str(row.get("table"))==str(policy.table))]
        expected=[row for row in candidates if (row.get("priority")==policy.priority
                    and str(row.get("table"))==str(policy.table)
                    and row.get("fwmark")==hex(policy.fwmark)
                    and row.get("fwmask","0xffffffff")=="0xffffffff")]
        if len(candidates)!=1 or len(expected)!=1:
            raise ValueError("Routing-policy ownership no longer matches the running overlay")
        commands.append((family,*policy.remove[0]))
        entries=[row for row in routes if str(row.get("table"))==str(policy.table)]
        deny=[row for row in entries if row.get("dst")=="default" and row.get("type")=="prohibit"]
        peer=[row for row in entries if (family=="-4"
               and row.get("dst") in {left.peer,left.peer+"/32"}
               and row.get("dev")==left.device and row.get("prefsrc")==left.local
               and row.get("type","unicast")=="unicast"
               and not row.get("gateway") and not row.get("nexthops"))]
        if len(deny)!=1 or len(peer)>1 or len(entries)!=len(deny)+len(peer):
            raise ValueError("Refusing to remove unrelated routes in the overlay table")
        if peer:
            commands.append((family,*policy.remove[1]))
        commands.append((family,*policy.remove[2]))
    if inspect_only:
        return True
    # Never reopen the default path on a still-running WireGuard interface.
    ip("link","del","dev",overlay_id)
    for command in commands:
        ip(*command)
    _remove_forward_guard(call, overlay_id)
    return True

def restore_peer_route(*, call, overlay_id, left, slot, peer_key, listen_port, peer_port):
    """Restore only the owned IPv4 peer route after a native carrier returns."""
    if not deactivate(call=call,overlay_id=overlay_id,left=left,slot=slot,inspect_only=True):
        return False
    if (call("wg",("show",overlay_id,"peers")).split()!=[peer_key]
            or call("wg",("show",overlay_id,"listen-port")).strip()!=str(listen_port)
            or call("wg",("show",overlay_id,"endpoints")).split()!=[peer_key,f"{left.peer}:{peer_port}"]):
        raise ValueError("Running WireGuard endpoint differs from the saved private path")
    policy=compile_policy(left,slot)
    table=str(policy.table)

    def ip(*args):
        return call("ip",args)

    entries=json.loads(ip("-json","-4","route","show","table",table))
    # Inspection already proved all rows are owned. Only a sole prohibit
    # default qualifies for an addition; never replace any existing route.
    if len(entries)!=1 or entries[0].get("dst")!="default" or entries[0].get("type")!="prohibit":
        return False
    _check_base_path(ip,left)
    ip("-4",*policy.install[1])
    try:
        path=json.loads(ip("-json","-4","route","get",left.peer,"mark",hex(policy.fwmark)))
        if (len(path)!=1 or str(path[0].get("table"))!=table
                or path[0].get("dev")!=left.device or path[0].get("prefsrc")!=left.local
                or any(path[0].get(k) for k in ("gateway","via","nexthops"))):
            raise ValueError("Restored mark does not use the verified base path")
    except Exception:
        ip("-4",*policy.remove[1])
        raise
    return True
