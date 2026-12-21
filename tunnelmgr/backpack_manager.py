"""Root-owned lifecycle for an opt-in BackPack native-TUN engine."""
from contextlib import contextmanager
import fcntl
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re
import platform
import shutil
import signal
import socket
import stat
import subprocess
import tempfile
import sys
import time

from backpack_pair import metadata
from backpack_catalog import HOSTNAME, active, unencrypted

RUNTIME = Path("/opt/tunnelmgr/vendor/backpack")
HELPERS = RUNTIME / "helpers"
CORE = RUNTIME / "bin/backpack"
ROOT = Path("/etc/avamesh-backpack")
UNITS = Path("/etc/systemd/system")
SCRIPT = "/opt/tunnelmgr/tunnelmgr/backpack_manager.py"
ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,47}")
OWNER = re.compile(r"[a-f0-9]{32}")
IFACE = re.compile(r"bpt[a-z0-9][a-z0-9-]{0,10}")
AWG_IFACE=re.compile(r"bpawg[a-f0-9]{8}")
SYSTEMCTL = "/usr/bin/systemctl"
LOCKS = Path("/run/tunnelmgr/backpack-locks")
SECRET = {"token", "ca", "cert", "key"}


def paths(ident):
    if not isinstance(ident, str) or not ID.fullmatch(ident):
        raise ValueError("invalid BackPack ID")
    return ROOT / ident, UNITS / f"avamesh-backpack-{ident}.service"


def command(args, *, check=True):
    return subprocess.run(args, check=check, capture_output=True, text=True, timeout=30)


def owned_binary(binary):
    for path in (binary,*binary.parents):
        try:
            s = path.lstat()
        except FileNotFoundError as e:
            raise RuntimeError(f'BackPack binary prerequisite is missing: {binary}') from e
        if s.st_uid != 0 or s.st_mode & 0o022 or (not stat.S_ISREG(s.st_mode) if path == binary else not stat.S_ISDIR(s.st_mode)):
            raise ValueError("BackPack core path must be root-owned, non-writable and not a symlink")
def core_check():
    owned_binary(CORE)
    version = command([str(CORE), "-v"], check=False)
    if version.returncode or version.stdout.splitlines()[:1] != ["v2.1.0"]:
        raise RuntimeError("the BackPack trial requires the v2.1.0 native TUN build")
    help_result = command([str(CORE), "tun-overlay", "-h"], check=False)
    if help_result.returncode or "-peer-name" not in help_result.stdout + help_result.stderr:
        raise RuntimeError("this BackPack binary does not support native TUN overlay")


def assigned_ips():
    addrs=json.loads(command(["/usr/sbin/ip","-j","address","show"]).stdout)
    return {entry.get("local") for row in addrs for entry in row.get("addr_info",[])}


def helper_binary(carrier,mode):
    machine=platform.machine()
    arch={"x86_64":"amd64","amd64":"amd64","aarch64":"arm64","arm64":"arm64"}.get(machine)
    if not arch:raise ValueError("the managed BackPack helpers require Linux amd64 or arm64")
    if carrier=="native":
        return HELPERS/("sing-box" if mode=="server" else "naive")/(
            f"v1.14.2-{arch}" if mode=="server" else f"v154.0.8037.49-5-{arch}")/(
            "sing-box" if mode=="server" else "naive")
    return HELPERS/"xray"/f"v26.3.27-{arch}"/"xray"


def check_helper(c):
    path=helper_binary(c["backpack_carrier"],c["mode"])
    owned_binary(path)
    name=path.name
    arg={"sing-box":"version","naive":"--version","xray":"version"}[name]
    version={"sing-box":"1.14.2","naive":"154.0.8037.49","xray":"26.3.27"}[name]
    result=command([str(path),arg],check=False)
    if result.returncode or not re.search(r"(?<![0-9.])"+re.escape(version)+r"(?![0-9.])",result.stdout+result.stderr):
        raise ValueError(f"BackPack needs the pinned {name} helper")


