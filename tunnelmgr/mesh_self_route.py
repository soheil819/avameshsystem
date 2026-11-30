"""Per-node management route requests carried over the existing controller SSH channel."""
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
import time

FRESH_SECONDS = 600
REQUEST_SECONDS = 300
ID = re.compile(r'[a-z0-9][a-z0-9_-]{0,47}')
TOKEN = re.compile(r'[0-9a-f]{32}')
HOST_KEY = '/etc/ssh/ssh_host_ed25519_key.pub'
PUBKEY = re.compile(r'ssh-ed25519 [A-Za-z0-9+/]{60,100}={0,2}')


def route_of(server):
    if server.get('proxy_server_id'):
        return 'jump:' + server['proxy_server_id']
    if server.get('proxy_line_id'):
        return 'outbound:' + server['proxy_line_id']
    return 'direct'


def parse_route(value):
    if value == 'direct':
        return '', ''
    mode, _, ident = (value if isinstance(value, str) else '').partition(':')
    if not ID.fullmatch(ident) or mode not in ('jump', 'outbound'):
        raise ValueError('مسیر اتصال نامعتبر است')
    return (ident, '') if mode == 'jump' else ('', ident)


def public_host_key():
    try:
        value = ' '.join(Path(HOST_KEY).read_text().split()[:2])
    except OSError:
        return None
    return value if PUBKEY.fullmatch(value) else None


def make_offer(server, servers, outbound_ids, *, now=None):
    ident = server['id']
    # Routes cannot form chains. Do not offer indirect routes while this node
    # is itself a configured jump for another node.
    is_jump = any(x.get('proxy_server_id') == ident for x in servers)
    routes = ['direct']
    if not is_jump:
        routes += ['jump:' + x['id'] for x in servers if x['id'] != ident
                   and x.get('identity') and route_of(x) == 'direct']
        routes += ['outbound:' + key for key in outbound_ids if ID.fullmatch(key)]
    return {'node': ident, 'current': route_of(server), 'options': sorted(set(routes)),
            'observed': int(time.time() if now is None else now)}


def _read(base):
    try:
        data = json.loads((base / 'mesh-self-route.json').read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


@contextlib.contextmanager
def _locked(base):
    with (base / 'mesh-self-route.lock').open('a') as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield


def _write(base, data):
    fd, path = tempfile.mkstemp(prefix='.self-route-', dir=base)
    try:
        with os.fdopen(fd, 'w') as stream:
            json.dump(data, stream, separators=(',', ':'))
        os.replace(path, base / 'mesh-self-route.json')
    finally:
        Path(path).unlink(missing_ok=True)


def _live_offer(state, now):
    offer = state.get('offer')
    if not isinstance(offer, dict) or not state.get('received_at'):
        return None
    return offer if 0 <= now - state['received_at'] <= FRESH_SECONDS else None


def status(base):
    now = int(time.time())
    state = _read(base)
    offer = _live_offer(state, now)
    pending = state.get('pending')
    result = state.get('result')
    if pending and pending['expires'] < now:
        result = {'id': pending['id'], 'ok': False,
                  'message': 'مهلت درخواست تمام شد؛ از پنل مرکزی وضعیت مسیر را بررسی کن.'}
        pending = None
    return {'available': offer is not None, 'offer': offer, 'pending': pending, 'result': result}


def enqueue(base, data):
    if not isinstance(data, dict) or set(data) != {'route'}:
        raise ValueError('فقط مسیر اتصال همین اسلیو قابل تغییر است')
    route = data['route']
    parse_route(route)
    now = int(time.time())
    with _locked(base):
        state = _read(base)
        offer = _live_offer(state, now)
        if not offer or route not in offer['options']:
            raise ValueError('این مسیر در فهرست فعلی پنل مرکزی نیست')
        pending = state.get('pending')
        if pending and pending['expires'] >= now:
            raise ValueError('درخواست قبلی هنوز در حال بررسی است')
        pending = {'id': secrets.token_hex(16), 'node': offer['node'], 'base': offer['current'],
                   'route': route, 'expires': now + REQUEST_SECONDS}
        _write(base, {**state, 'pending': pending, 'result': None})
    return {'ok': True, 'pending': pending}


def exchange(base, offer, receipt):
    """Called locally by the controller's existing SSH transport, not via HTTP."""
    if not isinstance(offer, dict) or not isinstance(offer.get('node'), str) or not ID.fullmatch(offer['node']):
        raise ValueError('invalid route offer')
    options = offer.get('options')
    if not isinstance(options, list) or len(options) > 512:
        raise ValueError('invalid route options')
    parse_route(offer.get('current'))
    for route in options:
        parse_route(route)
    now = int(time.time())
    with _locked(base):
        state = _read(base)
        pending = state.get('pending')
        outcome = state.get('result')
        if pending and pending.get('node') != offer['node']:
            pending = outcome = None
        if pending and isinstance(receipt, dict) and receipt.get('id') == pending['id']:
            pending = None
            outcome = {key: receipt[key] for key in ('id','ok','message')}
        _write(base, {'offer': offer, 'pending': pending, 'result': outcome, 'received_at': now})
    return {'ok': True, 'pending': pending if pending and pending['expires'] >= now else None,
            'host_key': public_host_key() if pending else None}


def validate_request(server, request, offer, now=None):
    if not isinstance(request, dict) or not isinstance(request.get('id'), str) or not TOKEN.fullmatch(request['id']):
        raise ValueError('درخواست مسیر نامعتبر است')
    now = int(time.time() if now is None else now)
    expires = request.get('expires')
    if type(expires) is not int or not now + 35 <= expires <= now + REQUEST_SECONDS + 30:
        raise ValueError('برای اعتبارسنجی مسیر وقت کافی نمانده است')
    if request.get('node') != server['id'] or request.get('base') != offer['current']:
        raise ValueError('مسیر از پنل مرکزی تغییر کرده؛ دوباره وضعیت را بخوان')
    route = request.get('route')
    if route not in offer['options']:
        raise ValueError('مسیر انتخابی دیگر در دسترس نیست')
    return parse_route(route)
