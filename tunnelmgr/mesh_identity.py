"""Bootstrap missing host pins only against independently supplied SHA256 fingerprints."""
import base64
import hashlib
import hmac
import ipaddress
import os
import pwd
import re
import stat
import subprocess
import tempfile
from pathlib import Path

import mesh_wg_enrollment as wg

FP = re.compile(r'SHA256:[A-Za-z0-9+/]{43}')
ERROR = 'اثر انگشت مستقل با میزبان تطبیق نداشت یا پاسخ معتبر نبود. هیچ کلید جدیدی ثبت نشد.'


def fingerprint(encoded):
    data = base64.b64decode(encoded, validate=True)
    if len(data)!=51 or not data.startswith(b'\0\0\0\x0bssh-ed25519\0\0\0\x20'):
        raise ValueError(ERROR)
    return 'SHA256:'+base64.b64encode(hashlib.sha256(data).digest()).decode().rstrip('=')


def verified(alias, encoded, expected):
    sid, addr = alias.split('@')
    if (not wg.ID.fullmatch(sid) or sid=='local' or '%' in addr or str(ipaddress.ip_address(addr))!=addr
            or not FP.fullmatch(expected) or not hmac.compare_digest(fingerprint(encoded),expected)):
        raise ValueError(ERROR)


def registry():
    try:
        return wg.pins()
    except FileNotFoundError:
        if not wg.rpc.profile._safe_directory(wg.PINS.parent.lstat()):
            raise ValueError(ERROR)
        return {}


def plan(servers, base):
    trusted = wg.trusted_pins(servers)
    aliases = {s['id']:s['id']+'@'+s['host'] for s in servers}
    # Resolve identities and jumps even for the unknown rows. A blank in a
    # plan is NEVER accepted by the normal transport.
    provisional = dict(trusted)
    for alias in aliases.values():
        if alias not in trusted and any(a.split('@')[0]==alias.split('@')[0] or
                                        a.split('@')[1]==alias.split('@')[1] for a in trusted):
            raise ValueError(ERROR)
        provisional.setdefault(alias,'pending')
    if not 1<=len(servers)<=7 or len(aliases)!=len(servers) or len({s['host'] for s in servers})!=len(servers):
        raise ValueError(ERROR)
    index = {s['id']:s for s in servers}
    nodes = tuple(wg.destination(index[k],base,provisional,index) for k in sorted(index))
    if any(n.problem for n in nodes):
        raise ValueError(ERROR)
    return nodes


def collect(node, hop, expected):
    """No credential is offered to a candidate. Only a verified hop may run the fixed probe."""
    command=['/usr/bin/ssh-keyscan','-T','5','-t','ed25519',node.host]
    if hop:
        import shlex
        with wg._sealed_host(hop) as path:
            command=wg._ssh_args(hop,path)+['--','root@'+hop.host,
                    shlex.join(['/usr/sbin/runuser','-u','tunnelmgr','--',*command])]
            data=probe(command)
    else:
        data=probe(command)
    lines=[line.split() for line in data.splitlines() if line.strip() and not line.startswith('#')]
    if len(lines)!=1 or len(lines[0])!=3 or lines[0][:2]!=[node.host,'ssh-ed25519']:
        raise ValueError(ERROR)
    encoded=lines[0][2]
    verified(node.name+'@'+node.host,encoded,expected)
    return encoded


def probe(argv):
    proc=subprocess.run(argv,stdin=subprocess.DEVNULL,capture_output=True,timeout=14,
                        env={'PATH':'/usr/bin:/bin','LC_ALL':'C'})
    if proc.returncode or len(proc.stdout)>1024:
        raise ValueError(ERROR)
    return proc.stdout.decode('ascii')