def validate(ident, c, *, availability=True):
    base, unit = paths(ident)
    mode_info=active(c.get("backpack_carrier"))
    group,carrier,link,network,_=mode_info
    extras={"awg_config"} if carrier=="amneziawg" else set()
    if carrier=="sni":extras.add("sni_domain")
    if unencrypted(mode_info):
        extras|={"local_host","remote_host","allow_unencrypted"}
    if group=="helpers":extras.add("helper")
    if carrier=="spoof":extras|={"local_host","remote_host","source_ip","peer_source_ip"}
    if carrier in ("masque","wss","wssmux","native","xhttp") and c.get("mode")=="server":
        extras|={"outer_cert","outer_key"}
    if set(c) != ({"id","owner","host","mode","backpack_carrier","tun_name","tun_local","tun_remote",
                   "tun_mtu","listen_port","loop_port","target_port","backpack_peer_server"} | SECRET | extras):
        raise ValueError("invalid BackPack configuration fields")
    if (c["id"] != ident or not isinstance(c["owner"], str) or not OWNER.fullmatch(c["owner"]) or
            not isinstance(c["backpack_peer_server"], str) or not ID.fullmatch(c["backpack_peer_server"])):
        raise ValueError("invalid BackPack ownership or peer ID")
    if c["mode"] not in ("client","server"):
        raise ValueError("invalid BackPack mode")
    if not isinstance(c["tun_name"], str) or not (AWG_IFACE if carrier=="amneziawg" else IFACE).fullmatch(c["tun_name"]):
        raise ValueError("invalid BackPack interface")
    ip_type=ipaddress.IPv6Address if carrier=="ip6gre" else ipaddress.IPv4Address
    def underlay(value):
        addr=ip_type(value)
        if addr.is_multicast or addr.is_loopback or addr.is_unspecified or addr.is_link_local:
            raise ValueError("invalid BackPack underlay address")
        return addr
    underlay(c["host"])
    if carrier=="spoof":
        if underlay(c["local_host"])==underlay(c["remote_host"]):raise ValueError("invalid raw peer addresses")
        for field in ("source_ip","peer_source_ip"):underlay(c[field])
    if carrier=="sni" and (not isinstance(c["sni_domain"],str) or len(c["sni_domain"])>253 or not re.fullmatch(HOSTNAME,c["sni_domain"])):
        raise ValueError("invalid Direct SNI hostname")

    if unencrypted(mode_info):
        if c["allow_unencrypted"] is not True or underlay(c["local_host"])==underlay(c["remote_host"]):
            raise ValueError("invalid or unconfirmed unencrypted BackPack link")
    if carrier=="sit":
        a,b=(ipaddress.IPv6Interface(c[k]) for k in ("tun_local","tun_remote"))
        if a.network!=b.network or a.network.prefixlen!=126 or not a.network.subnet_of(ipaddress.IPv6Network("fd75:6176::/32")) or a.ip==b.ip:
            raise ValueError("invalid BackPack SIT inner IPv6 pair")
    else:
        a,b = (ipaddress.IPv4Interface(c[k]) for k in ("tun_local","tun_remote"))
        if a.network != b.network or a.network.prefixlen != 30 or set(a.network.hosts()) != {a.ip,b.ip} or not any(
                a.network.subnet_of(ipaddress.IPv4Network(n)) for n in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16")):
            raise ValueError("invalid BackPack TUN IPv4 pair")
    if type(c["tun_mtu"]) is not int or not 576 <= c["tun_mtu"] <= 1400:
        raise ValueError("invalid BackPack MTU")
    required_ports=set()
    if network!="none":required_ports.add("listen_port")
    if link=="overlay":required_ports.update(("loop_port","target_port"))
    if carrier=="masque":required_ports.add("target_port")
    for k in ("listen_port","loop_port","target_port"):
        if type(c[k]) is not int or (not 1024<=c[k]<=65535 if k in required_ports else c[k]!=0):
            raise ValueError("invalid BackPack port")
    if link=="overlay" and (c["listen_port"] in (c["loop_port"],c["target_port"]) or
        (c["mode"]==("server" if c["backpack_carrier"]=="direct-pck" else "client") and c["target_port"]!=c["loop_port"])):
        raise ValueError("conflicting BackPack ports")
    if carrier=="udp" and c["tun_mtu"]>1120:raise ValueError("plain UDP needs an MTU no greater than 1120")
    if group=="helpers":
        h=c["helper"];server=c["mode"]=="server"
        if not isinstance(h,dict):raise ValueError("invalid BackPack helper fields")
        if type(h.get("engine_port")) is not int or not 1024<=h["engine_port"]<=65535 or h["engine_port"] in (
            c["listen_port"],c["loop_port"],c["target_port"]):
            raise ValueError("invalid local BackPack helper port")
        def valid(pattern,k):
            return isinstance(h.get(k),str) and re.fullmatch(pattern,h[k])
        fields={"engine_port"}
        if carrier=="native":
            fields|={"username","password"}
            if not valid(r"ava-[a-f0-9]{16}","username") or not valid(r"[a-zA-Z0-9_-]{32,64}","password"):
                raise ValueError("invalid BackPack Native credentials")
        else:
            fields|={"uuid","server_name"}
            if not valid(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}","uuid") or not valid(HOSTNAME,"server_name") or len(h["server_name"])>253:
                raise ValueError("invalid BackPack Xray helper identity")
            if carrier=="xhttp":
                fields.add("path")
                if not valid(r"/[a-f0-9]{32}","path"):raise ValueError("invalid BackPack XHTTP path")
            else:
                key="private_key" if server else "public_key"
                fields|={key,"short_id","cover_authorized"}
                if not valid(r"[a-zA-Z0-9_-]{43}",key) or not valid(r"[a-f0-9]{16}","short_id") or h["cover_authorized"] is not True:
                    raise ValueError("invalid BackPack Vision identity or cover authorization")
        if set(h)!=fields:raise ValueError("unknown BackPack helper fields")
    if carrier=="masque" and c["listen_port"]==c["target_port"]:
        raise ValueError("MASQUE listener and loopback target ports must differ")
    if not isinstance(c["token"],str) or not re.fullmatch(r"[a-zA-Z0-9_-]{32,64}",c["token"]):
        raise ValueError("invalid BackPack token")
    for k,prefix in (("ca","CERTIFICATE"),("cert","CERTIFICATE"),("key","PRIVATE KEY"),
                     ("outer_cert","CERTIFICATE"),("outer_key","PRIVATE KEY")):
        if k not in c:continue
        if not isinstance(c[k],str) or len(c[k])>4096 or not c[k].startswith(f"-----BEGIN {prefix}-----\n"):
            raise ValueError("invalid BackPack certificate material")
    if carrier=="amneziawg":
        awg=c["awg_config"]
        if not isinstance(awg,dict) or set(awg)-{"interface","address","peer_address","endpoint","listen_port","private_key",
            "peer_public_key","preshared_key","mtu","keepalive","obfuscation"}:
            raise ValueError("invalid AmneziaWG endpoint fields")
        server=c["mode"]=="server"
        if (awg.get("interface")!=c["tun_name"] or awg.get("address")!=str(a.ip)+"/32" or awg.get("peer_address")!=str(b.ip)+"/32"
            or awg.get("mtu")!=c["tun_mtu"] or awg.get("listen_port")!=(c["listen_port"] if server else 0)
            or awg.get("endpoint","")!=("" if server else f'{c["host"]}:{c["listen_port"]}')):
            raise ValueError("AmneziaWG identity does not match the endpoint manifest")
    if availability:
        if any(os.path.lexists(p) for p in (base,unit)):
            raise ValueError("BackPack configuration already exists")
        core_check()
        if not unencrypted(mode_info) and not Path("/dev/net/tun").is_char_device():
            raise RuntimeError("Linux TUN is not available on this node")
        if Path("/sys/class/net",c["tun_name"]).exists():
            raise ValueError("BackPack tunnel interface is already in use")
        if unencrypted(mode_info) or carrier=="spoof":
            owned=assigned_ips()
            if c["local_host"] not in owned or (carrier=="spoof" and c["source_ip"] not in owned):
                raise ValueError("BackPack underlay and source addresses must be assigned to this node")
        if group=="helpers":
            check_helper(c)
        listeners=[]
        if link=="overlay":
            listeners.append(("127.0.0.1",c["loop_port"],socket.SOCK_DGRAM if carrier=="udp" else socket.SOCK_STREAM))
        if network in ("tcp","udp","raw") and (c["mode"]=="server" or group=="kernel"):
            listeners.append(("0.0.0.0",c["listen_port"],socket.SOCK_DGRAM if network=="udp" else socket.SOCK_STREAM))
        if carrier=="masque" and c["mode"]=="server":
            listeners.append(("127.0.0.1",c["target_port"],socket.SOCK_DGRAM))
        if carrier=="udp" and c["mode"]=="server":
            listeners.append(("0.0.0.0",c["listen_port"],socket.SOCK_STREAM))
        if group=="helpers" and c["mode"]=="server":
            listeners.append(("127.0.0.1",c["helper"]["engine_port"],socket.SOCK_STREAM))

        for host,port,kind in listeners:
            with socket.socket(socket.AF_INET,kind) as sock:
                try: sock.bind((host,port))
                except OSError as e: raise ValueError(f"BackPack port {port} cannot be bound") from e
        # Stage privately and ask the actual engine before either endpoint is started.
        with tempfile.TemporaryDirectory(prefix="ava-bp-check-") as temp:
            stage_files(c,Path(temp))
    return {"ok":True}


def generate_awg(cfg):
    if set(cfg)!={"host","port","local","peer","iface","mtu"}:raise ValueError("invalid AmneziaWG pair request")
    host=ipaddress.IPv4Address(cfg["host"])
    port=cfg["port"]
    a,b=(ipaddress.IPv4Interface(cfg[k]) for k in ("local","peer"))
    if (not AWG_IFACE.fullmatch(cfg["iface"]) or type(port) is not int or not 1024<=port<=65535
        or type(cfg["mtu"]) is not int or not 576<=cfg["mtu"]<=1400
        or not a.ip.is_private or not b.ip.is_private or a.ip==b.ip or host.is_loopback or host.is_unspecified):
        raise ValueError("invalid AmneziaWG pair request")
    core_check()
    with tempfile.TemporaryDirectory(prefix="ava-bp-awg-") as root:
        dest=Path(root)/"pair"
        result=command([str(CORE),"awg","init","--endpoint",f"{host}:{port}","--dir",str(dest),
                        "--address",str(a.ip)+"/32","--peer-address",str(b.ip)+"/32"],check=False)
        if result.returncode:raise RuntimeError("BackPack AmneziaWG generation failed")
        configs={}
        for side in ("server","client"):
            data=json.loads((dest/(side+".json")).read_text())
            data.update(interface=cfg["iface"],mtu=cfg["mtu"])
            configs[side]=data
        return {"ok":True,"configs":configs}


def render(c, base):
    group,carrier,link,_,extras=active(c["backpack_carrier"])
    if carrier=="amneziawg":return None,None
    if link=="native":
        server=c["mode"]=="server"
        peer=c["tun_remote"].split("/")[0]
        if group=="kernel":
            fields=dict(method=carrier,role="iran" if server else "kharej",local_addr=c["local_host"],
                        remote_addr=c["remote_host"],local_ip=c["tun_local"],peer_ip=peer,
                        interface=c["tun_name"],token=c["token"],mtu=c["tun_mtu"])
            if c["listen_port"]:fields["port"]=c["listen_port"]
            return toml("kernel",fields),None
        addr=f'0.0.0.0:{c["listen_port"]}' if server else f'{c["host"]}:{c["listen_port"]}'
        fields=dict(carrier=carrier,mode="listen" if server else "dial",addr=addr,token=c["token"],
                    iface=c["tun_name"],local_ip=c["tun_local"],peer_ip=peer,mtu=c["tun_mtu"],auto_mtu=False)
        if carrier=="sni":fields["sni_domain"]=c["sni_domain"]
        if carrier=="spoof":
            # Never enumerate or forge a third party's address. The optional
            # raw carrier can only use an additional address assigned to each
            # managed host, which is checked again on every service start.
            fields.update(spoof_profile="udp",spoof_src_ip=c["source_ip"],
                          spoof_peer_src_ip=c["peer_source_ip"],spoof_peer_ip=c["remote_host"])

        if carrier in ("gre","ip6gre"):
            fields.update(addr=c["remote_host"],gre_local=c["local_host"],
                          gre_key=int.from_bytes(hashlib.sha256(c["token"].encode()).digest()[:4],"big") or 1)
        if carrier=="masque":
            fields["masque_target"]=f'127.0.0.1:{c["target_port"]}'
            if server:
                fields.update(masque_cert=str(base/"outer_cert.pem"),masque_key=str(base/"outer_key.pem"))
            else:
                fields.update(masque_server_name=c["host"],masque_ca=str(base/"ca.pem"))
        return toml("l3",fields),None
    if group=="direct" and carrier=="pck":
        listen=c["mode"]=="server"
        endpoint=f'127.0.0.1:{c["loop_port"]}'
        body=dict(mode="listen" if listen else "dial",carrier="pck",token=c["token"],
                   addr=f'0.0.0.0:{c["listen_port"]}' if listen else f'{c["host"]}:{c["listen_port"]}',
                   pck_kcp_block="aes-128-gcm",port_protocol="tcp")
        if not listen:body["ports"]=[f'{endpoint}=127.0.0.1:{c["target_port"]}']
        else:body["pck_remote_targets"]=False
        args=overlay_args(c,base,endpoint,"listen" if listen else "dial",
                          "dial.bp.internal" if listen else "listen.bp.internal")
        return toml("l3",body),args
    if group=="helpers":
        server=c["mode"]=="server"
        tag="server" if server else "client"
        h=c["helper"]
        public=f'{c["host"]}:{c["listen_port"]}'
        loop=f'127.0.0.1:{h["engine_port"]}'
        endpoint=f'127.0.0.1:{c["loop_port"]}'
        main=dict(transport="tcp",token=c["token"],peer_auth="required",skip_optz=True)
        if server:main.update(bind_addr=loop,ports=[f'{endpoint}=127.0.0.1:{c["target_port"]}'],accept_udp=False)
        else:main["remote_addr"]=loop
        extra=dict(binary=str(helper_binary(carrier,c["mode"])))
        extra.update(listen=f'0.0.0.0:{c["listen_port"]}') if server else extra.update(server=public)
        if carrier=="native":
            extra.update(username=h["username"],password=h["password"])
        else:
            extra.update(mode=carrier,uuid=h["uuid"],server_name=h["server_name"])
            if carrier=="xhttp":extra["path"]=h["path"]
            else:
                extra["short_id"]=h["short_id"]
                if server:extra.update(private_key=h["private_key"],target=h["server_name"]+":443")
                else:extra["public_key"]=h["public_key"]
        if carrier!="vision":
            if server:extra.update(certificate=str(base/"outer_cert.pem"),key=str(base/"outer_key.pem"))
            else:extra["ca_file"]=str(base/"ca.pem")
        table=tag+(".naive" if carrier=="native" else ".xray")
        body=toml(tag,main)+toml(table,extra)
        return body,overlay_args(c,base,endpoint,"dial" if server else "listen",
                                 "listen.bp.internal" if server else "dial.bp.internal")
    if c["mode"] == "server":
        endpoint = f"127.0.0.1:{c['loop_port']}"
        lines = ["[server]", f'bind_addr = "0.0.0.0:{c["listen_port"]}"',
                 f'ports = ["{endpoint}=127.0.0.1:{c["target_port"]}"]']
        role, peer_name = "dial", "listen.bp.internal"
    else:
        endpoint = f"127.0.0.1:{c['target_port']}"
        lines = ["[client]", f'remote_addr = "{c["host"]}:{c["listen_port"]}"']
        role, peer_name = "listen", "dial.bp.internal"
    lines += [f'transport = "{carrier}"', 'peer_auth = "required"', f'token = "{c["token"]}"', "skip_optz = true"]
    if extras:lines.append(f'encryption = "{extras}"')
    if carrier=="udp" and c["mode"]=="server":lines+=["accept_udp = true",'port_protocol = "udp"']
    if carrier in ("wss","wssmux"):
        if c["mode"]=="server":
            lines += [f'tls_cert = {json.dumps(str(base/"outer_cert.pem"))}',f'tls_key = {json.dumps(str(base/"outer_key.pem"))}']
        else:
            lines.append(f'wss_ca = {json.dumps(str(base/"ca.pem"))}')

    return "\n".join(lines)+"\n", overlay_args(c,base,endpoint,role,peer_name)


def overlay_args(c,base,endpoint,role,peer_name):
    args = [str(CORE),"tun-overlay","-role",role,"-endpoint",endpoint,"-peer-name",peer_name,
            "-iface",c["tun_name"],"-local",c["tun_local"].split("/")[0],"-peer",c["tun_remote"].split("/")[0],
            "-mtu",str(c["tun_mtu"])]
    for k in ("ca","cert","key"):
        args += ["-"+k,str(base/(k+".pem"))]
    if c["backpack_carrier"]=="udp":args.extend(("-network","udp"))
    return args


def toml(table, fields):
    return f"[{table}]\n"+"".join(f"{key} = {json.dumps(value)}\n" for key,value in fields.items())


def private(path, data):
    fd = os.open(path, os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_WRONLY, 0o600)
    with os.fdopen(fd,"w") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())


