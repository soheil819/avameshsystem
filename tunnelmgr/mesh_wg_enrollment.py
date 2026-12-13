"""Web-admin enrollment of the exact current registry, independent of Apply."""
from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
from dataclasses import asdict, dataclass
import fcntl
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import stat
import subprocess
import threading
import time

import mesh_wg_consent as rpc

PINS = Path('/etc/tunnelmgr/mesh-wireguard-hosts')
SYSTEM_KNOWN_HOSTS = Path('/etc/ssh/ssh_known_hosts')
SYSTEM_KNOWN_HOSTS_LIMIT = 256 * 1024
RELAY = ('/usr/sbin/runuser -u tunnelmgr -- /usr/bin/python3 -IB '
         '/opt/tunnelmgr/tunnelmgr/mesh_wg_consent.py')
ID = re.compile('[a-z0-9][a-z0-9_-]{0,47}')
BUSY = 'عملیات Mesh در حال اجرا است. پس از پایان دوباره بررسی کنید.'
STALE = 'فهرست یا نشست تغییر کرده یا تأیید منقضی شده است. فهرست را دوباره بررسی کنید.'


def pins():
    """Exact OpenSSH aliases only. No wildcard, trust-on-first-use or network discovery."""
    if not rpc.profile._safe_directory(PINS.parent.lstat()):
        raise ValueError('Unsafe pin directory')
    fd = os.open(PINS, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid or info.st_mode & 0o022
                or info.st_size > 8192):
            raise ValueError('Unsafe pin registry')
        data = stream.read(8193)
    if len(data) > 8192:
        raise ValueError('Oversized pin registry')
    result = {}
    for line in data.decode('ascii').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        alias, kind, encoded = line.split()
        sid, host = alias.split('@')
        raw = base64.b64decode(encoded, validate=True)
        if (not ID.fullmatch(sid) or sid == 'local' or str(ipaddress.ip_address(host)) != host
                or '%' in host or kind != 'ssh-ed25519' or len(raw) != 51
                or not raw.startswith(b'\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20')
                or alias in result or encoded in result.values()):
            raise ValueError('Invalid or duplicate host pin')
        result[alias] = encoded
    return result


def _optional_mesh_pins():
    try:
        return pins()
    except FileNotFoundError:
        if not rpc.profile._safe_directory(PINS.parent.lstat()):
            raise ValueError('Unsafe pin directory')
        return {}


def _system_host_keys(path, wanted):
    """Reuse exact host keys explicitly provisioned by root, never TOFU."""
    try:
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except FileNotFoundError:
        return {}
    try:
        if not rpc.profile._safe_directory(os.fstat(directory)):
            raise ValueError('Unsafe system SSH trust directory')
        try:
            fd = os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        except FileNotFoundError:
            return {}
        with os.fdopen(fd, 'rb') as stream:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid or info.st_mode & 0o022
                    or info.st_nlink != 1 or info.st_size > SYSTEM_KNOWN_HOSTS_LIMIT):
                raise ValueError('Unsafe system SSH trust file')
            data = stream.read(SYSTEM_KNOWN_HOSTS_LIMIT + 1)
    finally:
        os.close(directory)
    if len(data) > SYSTEM_KNOWN_HOSTS_LIMIT:
        raise ValueError('Oversized system SSH trust file')
    result, revoked = {}, set()
    for line in data.splitlines():
        # Comments may contain arbitrary text. Only parse the key fields.
        parts = line.split(None, 4)
        if not parts or parts[0].startswith(b'#'):
            continue
        if parts[0] == b'@revoked' and len(parts) >= 4 and parts[2] == b'ssh-ed25519':
            revoked.add(parts[3])
        if len(parts) < 3 or parts[0].startswith(b'@') or parts[1] != b'ssh-ed25519':
            continue
        # Do not import trust from wildcard, negated, hashed, or bracketed host lists.
        if any(c in parts[0] for c in b'!*?[]|'):
            continue
        matches = wanted.intersection(parts[0].split(b','))
        if not matches:
            continue
        encoded = parts[2]
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) != 51 or not raw.startswith(b'\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20'):
            raise ValueError('Invalid system SSH host key')
        for host in matches:
            result.setdefault(host, set()).add(encoded)
    keys = {}
    for host, values in result.items():
        if len(values) != 1 or values.intersection(revoked):
            raise ValueError('Conflicting or revoked system SSH host key')
        keys[host.decode('ascii')] = next(iter(values)).decode('ascii')
    return keys


