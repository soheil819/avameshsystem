"""Controller for the first BackPack TUN pilot. Mesh admission is handled by its own planner."""
import base64
import datetime
import ipaddress
import re
import secrets
import uuid

from backpack_catalog import HOSTNAME, active, unencrypted
PUBLIC = ("backpack_carrier", "tun_name", "tun_local", "tun_remote", "tun_mtu",
          "listen_port", "mode", "backpack_peer_server")
DNS_NAMES = {"server": "dial.bp.internal", "client": "listen.bp.internal"}


def credentials(masque_host=None, dns_name=None):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
    now = datetime.datetime.now(datetime.timezone.utc)
    root = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "AvaMesh BackPack pair")])

    def builder(subject, key):
        return (x509.CertificateBuilder().subject_name(subject).issuer_name(name)
                .public_key(key.public_key()).serial_number(x509.random_serial_number())
                .not_valid_before(now-datetime.timedelta(minutes=5))
                .not_valid_after(now+datetime.timedelta(days=365)))

    ca = (builder(name, root).add_extension(x509.BasicConstraints(ca=True, path_length=0), True)
          .sign(root, hashes.SHA256()).public_bytes(serialization.Encoding.PEM).decode())
    result = {}
    for mode, dns in DNS_NAMES.items():
        key = ec.generate_private_key(ec.SECP256R1())
        usage = ExtendedKeyUsageOID.CLIENT_AUTH if mode == "server" else ExtendedKeyUsageOID.SERVER_AUTH
        cert = (builder(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, dns)]), key)
                .add_extension(x509.BasicConstraints(ca=False, path_length=None), True)
                .add_extension(x509.SubjectAlternativeName([x509.DNSName(dns)]), False)
                .add_extension(x509.ExtendedKeyUsage([usage]), True)
                .sign(root, hashes.SHA256()).public_bytes(serialization.Encoding.PEM).decode())
        result[mode] = dict(ca=ca, cert=cert, key=key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption()).decode())
    if masque_host is not None:
        key=ec.generate_private_key(ec.SECP256R1())
        cert=(builder(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,str(masque_host))]),key)
              .add_extension(x509.SubjectAlternativeName([x509.DNSName(dns_name)] if dns_name else [x509.IPAddress(masque_host)]),False)
              .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),True)
              .sign(root,hashes.SHA256()).public_bytes(serialization.Encoding.PEM).decode())
        result["server"]["outer_cert"]=cert
        result["server"]["outer_key"]=key.private_bytes(serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,serialization.NoEncryption()).decode()
    return result


def metadata(cfg):
    meta = {key: cfg[key] for key in PUBLIC}
    return dict(meta, manager="BackPack", transport="backpack",
                interface=meta["tun_name"], mtu=meta["tun_mtu"])