def read_state(ident):
    base, unit = paths(ident)
    if any(p.is_symlink() for p in (base,base/"state.json",unit)):
        raise ValueError("BackPack ownership could not be established")
    c=json.loads((base/"state.json").read_text())
    validate(ident,c,availability=False)
    if unit.exists() and unit.read_text()!=unit_source(ident,c["owner"]):
        raise ValueError("unit does not match the owned BackPack config")
    return c


def unit_source(ident, owner):
    return (f"# AvaMesh BackPack owner {owner}\n[Unit]\nDescription=AvaMesh BackPack {ident}\n"
            "After=network-online.target\nWants=network-online.target\n"
            "[Service]\nType=exec\nUMask=0077\n"
            f"ExecStart=/usr/bin/python3 {SCRIPT} {ident}\n"
            "Restart=on-failure\nRestartSec=2\nKillMode=control-group\n"
            "[Install]\nWantedBy=multi-user.target\n")


def stage_files(c,base):
    body,args=render(c,base)
    if body is None:private(base/"awg.json",json.dumps(c["awg_config"]))
    else:private(base/"tunnel.toml",body)
    for k in ("ca","cert","key","outer_cert","outer_key"):
        if k in c:private(base/(k+".pem"),c[k])
    check=([str(CORE),"awg","check","--config",str(base/"awg.json")] if body is None
        else [str(CORE),"check","--json","-c",str(base/"tunnel.toml")])
    if c["backpack_carrier"] in ("wss","wssmux"):
        wss_probe=base/"wss-check.toml"
        private(wss_probe,'[client]\nremote_addr = "127.0.0.1:29909"\ntransport = "wss"\npeer_auth = "required"\n'
                f'token = "{c["token"]}"\nwss_ca = "/ava-wss-trust-probe-does-not-exist"\n')
        try:
            refused=command([str(CORE),"check","--json","-c",str(wss_probe)],check=False)
            if not refused.returncode or "invalid WSS CA bundle" not in refused.stdout+refused.stderr:
                raise RuntimeError("BackPack build does not enforce the configured WSS trust anchor")
        finally:wss_probe.unlink()
    result=command(check,check=False)
    if result.returncode:
        raise RuntimeError("BackPack refused this carrier configuration on the node")
    if args and command(args+["-check"],check=False).returncode:
        raise RuntimeError("BackPack rejected the generated TUN configuration")


