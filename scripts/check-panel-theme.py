"""Exercise the real entry point and theme handlers with no sockets or logins."""
from pathlib import Path
import sys
import tempfile
import threading
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'tunnelmgr'))
import tunnelctl as panel


def check():
    with patch.object(panel, 'ThreadingHTTPServer') as server, \
            patch.object(panel, 'MeshEventCoordinator'), patch.object(threading.Thread, 'start'):
        panel.server('127.0.0.1', 0)
    handler = server.call_args.args[1]
    with panel.db() as db:
        db.executemany("INSERT INTO accounts(name,role,digest) VALUES(?,'viewer',?)",
                       [('one', 'fixture-one'), ('two', 'fixture-two')])
        db.commit()

    def request(path='/api/v1/settings/theme', body=None, user='one', role='viewer'):
        h = object.__new__(handler)
        h.path = path
        h.role = lambda: role
        h.session = lambda: {'name': user}
        h.body = lambda: body
        h.send = lambda status, data, *args: (status, data)
        h.send_static = lambda data, *args, **kwargs: (200, data)
        return h.do_GET() if body is None else h.do_POST()

    status, html = request('/')
    assert status == 200 and html == (root / 'web/index.html').read_bytes()
    for asset in ('visual-theme.css', 'ui-language.js', 'panel-theme.js', 'panel-app.js'):
        path = '/assets/' + asset
        assert path.encode() in html
        assert request(path) == (200, (root / 'web/assets' / asset).read_bytes())

    default = {'palette': 'teal', 'layout_theme': 'classic'}
    assert request() == (200, default)
    for layout in ('classic', 'atlas', 'glass'):
        assert request(body={'layout_theme': layout})[0] == 200
        for palette in ('teal', 'blue', 'mint', 'amber', 'coral', 'rose', 'violet', 'ice'):
            assert request(body={'palette': palette})[0] == 200
            assert request() == (200, {'palette': palette, 'layout_theme': layout})
    assert request(user='two') == (200, default)
    assert request(body={'layout_theme': 'neon'})[0] == 400
    assert request(body={'layout_theme': 'atlas'}, role=None)[0] == 401
    assert request(body={'layout_theme': 'atlas'}, role='mfa_verify')[0] == 403
    assert request() == (200, {'palette': 'ice', 'layout_theme': 'glass'})
    print('Panel entry, bundles, 24 stored combinations, isolation and rejection checks passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp, patch.object(panel, 'BASE', Path(tmp)), \
            patch.object(panel, 'DB', Path(tmp) / 'fixture.sqlite3'):
        check()