def trusted_file(nodes, content):
    """Match an administrator's existing OpenSSH trust file, including hashed IPs."""
    if (not isinstance(content,str) or not 1<=len(content.encode('utf-8'))<=32768
            or re.search(r'-----BEGIN [^\r\n]*PRIVATE KEY-----',content)):
        raise ValueError(ERROR)
    wanted = {n.host:n for n in nodes if n.pin=='pending'}
    selected, revoked = {}, set()
    for line in content.splitlines():
        parts = line.split()
        if not parts or parts[0].startswith('#'):
            continue
        if parts[0]=='@revoked' and len(parts)>=4 and parts[2]=='ssh-ed25519':
            revoked.add(parts[3])
        if len(parts)<3 or parts[0].startswith('@') or parts[1]!='ssh-ed25519':
            continue
        host, _, encoded = parts[:3]
        if host.startswith('|1|'):
            try:
                _, _, salt, saved = host.split('|')
                salt, saved = (base64.b64decode(x,validate=True) for x in (salt,saved))
                if len(salt)!=20 or len(saved)!=20:
                    continue
                matches={addr for addr in wanted if hmac.compare_digest(
                    hmac.digest(salt,addr.encode('ascii'),'sha1'),saved)}
            except ValueError:
                continue
        elif any(c in host for c in '!*?[]|'):
            continue
        else:
            matches=wanted.keys() & set(host.split(','))
        if not matches:
            continue
        fingerprint(encoded)
        for addr in matches:
            selected.setdefault(addr,set()).add(encoded)
    supplied={}
    for addr, keys in selected.items():
        if len(keys)!=1 or keys & revoked:
            raise ValueError(ERROR)
        supplied[wanted[addr].name]=fingerprint(next(iter(keys)))
    # A missing destination's jump must be trusted already or in this same batch.
    return {n.name:supplied[n.name] for n in nodes if n.name in supplied and (
        n.jump is None or n.jump.pin!='pending' or n.jump.name in supplied)}


def enroll(nodes, supplied, current, privileged, authorized, *, partial=False):
    from dataclasses import replace
    unknown={n.name for n in nodes if n.pin=='pending'}
    if (not unknown or not isinstance(supplied,dict) or not supplied or not set(supplied)<=unknown
            or (not partial and set(supplied)!=unknown)
            or not all(isinstance(x,str) and FP.fullmatch(x) for x in supplied.values())
            or any(n.name in supplied and n.jump and n.jump.pin=='pending'
                   and n.jump.name not in supplied for n in nodes)):
        raise ValueError(ERROR)
    confirmed={}
    additions={}
    for node in sorted(nodes,key=lambda n:n.jump is not None):
        if node.name in supplied:
            expected=supplied[node.name]
            hop=confirmed[node.jump.name] if node.jump else None
            encoded=collect(node,hop,expected)
            alias=node.name+'@'+node.host
            verified(alias,encoded,expected)
            additions[alias]=[encoded,expected]
            node=replace(node,pin=encoded)
        confirmed[node.name]=node
    if not authorized() or current()!=nodes:
        raise ValueError(wg.STALE)
    reply=privileged(dict(op='mesh-trust-add',id='mesh',entries=additions),timeout=10)
    if reply!={'ok':True} or not all(registry().get(k)==v[0] for k,v in additions.items()):
        raise ValueError('ثبت اعتماد میزبان قابل تأیید نیست. فهرست را دوباره بخوانید.')
    return {'ok':True}


def append(req):
    """Root-only fixed destination. Preserve existing verified pins, never replace an identity."""
    if (os.geteuid()!=0 or set(req)!={'op','id','entries'} or req['id']!='mesh'
            or req['op']!='mesh-trust-add' or not isinstance(req['entries'],dict)
            or not 1<=len(req['entries'])<=7):
        raise ValueError(ERROR)
    path=wg.PINS
    existing=registry()
    before=path.read_bytes() if path.exists() else b''
    if path.exists() and (path.lstat().st_nlink!=1 or not stat.S_ISREG(path.lstat().st_mode)):
        raise ValueError(ERROR)
    data=before+(b'\n' if before and not before.endswith(b'\n') else b'')
    for alias, pair in req['entries'].items():
        if not isinstance(pair,list) or len(pair)!=2:
            raise ValueError(ERROR)
        encoded, expected=pair
        verified(alias,encoded,expected)
        if encoded in existing.values() or any(a.split('@')[0]==alias.split('@')[0] or
                                              a.split('@')[1]==alias.split('@')[1] for a in existing):
            raise ValueError(ERROR)
        existing[alias]=encoded
        data+=f'{alias} ssh-ed25519 {encoded}\n'.encode('ascii')
    if len(data)>8192:
        raise ValueError(ERROR)
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as out:
        try:
            os.fchown(out.fileno(),0,pwd.getpwnam('tunnelmgr').pw_gid)
            os.fchmod(out.fileno(),0o640)
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
            if path.exists():
                if path.is_symlink() or path.read_bytes()!=before:
                    raise ValueError(ERROR)
                os.replace(out.name,path)
            elif not before:
                os.link(out.name,path)
            else:
                raise ValueError(ERROR)
        finally:
            Path(out.name).unlink(missing_ok=True)
    return {'ok':registry()==existing}