def trusted_pins(servers):
    """Use Mesh pins first, then an exact key from Core's root-managed trust."""
    explicit = _optional_mesh_pins()
    candidates = {}
    for server in servers:
        sid, host = server.get('id'), server.get('host')
        if not isinstance(sid, str) or not ID.fullmatch(sid) or sid == 'local' or not isinstance(host, str):
            continue
        try:
            if '%' in host or str(ipaddress.ip_address(host)) != host:
                continue
        except ValueError:
            continue
        alias = sid + '@' + host
        if not any(a.split('@')[0] == sid or a.split('@')[1] == host for a in explicit):
            candidates[alias] = host
    if not candidates:
        return explicit
    keys = _system_host_keys(SYSTEM_KNOWN_HOSTS, {x.encode('ascii') for x in candidates.values()})
    combined = dict(explicit)
    for alias, host in candidates.items():
        if host not in keys:
            continue
        key = keys[host]
        if key in combined.values():
            raise ValueError('A system SSH host key is shared by multiple Mesh nodes')
        combined[alias] = key
    return combined


@dataclass(frozen=True)
class Node:
    name: str
    host: str
    pin: str = ''
    identity: str = ''
    revision: tuple = ()
    problem: str = ''
    jump: Node | None = None


def destination(server, base, trusted, registry=None):
    sid = server['id']
    if not ID.fullmatch(sid) or sid == 'local':
        raise ValueError('Invalid managed node')
    try:
        addr = ipaddress.ip_address(server['host'])
        host = str(addr)
        if (host != server['host'] or '%' in host or addr.is_unspecified or addr.is_loopback
                or addr.is_multicast or addr.is_link_local or addr.is_reserved
                or (addr.version == 6 and addr.ipv4_mapped is not None)
                or server.get('user') != 'root'
                or server.get('proxy_line_id')):
            raise ValueError()
    except ValueError:
        return Node(sid, '', problem='destination')
    pin = trusted.get(sid+'@'+host)
    if not pin:
        return Node(sid, host, problem='pin')
    keydir = base / 'ssh-keys'
    path = keydir / (sid+'.key')
    try:
        info, directory = path.lstat(), keydir.stat()
        if (server.get('identity') != str(path) or keydir.resolve() != keydir
                or directory.st_uid != os.geteuid() or directory.st_mode & 0o022
                or not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()
                or info.st_mode & 0o077 or info.st_nlink != 1):
            raise ValueError()
    except (OSError, ValueError):
        return Node(sid, host, problem='identity')
    hop = None
    if jump_id := server.get('proxy_server_id'):
        jump_server = (registry or {}).get(jump_id) if isinstance(jump_id,str) else None
        if (not jump_server or jump_id == sid or jump_server.get('host') == host
                or jump_server.get('proxy_server_id') or jump_server.get('proxy_line_id')):
            return Node(sid, host, problem='destination')
        hop = destination(jump_server, base, trusted)
        if hop.problem:
            return Node(sid, host, problem=hop.problem)
    return Node(sid, host, pin, str(path),
                (server.get('created_at'), info.st_dev, info.st_ino, info.st_ctime_ns), jump=hop)


def roster(servers, base):
    if not 1 <= len(servers) <= 7:
        raise ValueError('برای فعال‌سازی، Core و یک تا هفت نود ثبت‌شده لازم است.')
    try:
        trusted = trusted_pins(servers)
    except (ValueError, OSError):
        trusted = {}
    registry = {s['id']:s for s in servers}
    nodes = [destination(s, base, trusted, registry) for s in servers]
    if len({s.name for s in nodes}) != len(nodes) or len({s.host for s in nodes if s.host}) != sum(
            bool(s.host) for s in nodes):
        raise ValueError('هویت یا مقصد نود تکراری است.')
    # Enable Core last. Never remove an existing marker on any host.
    return tuple(sorted(nodes, key=lambda s: s.name)) + (Node('local', 'Core'),)