def create(t, data):
    ident, a, b = (data.get(key) for key in ("id", "server_a", "server_b"))
    if not isinstance(ident, str) or not t.ID.fullmatch(ident):
        raise ValueError("invalid BackPack tunnel ID")
    if not all(isinstance(s, str) and t.ID.fullmatch(s) for s in (a, b)) or a == b:
        raise ValueError("choose two different managed BackPack endpoints")
    carrier, direction = data.get("backpack_carrier"), data.get("direction")
    mode_info=active(carrier)
    group,engine_carrier,path,network,_=mode_info
    if direction not in ("direct", "reverse") or data.get("action", "create") != "create":
        raise ValueError("the BackPack pilot only creates new pairs")
    if unencrypted(mode_info) and data.get("allow_unencrypted") is not True:
        raise ValueError("confirm that this BackPack mode is not encrypted")
    sni=data.get("sni_domain")
    if carrier in ("xhttp","vision") and (not isinstance(sni,str) or len(sni)>253 or not re.fullmatch(HOSTNAME,sni)):
        raise ValueError("enter the hostname you control for the selected BackPack helper")
    if carrier=="vision" and data.get("cover_authorized") is not True:
        raise ValueError("confirm that you control the Vision TLS endpoint")

    if carrier=="direct-sni" and (not isinstance(sni,str) or len(sni)>253 or not re.fullmatch(HOSTNAME,sni)):
        raise ValueError("Direct SNI requires the hostname assigned to this test link")
    listen, dial = (a, b) if direction == "reverse" else (b, a)
    servers = {row["id"]: row for row in t.server_rows()}
    if any(s != "local" and s not in servers for s in (a, b)):
        raise ValueError("both BackPack endpoints must be managed")
    def address(sid):
        kind=ipaddress.IPv6Address if carrier=="ip6gre" else ipaddress.IPv4Address
        value=kind((data.get("host_a") if sid==a else data.get("host_b")) if sid=="local" else servers[sid]["host"])
        if value.is_loopback or value.is_multicast or value.is_unspecified or value.is_link_local:
            raise ValueError("use a reachable underlay IP address")
        return value
    host=address(listen)
    hosts={listen:host}
    if unencrypted(mode_info) or carrier=="direct-spoof":
        hosts[dial]=address(dial)
        if hosts[dial]==host:
            raise ValueError("BackPack endpoints must have different underlay addresses")
    mtu = data.get("mtu", 1280)
    if type(mtu) is not int or not 576 <= mtu <= 1400:
        raise ValueError("BackPack MTU must be 576–1400 bytes")
    if carrier=="udp" and mtu>1120:
        raise ValueError("plain UDP needs an inner MTU no greater than 1120")
    selected_source={}
    if carrier=="direct-spoof":
        for sid,field in ((a,"source_a"),(b,"source_b")):
            source=ipaddress.IPv4Address(data.get(field))
            if source.is_unspecified or source.is_multicast or source.is_loopback or source.is_link_local:
                raise ValueError("source must be an IPv4 address assigned on the selected node")
            selected_source[sid]=str(source)
    requested = data.get("listen_port")
    if requested is not None and (type(requested) is not int or not 1024 <= requested <= 65535):
        raise ValueError("BackPack listen port must be 1024–65535")
    with t.NATIVE_PAIR_LOCK:
        snapshots = {s: t.allocation_snapshot(s, servers, include_network_profiles=True) for s in (a, b)}
        if any(not isinstance(s.get("network"), dict) or not isinstance(s.get("items"), list) for s in snapshots.values()):
            raise RuntimeError("could not inspect both BackPack nodes")
        if any(x.get("id") == ident for s in snapshots.values() for x in s["items"]):
            raise ValueError("tunnel ID already exists on a selected node")
        taken = {n for s in snapshots.values() for n in s["network"].get("interfaces", [])}
        for s in snapshots.values():
            taken.update((i.get("metadata") or {}).get("tun_name") for i in s["items"])
            taken.update(i.get("interface") for i in s.get("network_profiles", []))
        for _ in range(32):
            iface, ip_a, ip_b = t.allocate_pair_resources(list(snapshots.values()), prefix="bpt")
            iface = iface[:11 if group=="kernel" else 14]  # Respect BackPack device-name limits.
            if iface not in taken:
                break
        else:
            raise RuntimeError("no free BackPack interface")
        if carrier=="sit":
            used=[]
            for snapshot in snapshots.values():
                for value in [*snapshot["network"].get("ipv6_networks",[]),*(
                    (item.get("metadata") or {}).get("tun_local")
                    for item in snapshot["items"] if (item.get("metadata") or {}).get("tun_local"))]:
                    parsed=ipaddress.ip_network(value,strict=False)
                    if parsed.version==6 and parsed.prefixlen>0:used.append(parsed)
            for _ in range(64):
                subnet=ipaddress.IPv6Network((int(ipaddress.IPv6Address("fd75:6176::"))|(secrets.randbits(86)<<2),126))
                if not any(subnet.overlaps(other) for other in used):
                    ip_a,ip_b=(f"{subnet.network_address+i}/126" for i in (1,2))
                    break
            else:
                raise RuntimeError("no non-overlapping BackPack IPv6 /126 subnet")
        if carrier=="awg":
            for _ in range(48):
                candidate="bpawg"+secrets.token_hex(4)
                if candidate not in taken:
                    iface=candidate
                    break
            else:raise RuntimeError("no free AmneziaWG interface")
        # No privileged listener binds and no port-sharing with the underlay socket.
        if network=="none":
            if requested is not None:raise ValueError("this BackPack mode has no port")
            outer=0
        elif group=="kernel":
            # FoU/GUE use matching receive ports on both nodes: validate with
            # protocol-specific inventory and a real bind probe on each side.
            outer=t._allocate_pair_listen_port(listen,snapshots[listen],servers,udp=True,engine="BackPack",requested=requested)
            t._allocate_pair_listen_port(dial,snapshots[dial],servers,udp=True,engine="BackPack",requested=outer)
        else:
            outer=t._allocate_pair_listen_port(listen,snapshots[listen],servers,udp=network=="udp",engine="BackPack",requested=requested)
        ports={s:0 for s in (a,b)}
        if path=="overlay":
            ports={s:t._allocate_pair_listen_port(s,snapshots[s],servers,udp=False,engine="BackPack",exclude=(outer,)) for s in (a,b)}
        masque_target=(t._allocate_pair_listen_port(listen,snapshots[listen],servers,udp=True,engine="BackPack",exclude=(outer,)) if carrier=="masque" else 0)
        helper=None
        if group=="helpers":
            engine_port=t._allocate_pair_listen_port(listen,snapshots[listen],servers,udp=False,engine="BackPack",
                exclude=(outer,ports[listen],ports[dial]))
            helper=dict(engine_port=engine_port)
            if carrier=="native":
                helper.update(username="ava-"+secrets.token_hex(8),password=secrets.token_urlsafe(32))
            else:
                helper.update(uuid=str(uuid.uuid4()),server_name=sni.lower())
                if carrier=="xhttp":
                    helper["path"]="/"+secrets.token_hex(16)
                else:
                    from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
                    key=X25519PrivateKey.generate()
                    enc=lambda raw:base64.urlsafe_b64encode(raw).decode().rstrip("=")
                    helper.update(private_key=enc(key.private_bytes_raw()),public_key=enc(key.public_key().public_bytes_raw()),
                                  short_id=secrets.token_hex(8),cover_authorized=True)
        pair_owner = secrets.token_hex(16)
        token = secrets.token_urlsafe(32)
        certs = credentials(host if carrier in ("masque","wss","wssmux","native","xhttp") else None, sni.lower() if carrier=="xhttp" else None)
        cfgs = {}
        awg=None
        if carrier=="awg":
            ips={a:ip_a,b:ip_b}
            gen=t.privileged(dict(op="backpack",id=ident,action="prepare-awg",config=dict(
                host=str(host),port=outer,local=ips[listen],peer=ips[dial],iface=iface,mtu=mtu)))
            if not isinstance(gen,dict) or not gen.get("ok"):
                raise RuntimeError((gen or {}).get("error") or "BackPack could not generate the AmneziaWG pair")
            awg=gen["configs"]

        if carrier=="direct-pck":
            certs["server"],certs["client"]=certs["client"],certs["server"]

        for sid, peer, own, other in ((a, b, ip_a, ip_b), (b, a, ip_b, ip_a)):
            mode = "server" if sid == listen else "client"
            cfgs[sid] = dict(id=ident, owner=pair_owner, token=token, host=str(host), mode=mode,
                backpack_carrier=carrier, tun_name=iface, tun_local=own, tun_remote=other, tun_mtu=mtu,
                listen_port=outer, loop_port=ports[sid], target_port=masque_target if carrier=="masque" else ports[listen if carrier=="direct-pck" else dial],
                backpack_peer_server=peer, **certs[mode])
            if awg:cfgs[sid]["awg_config"]=awg[mode]
            if helper:
                cfgs[sid]["helper"]={k:v for k,v in helper.items()
                                     if not (k=="private_key" and mode=="client" or k=="public_key" and mode=="server")}
            if carrier=="direct-spoof":
                cfgs[sid].update(local_host=str(hosts[sid]),remote_host=str(hosts[peer]),
                                 source_ip=selected_source[sid],peer_source_ip=selected_source[peer])

            if carrier=="direct-sni":cfgs[sid]["sni_domain"]=sni.lower()
            if unencrypted(mode_info):
                cfgs[sid].update(local_host=str(hosts[sid]),remote_host=str(hosts[peer]),allow_unencrypted=True)
        def call(sid, action, cfg=None):
            payload = dict(op="backpack", action=action, id=ident, owner=pair_owner)
            if cfg is not None:
                payload["config"] = cfg
            reply = t.backpack_endpoint_dispatch(payload) if sid == "local" else t.server_remote(servers[sid], payload)
            if not isinstance(reply, dict) or not reply.get("ok"):
                raise RuntimeError((reply or {}).get("error") or f"BackPack {action} failed on {sid}")
            return reply
        for sid in (listen, dial):
            call(sid, "validate", cfgs[sid])
        attempted = []
        try:
            for sid in (listen, dial):
                attempted.append(sid)
                call(sid, "create", cfgs[sid])
        except Exception as error:
            unresolved = []
            for sid in reversed(attempted):
                try:
                    call(sid, "rollback")
                except Exception:
                    unresolved.append(sid)
            if unresolved:
                raise RuntimeError(f"BackPack cleanup unconfirmed on {', '.join(unresolved)}") from error
            raise
        return dict(ok=True, id=ident, transport="backpack", servers=[a,b],
                    configs={s: metadata(cfgs[s]) for s in (a,b)}, health="unverified")