def create(ident,c):
    validate(ident,c)
    base, unit = paths(ident)
    ROOT.mkdir(mode=0o700,parents=True,exist_ok=True)
    s=ROOT.lstat()
    if not stat.S_ISDIR(s.st_mode) or s.st_uid!=0 or s.st_mode&0o077:
        raise ValueError("BackPack configuration directory is not private")
    base.mkdir(mode=0o700)
    try:
        private(base/"state.json",json.dumps(c))
        stage_files(c,base)
        fd=os.open(unit,os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_WRONLY,0o644)
        with os.fdopen(fd,"w") as f:f.write(unit_source(ident,c["owner"]))
        command([SYSTEMCTL,"daemon-reload"])
        command([SYSTEMCTL,"enable","--now",unit.name])
        end=time.monotonic()+8
        while time.monotonic()<end:
            active=status(ident)
            if active["active"] and active["interface_present"]:
                return {"ok":True}
            time.sleep(.2)
        raise RuntimeError("BackPack service did not create its TUN interface")
    except Exception:
        if (base/"state.json").exists():
            delete(ident,c["owner"])
        else:
            base.rmdir()
        raise


def status(ident):
    base,unit=paths(ident)
    c=read_state(ident)
    active=command([SYSTEMCTL,"is-active",unit.name],check=False)
    return {"ok":True,"active":active.stdout.strip()=="active",
            "interface_present":Path("/sys/class/net",c["tun_name"]).exists()}