def generation(nodes):
    raw = json.dumps([rpc.VERSION, rpc.PROTOCOL, [asdict(n) for n in nodes]], sort_keys=True)
    return hashlib.sha256(raw.encode()).hexdigest()


@contextmanager
def _host_file(node):
    """OpenSSH reads exactly the reviewed public host key, even during pin rotation."""
    alias = node.name+'@'+node.host
    if node.problem or not node.pin or trusted_pins([{'id':node.name,'host':node.host}]).get(alias) != node.pin:
        raise ValueError('Missing or changed host pin')
    with _sealed_host(node) as path:
        yield path


@contextmanager
def _sealed_host(node):
    alias = node.name+'@'+node.host
    data = f'{alias} ssh-ed25519 {node.pin}\n'.encode('ascii')
    fd = os.memfd_create('mesh-host', os.MFD_CLOEXEC | os.MFD_ALLOW_SEALING)
    try:
        if os.write(fd,data) != len(data):
            raise OSError('Incomplete SSH pin')
        # Linux UAPI linux/fcntl.h. Some Python builds omit the named constants.
        add_seals = getattr(fcntl, 'F_ADD_SEALS', 1033)
        seals = (getattr(fcntl, 'F_SEAL_SEAL', 1) | getattr(fcntl, 'F_SEAL_SHRINK', 2) |
                 getattr(fcntl, 'F_SEAL_GROW', 4) | getattr(fcntl, 'F_SEAL_WRITE', 8))
        fcntl.fcntl(fd, add_seals, seals)
        # ssh closes inherited descriptors. Keep the sealed snapshot open in the parent.
        yield f'/proc/{os.getpid()}/fd/{fd}'
    finally:
        os.close(fd)


def _ssh_args(node, known_hosts):
    alias = node.name+'@'+node.host
    # No ambient config, passwords, dynamic proxy selection, reuse or retry.
    args = ['/usr/bin/ssh','-F','/dev/null','-T','-p','22','-i',node.identity]
    for option in ('StrictHostKeyChecking=yes','HostKeyAlgorithms=ssh-ed25519',
                   'HostKeyAlias='+alias,
                   'GlobalKnownHostsFile=/dev/null','UpdateHostKeys=no','VerifyHostKeyDNS=no',
                   'IdentityAgent=none','IdentitiesOnly=yes','PreferredAuthentications=publickey',
                   'BatchMode=yes','ControlMaster=no','ControlPath=none','ClearAllForwardings=yes',
                   'ForwardAgent=no','ConnectTimeout=6','ConnectionAttempts=1'):
        args.extend(['-o',option])
    return args+['-o','UserKnownHostsFile='+known_hosts]


def _ssh(node, command, payload, timeout):
    with ExitStack() as stack:
        args = _ssh_args(node, stack.enter_context(_host_file(node)))
        if node.jump:
            hop = node.jump
            # The only optional proxy is the exact reviewed, separately pinned
            # registry hop. It opens one fixed stdio stream; no remote command.
            target = f'[{node.host}]:22' if ':' in node.host else f'{node.host}:22'
            jump_argv = _ssh_args(hop, stack.enter_context(_host_file(hop)))
            jump_argv.extend(['-W', target, '--', 'root@'+hop.host])
            args.extend(['-o','ProxyCommand='+shlex.join(jump_argv)])
        args.extend(['--','root@'+node.host,command])
        proc = subprocess.run(args, input=json.dumps(payload).encode(), capture_output=True,
                              timeout=timeout, env={'PATH':'/usr/bin:/bin','LC_ALL':'C'})
    if proc.returncode or len(proc.stdout) > 2_000_000:
        raise RuntimeError('Pinned management channel unavailable')
    return json.loads(proc.stdout)


