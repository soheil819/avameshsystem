#!/usr/bin/env python3
"""Exercise the actual panel HTTP handler without network nodes or real accounts."""
import gzip
import http.client
from pathlib import Path
import runpy
import tempfile
from unittest.mock import patch

here = Path(__file__).resolve().parent
support = runpy.run_path(str(here / 'check-panel-auth-policy.py'))
panel = support['panel']

def get(address, route, **headers):
    connection = http.client.HTTPConnection(*address, timeout=6)
    try:
        connection.request('GET', route, headers=headers)
        response = connection.getresponse()
        return response.status, {key.lower(): val for key, val in response.getheaders()}, response.read()
    finally:
        connection.close()

with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    with patch.object(panel, 'BASE', base), patch.object(panel, 'DB', base/'state.sqlite3'), support['running_panel'](https='0', remote=False) as address:
        def request(route, **headers):
            return get(('127.0.0.1', address), route, **headers)

        for asset in ('panel-app.js', 'visual-theme.css', 'world_neon_4096x2048.svg', 'world_equirectangular_4096x2048.svg'):
            route = '/assets/' + asset
            original = (here.parent/'web'/'assets'/asset).read_bytes()
            status, plain_headers, plain = request(route)
            assert status == 200 and plain == original
            assert 'content-encoding' not in plain_headers
            status, headers, packed = request(route, **{'Accept-Encoding': 'br, gzip'})
            assert status == 200 and headers['content-encoding'] == 'gzip'
            assert headers['vary'] == 'Accept-Encoding' and headers['cache-control'] == 'no-cache'
            assert len(packed) == int(headers['content-length']) and gzip.decompress(packed) == original
            assert len(packed) < len(plain)
            status, cached, body = request(route, **{'If-None-Match': headers['etag'], 'Accept-Encoding': 'gzip'})
            assert status == 304 and body == b'' and cached['etag'] == headers['etag']
            assert cached['vary'] == 'Accept-Encoding' and 'content-encoding' not in cached
            status, _, _ = request(route, **{'If-None-Match': 'W/"outdated"', 'Accept-Encoding': 'gzip'})
            assert status == 200
            status, opted_out, body = request(route, **{'Accept-Encoding': 'gzip;q=0, *;q=1'})
            assert status == 200 and 'content-encoding' not in opted_out and body == original
            print(f'{asset}: {len(plain):,} → {len(packed):,} bytes; 304 sends no body')

        status, html, body = request('/', **{'Accept-Encoding': 'gzip'})
        assert status == 200 and html['cache-control'] == 'no-store'
        assert html['content-encoding'] == 'gzip' and 'etag' not in html and b'panel-app.js' in gzip.decompress(body)
        for route, expected_status in (('/api/v1/auth/session',200),('/api/v1/servers',401)):
            status, headers, _ = request(route, **{'Accept-Encoding':'gzip', 'If-None-Match':'*'})
            assert status == expected_status and headers['cache-control'] == 'no-store'
            assert 'content-encoding' not in headers and 'etag' not in headers
        print('HTML privacy and API cache headers unchanged')