def delete(ident, owner=None):
    base,unit=paths(ident)
    if not any(os.path.lexists(p) for p in (base,unit)):
        return {"ok":True}
    c=read_state(ident)
    if owner is not None and c["owner"]!=owner:
        raise ValueError("BackPack ownership changed; refusing rollback")
    if unit.exists():
        command([SYSTEMCTL,"disable","--now",unit.name])
        state=command([SYSTEMCTL,"is-active",unit.name],check=False).stdout.strip()
        if state not in ("inactive","failed"):
            raise RuntimeError("BackPack stop not confirmed; refusing cleanup")
        unit.unlink()
        command([SYSTEMCTL,"daemon-reload"])
    shutil.rmtree(base)
    return {"ok":True}


@contextmanager
def endpoint_lock(ident):
    paths(ident)  # Reject path traversal before making a lock filename.
    LOCKS.mkdir(mode=0o700,parents=False,exist_ok=True)
    s=LOCKS.lstat()
    if not stat.S_ISDIR(s.st_mode) or s.st_uid!=0 or s.st_mode&0o077:
        raise ValueError("BackPack lock directory is not private")
    fd=os.open(LOCKS/(ident+".lock"),os.O_CREAT|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_RDWR,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def dispatch(ident, action, cfg=None, owner=None):
    with endpoint_lock(ident):
        return _dispatch(ident,action,cfg,owner)


def _dispatch(ident, action, cfg=None, owner=None):
    if action=="prepare-awg":return generate_awg(cfg)
    if action=="validate":return validate(ident,cfg)
    if action=="create":return create(ident,cfg)
    if action=="status":return status(ident)
    if action=="rollback":
        if not isinstance(owner,str) or not OWNER.fullmatch(owner):raise ValueError("BackPack rollback owner required")
        return delete(ident,owner)
    if action=="delete":return delete(ident)
    base,unit=paths(ident)
    c=read_state(ident)
    if action=="config":return {"ok":True,"config":metadata(c)}
    if action=="logs":
        lines=command(["/usr/bin/journalctl","--no-pager","-u",unit.name,"-n","80"]).stdout[-12000:]
        for k in SECRET|{"outer_cert","outer_key"}:
            if k in c:lines=lines.replace(c[k],"[redacted]")
        if "helper" in c:
            for k in ("password","uuid","private_key","short_id"):
                if k in c["helper"]:lines=lines.replace(c["helper"][k],"[redacted]")
        if "awg_config" in c:
            awg=c["awg_config"]
            for value in (awg["private_key"],awg["preshared_key"],awg["obfuscation"]["header_protection_key"]):
                lines=lines.replace(value,"[redacted]")
        return {"ok":True,"logs":lines}
    if action not in ("start","stop","restart"):raise ValueError("unknown BackPack action")
    command([SYSTEMCTL,action,unit.name])
    return {"ok":True}


def run(ident):
    base,_=paths(ident)
    c=read_state(ident)
    core_check()
    group,carrier,_,_,_=active(c["backpack_carrier"])
    if group=="helpers":check_helper(c)
    if carrier=="spoof":
        addresses=assigned_ips()
        if c["source_ip"] not in addresses or c["local_host"] not in addresses:
            return 1
    _,overlay=render(c,base)
    proc=[]
    stopped=False
    def stop(signum,frame):
        nonlocal stopped
        stopped=True
    for sig in (signal.SIGTERM,signal.SIGINT):signal.signal(sig,stop)
    try:
        carrier=([str(CORE),"awg","run","--config",str(base/"awg.json")] if "awg_config" in c
                 else [str(CORE),"-c",str(base/"tunnel.toml")])
        order=(carrier,) if overlay is None else ((overlay,carrier) if overlay[3]=="listen" else (carrier,overlay))
        for args in order:
            if not stopped:proc.append(subprocess.Popen(args,cwd=base))
        while not stopped:
            if any(p.poll() is not None for p in proc):return 1
            time.sleep(.25)
        return 0
    finally:
        for p in proc:
            if p.poll() is None:p.terminate()
        for p in proc:
            try:p.wait(timeout=4)
            except subprocess.TimeoutExpired:p.kill();p.wait()


if __name__=="__main__":
    sys.exit(run(sys.argv[1]))