def mesh_transport(server, base, dispatcher, payload, registry=None):
    """Only the existing unprivileged Mesh dispatcher, never the generic SSH fallback."""
    if payload.get('op') == 'mesh-profile':
        request = payload.get('request')
        if not isinstance(request,dict) or request.get('op') != 'profile' or request.get('group') != 'network':
            raise ValueError('Invalid Mesh profile request')
    if payload.get('op') not in ('network-info', 'mesh-profile-snapshot', 'mesh-wg-host-check',
                                 'mesh-wg-verify','mesh-keygen','mesh-profile'):
        raise ValueError('Invalid Mesh transport')
    command = ('/usr/sbin/runuser -u tunnelmgr -- /usr/bin/env TUNNELMGR_HOME=/var/lib/tunnelmgr '
               '/usr/bin/python3 -IB -c ' + shlex.quote(dispatcher))
    fleet = list(registry.values()) if registry else [server]
    result = _ssh(destination(server, base, trusted_pins(fleet), registry), command, payload, 180)
    if isinstance(result, dict) and result.get('error'):
        raise RuntimeError(result['error'])
    return result


def contact(node, body, privileged):
    rpc.validate(body)
    if node.name == 'local':
        return privileged(body, timeout=8)
    return _ssh(node, RELAY, body, 15)


def check(node, action, digest, privileged, challenge=None):
    if node.problem:
        return {'state':node.problem}
    try:
        reply = contact(node, rpc.request(action, digest, challenge), privileged)
        if (not isinstance(reply, dict) or reply.get('version') != rpc.VERSION
                or type(reply.get('protocol')) is not int or reply['protocol'] != rpc.PROTOCOL
                or reply.get('generation') != digest):
            return {'state':'incompatible'}
        state = reply.get('state')
        if state not in ('disabled','enabled','unsafe','tools') and not (
                state == 'created' and action == 'enable'):
            return {'state':'incompatible'}
        expected = {'protocol','version','generation','state'}
        if action == 'prepare' and state == 'disabled':
            expected.add('challenge')
            if not re.fullmatch('[a-f0-9]{64}', reply.get('challenge','')):
                return {'state':'incompatible'}
        if set(reply) != expected:
            return {'state':'incompatible'}
        return reply
    except Exception:
        # A failure after transmission never proves that the marker was not created.
        return {'state':'unknown'}


def inspect(nodes, action, digest, privileged):
    with ThreadPoolExecutor(max_workers=len(nodes)) as pool:
        results = pool.map(lambda n:check(n,action,digest,privileged), nodes)
        return dict(zip(nodes, results))


def report(nodes, states, outcomes=None):
    return [dict(id=n.name, host=n.host, state=states[n]['state'],
                 outcome=(outcomes or {}).get(n,'untouched')) for n in nodes]


class Coordinator:
    def __init__(self):
        self.admission = threading.Lock()
        self.control = threading.Lock()
        self.pending = {}
        self.reviews = {}
        self.active = None

    @contextmanager
    def exclusive(self):
        if not self.admission.acquire(blocking=False):
            raise ValueError(BUSY)
        try:
            yield
        finally:
            self.admission.release()

    def start(self, job, *args, **kwargs):
        automatic = kwargs.get('automatic', False)
        with self.exclusive():
            if automatic:
                # Reserve the job while serialized, but don't occupy admission
                # throughout reconciliation: a confirmed removal can wait its turn.
                started = job.start(*args, **kwargs, background=True)
            with self.control:
                self.pending.clear()
                if automatic:
                    # Removal still compares a fresh ownership snapshot before
                    # executing. Starting a probe alone need not revoke its ticket.
                    self.reviews = {k:v for k,v in self.reviews.items()
                                    if v[2] in ('remove','restore')}
                else:
                    self.reviews.clear()
            if not automatic:
                return job.start(*args, **kwargs)
        return job.wait_result(started['id'])

    def check_removal_ticket(self, session, body):
        """Check consent before reserving priority; take() consumes it after waiting."""
        ticket = body.get('ticket')
        with self.control:
            row = self.reviews.get(ticket) if isinstance(ticket, str) else None
            if (not row or row[0] is not session or row[1] <= time.monotonic()
                    or row[2] != 'remove' or row[4]['scope'] != 'active'
                    or body.get('confirm') is not True):
                raise ValueError(STALE)

    def issue(self, session, action, nodes, value=None):
        now=time.monotonic()
        with self.control:
            self.reviews={k:v for k,v in self.reviews.items() if v[0] is not session and v[1]>now}
            if len(self.reviews)>=32:
                raise ValueError(BUSY)
            ticket=secrets.token_hex(32)
            self.reviews[ticket]=(session,now+180,action,nodes,value)
        return ticket

    def take(self,session,action,body,nodes):
        ticket=body.get('ticket')
        with self.control:
            row=self.reviews.get(ticket) if isinstance(ticket,str) else None
            if not row or row[0] is not session or row[2]!=action:
                raise ValueError(STALE)
            del self.reviews[ticket]
            if row[1]<=time.monotonic() or row[3]!=nodes or body.get('confirm') is not True:
                raise ValueError(STALE)
            return row[4]

    def cancel(self, session, body):
        if set(body) != {'ticket'} or not isinstance(body['ticket'],str):
            raise ValueError(STALE)
        ticket = body['ticket']
        with self.control:
            if self.active and self.active[0] is session and self.active[1] == ticket:
                self.active[2].set()
            elif ticket in self.reviews and self.reviews[ticket][0] is session:
                del self.reviews[ticket]
            elif ticket in self.pending and self.pending[ticket][0] is session:
                del self.pending[ticket]
            else:
                raise ValueError(STALE)
        return {'cancel_requested':True}

    def review(self, session, current, privileged):
        nodes = current()
        digest = generation(nodes)
        states = inspect(nodes, 'inspect', digest, privileged)
        rows = report(nodes, states)
        reply = dict(nodes=rows, generation=digest)
        with self.control:
            now = time.monotonic()
            self.pending = {k:v for k,v in self.pending.items() if v[0] is not session and v[1] > now}
            if (all(row['state'] in ('enabled','disabled') for row in rows)
                    and any(row['state']=='disabled' for row in rows)):
                if len(self.pending) >= 32:
                    raise ValueError(BUSY)
                ticket = secrets.token_hex(32)
                self.pending[ticket] = (session, now+120, nodes, rows)
                reply['ticket'] = ticket
        return reply

    def confirm(self, session, body, current, privileged, authorized):
        if (set(body) != {'ticket','generation','confirm'} or body['confirm'] is not True
                or not isinstance(body['ticket'],str)):
            raise ValueError(STALE)
        ticket = body['ticket']
        stop = threading.Event()
        with self.control:
            entry = self.pending.get(ticket)
            if not entry or entry[0] is not session:
                raise ValueError(STALE)
            self.pending.clear()
            _, deadline, nodes, preview = entry
            digest = generation(nodes)
            if time.monotonic() >= deadline or body['generation'] != digest:
                raise ValueError(STALE)
            self.active = (session, ticket, stop)
        try:
            if current() != nodes:
                raise ValueError(STALE)
            prepared = inspect(nodes, 'prepare', digest, privileged)
            if report(nodes, prepared) != preview:
                return dict(result='changed',nodes=report(nodes,prepared))
            actions = {}
            result = 'complete'
            for node in nodes:
                if prepared[node]['state'] == 'enabled':
                    continue
                if stop.is_set():
                    result = 'cancelled'
                    break
                try:
                    valid = time.monotonic() < deadline and authorized() and current() == nodes
                except Exception:
                    valid = False
                if not valid:
                    result = 'changed'
                    break
                if stop.is_set():
                    result = 'cancelled'
                    break
                reply = check(node,'enable',digest,privileged,prepared[node]['challenge'])
                if reply['state'] not in ('enabled','created'):
                    actions[node] = 'uncertain'
                    result = 'interrupted'
                    break
                actions[node] = reply['state']
            final = inspect(nodes,'inspect',digest,privileged)
            if result == 'complete':
                try:
                    if stop.is_set():
                        result = 'cancelled'
                    elif not authorized() or current() != nodes or any(row['state']!='enabled' for row in final.values()):
                        result = 'changed'
                except Exception:
                    result = 'changed'
            reply = dict(result=result, generation=digest, nodes=report(nodes,final,actions))
            if result == 'complete':
                reply['continue_ticket'] = self.issue(session, 'ready', nodes, digest)
            return reply
        finally:
            with self.control:
                self.active = None
