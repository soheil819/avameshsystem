#!/usr/bin/env python3
"""Real headless Firefox (WebDriver BiDi) UI verification against localhost HTTPS panel.

Uses only Python stdlib, Node 24 built-in WebSocket, and local Firefox — no package installs,
no real SSH, no external network access, no system network modifications.
"""
from __future__ import annotations

import base64
import contextlib
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

import importlib.util

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tunnelmgr'))
import tunnelctl as panel
import mesh_identity as identity
import mesh_panel as actions
import mesh_wg_enrollment as enroll

FIREFOX = os.environ.get('AVAMESH_FIREFOX') or '/Applications/Firefox.app/Contents/MacOS/firefox'
NODE = shutil.which('node') or '/usr/local/bin/node'

def _load_script(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / filename)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod

readiness_mod = _load_script('check_mesh_wg_readiness_mod', 'check-mesh-wg-readiness.py')
enrollment_mod = _load_script('check_mesh_wg_enrollment_mod', 'check-mesh-wg-enrollment.py')


BIDI_DRIVER_JS = r"""
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const firefoxBin = process.argv[1];
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avamesh-ff-'));

const ff = spawn(firefoxBin, [
  '--headless',
  '--no-remote',
  '--profile',
  profileDir,
  '--remote-debugging-port=0',
], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
});

let ws = null;
let seq = 1;
const pending = new Map();

function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = seq++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function cleanup() {
  try { if (ws) ws.close(); } catch {}
  try { ff.kill('SIGKILL'); } catch {}
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
}

process.on('exit', cleanup);
process.on('SIGTERM', () => { cleanup(); process.exit(0); });
process.on('SIGINT', () => { cleanup(); process.exit(0); });

async function boot() {
  const wsBase = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Firefox BiDi startup timeout: ' + buf)), 15000);
    ff.stderr.on('data', (chunk) => {
      buf += chunk.toString();
      const match = buf.match(/WebDriver BiDi listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    ff.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error('Firefox exited early with code ' + code + ': ' + buf));
    });
  });

  ws = new WebSocket(wsBase + '/session');
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.type === 'error') reject(new Error(`${msg.error}: ${msg.message}`));
      else resolve(msg.result);
    }
  });

  await call('session.new', {
    capabilities: { alwaysMatch: { acceptInsecureCerts: true } },
  });

  process.stdout.write(JSON.stringify({ ready: true }) + '\n');

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const req = JSON.parse(line);
    try {
      if (req.cmd === 'quit') {
        process.stdout.write(JSON.stringify({ id: req.id, ok: true }) + '\n');
        cleanup();
        process.exit(0);
      }
      const result = await call(req.method, req.params || {});
      process.stdout.write(JSON.stringify({ id: req.id, ok: true, result }) + '\n');
    } catch (err) {
      process.stdout.write(JSON.stringify({ id: req.id, ok: false, error: String(err && err.message || err) }) + '\n');
    }
  }
}

boot().catch((err) => {
  process.stderr.write(String(err && err.stack || err) + '\n');
  cleanup();
  process.exit(1);
});
"""


class FirefoxBiDi:
    def __init__(self):
        self.proc = subprocess.Popen(
            [NODE, '-e', BIDI_DRIVER_JS, FIREFOX],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        line = self.proc.stdout.readline()
        if not line:
            raise RuntimeError('BiDi driver failed: ' + self.proc.stderr.read())
        info = json.loads(line)
        if not info.get('ready'):
            raise RuntimeError('Unexpected BiDi handshake: ' + line)
        self.seq = 1

    def close(self):
        try:
            self._send({'id': 0, 'cmd': 'quit'})
        except Exception:
            pass
        try:
            self.proc.kill()
        except Exception:
            pass
        self.proc.wait(timeout=5)

    def _send(self, payload):
        self.proc.stdin.write(json.dumps(payload) + '\n')
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            raise RuntimeError('BiDi driver closed: ' + self.proc.stderr.read())
        return json.loads(line)

    def call(self, method, params=None):
        req_id = self.seq
        self.seq += 1
        res = self._send({'id': req_id, 'method': method, 'params': params or {}})
        if not res.get('ok'):
            raise RuntimeError(f'BiDi {method} failed: {res.get("error")}')
        return res['result']

    def new_context(self, origin, token):
        uc = self.call('browser.createUserContext')['userContext']
        ctx = self.call('browsingContext.create', {'type': 'tab', 'userContext': uc})['context']
        self.call('storage.setCookie', {
            'cookie': {
                'name': 'tunnelmgr_session',
                'value': {'type': 'string', 'value': token},
                'domain': '127.0.0.1',
                'path': '/',
                'secure': True,
            },
            'partition': {'type': 'storageKey', 'userContext': uc, 'sourceOrigin': origin},
        })
        self.call('browsingContext.navigate', {
            'context': ctx,
            'url': origin + '/#mesh',
            'wait': 'complete',
        })
        self.wait_until(ctx, 'Boolean(document.querySelector("#app") && !document.querySelector("#app").hidden && document.querySelector("#meshRoutedApply"))')
        return uc, ctx

    def close_context(self, uc):
        try:
            self.call('browser.removeUserContext', {'userContext': uc})
        except Exception:
            pass

    def eval(self, ctx, expr, await_promise=False):
        res = self.call('script.evaluate', {
            'expression': expr,
            'target': {'context': ctx},
            'awaitPromise': await_promise,
        })
        if res.get('type') == 'exception':
            raise RuntimeError('JS exception: ' + json.dumps(res.get('exceptionDetails')))
        return self._decode(res.get('result'))

    def _decode(self, val):
        if not isinstance(val, dict):
            return val
        t = val.get('type')
        if t in ('string', 'number', 'boolean'):
            return val['value']
        if t in ('null', 'undefined'):
            return None
        if t == 'array':
            return [self._decode(item) for item in val.get('value', [])]
        if t == 'object':
            return {k: self._decode(v) for k, v in val.get('value', [])}
        return val

    def wait_until(self, ctx, expr, timeout=12.0, desc=''):
        deadline = time.monotonic() + timeout
        last = None
        while time.monotonic() < deadline:
            last = self.eval(ctx, expr)
            if last:
                return last
            time.sleep(0.1)
        snap = self.eval(ctx, """JSON.stringify({
            appHidden: document.querySelector('#app')?.hidden,
            consentHidden: document.querySelector('#meshWgConsent')?.hidden,
            consentText: document.querySelector('#meshWgConsent')?.textContent,
            trustStatus: document.querySelector('#serverMeshTrustStatus')?.textContent,
            planResult: document.querySelector('#meshRoutedPlanResult')?.textContent,
            applyDisabled: document.querySelector('#meshRoutedApply')?.disabled,
            confirmHidden: document.querySelector('#meshWgConfirm')?.hidden,
            confirmText: document.querySelector('#meshWgConfirm')?.textContent,
        })""")
        raise AssertionError(f'Timed out waiting for {desc or expr}; last={last}; dom={snap}')

    def click(self, ctx, selector):
        self.wait_until(ctx, f'(() => {{ const el = document.querySelector({json.dumps(selector)}); return Boolean(el && !el.hidden && !el.disabled); }})()', desc=f'clickable {selector}')
        self.eval(ctx, f'document.querySelector({json.dumps(selector)}).click()')


@unittest.skipUnless(Path(FIREFOX).exists() and Path(NODE).exists(), 'Firefox + Node 24 required')
class UnifiedMeshBrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bidi = FirefoxBiDi()

    @classmethod
    def tearDownClass(cls):
        cls.bidi.close()

    def test_single_build_button_automatic_stages_cancel_failure_and_replay(self):
        with readiness_mod.fixture() as (root, port, admin_token, job):
            with panel.db() as db:
                db.execute('INSERT INTO accounts(name,role,digest) VALUES(?,?,?)', ('reader', 'viewer', 'unused'))
            viewer_token = panel._new_session('reader', 'viewer')
            origin = f'https://127.0.0.1:{port}'

            # Viewer sees neither removed buttons nor admin Mesh actions.
            v_uc, v_ctx = self.bidi.new_context(origin, viewer_token)
            try:
                viewer_dom = self.bidi.eval(v_ctx, """JSON.stringify({
                    enrollCount: document.querySelectorAll('#meshWgEnroll').length,
                    readinessCount: document.querySelectorAll('#meshWgReadiness').length,
                    applyHidden: document.querySelector('#meshRoutedApply')?.hidden,
                    removeHidden: document.querySelector('#meshRemove')?.hidden,
                })""")
                v = json.loads(viewer_dom)
                self.assertEqual(v['enrollCount'], 0)
                self.assertEqual(v['readinessCount'], 0)
                self.assertTrue(v['applyHidden'])
                self.assertTrue(v['removeHidden'])
            finally:
                self.bidi.close_context(v_uc)

            # Admin page: verify the two separate buttons are completely absent.
            uc, ctx = self.bidi.new_context(origin, admin_token)
            try:
                dom = json.loads(self.bidi.eval(ctx, """JSON.stringify({
                    enrollCount: document.querySelectorAll('#meshWgEnroll').length,
                    readinessCount: document.querySelectorAll('#meshWgReadiness').length,
                    oldLabels: Array.from(document.querySelectorAll('button')).map(b => b.textContent || '')
                        .filter(t => t.includes('فعال‌سازی گروهی مجوز') || t.includes('بررسی آمادگی ساخت مش')),
                    applyText: document.querySelector('#meshRoutedApply')?.textContent,
                    applyHidden: document.querySelector('#meshRoutedApply')?.hidden,
                    removeText: document.querySelector('#meshRemove')?.textContent,
                })"""))
                self.assertEqual(dom['enrollCount'], 0)
                self.assertEqual(dom['readinessCount'], 0)
                self.assertEqual(dom['oldLabels'], [])
                self.assertEqual(dom['applyText'], 'ساخت/اعمال Mesh')
                self.assertFalse(dom['applyHidden'])
                self.assertEqual(dom['removeText'], 'حذف Mesh')

                # Install a browser-side fetch recorder to inspect exact API flow & replay payloads.
                self.bidi.eval(ctx, """(() => {
                    window.__meshCalls = [];
                    const orig = window.fetch.bind(window);
                    window.fetch = async (input, init) => {
                        const url = typeof input === 'string' ? input : input.url;
                        const path = new URL(url, location.origin).pathname;
                        const body = init && typeof init.body === 'string' ? init.body : '';
                        const res = await orig(input, init);
                        if (path.startsWith('/api/v1/mesh/wg-consent-') || path === '/api/v1/mesh/routed-apply') {
                            window.__meshCalls.push({ path, body, status: res.status });
                        }
                        return res;
                    };
                })()""")

                # 1. Cancel BEFORE confirmation -> zero writes, zero Apply, per-node list visible.
                self.bidi.click(ctx, '#meshRoutedApply')
                self.bidi.wait_until(ctx, "document.querySelector('#meshWgConsent')?.textContent?.includes('edge') && !document.querySelector('#meshWgConfirm')?.hidden", desc='review shown')
                self.assertFalse((root / 'core').exists())
                self.assertFalse((root / 'edge').exists())
                self.assertEqual(job.status()['state'], 'idle')
                self.bidi.click(ctx, '#meshWgCancel')
                self.bidi.wait_until(ctx, "!document.querySelector('#meshRoutedApply').disabled", desc='apply re-enabled after cancel')
                cancel_state = json.loads(self.bidi.eval(ctx, """JSON.stringify({
                    summary: document.querySelector('#meshWgConsent p')?.textContent || '',
                    items: Array.from(document.querySelectorAll('#meshWgConsent li')).map(li => li.textContent || ''),
                    calls: window.__meshCalls.map(c => c.path),
                })"""))
                self.assertIn('لغو شد', cancel_state['summary'])
                self.assertEqual(len(cancel_state['items']), 2)
                self.assertEqual(cancel_state['calls'], [
                    '/api/v1/mesh/wg-consent-identities',
                    '/api/v1/mesh/wg-consent-review',
                    '/api/v1/mesh/wg-consent-cancel',
                ])
                self.assertFalse((root / 'core').exists())
                self.assertFalse((root / 'edge').exists())
                self.assertEqual(job.status()['state'], 'idle')

                # 2. Readiness failure AFTER automatic permission enable -> stops BEFORE Apply, marks failing node.
                self.bidi.eval(ctx, 'window.__meshCalls = []')
                with patch.object(panel, 'routed_mesh_wireguard_preflight',
                                  side_effect=ValueError('edge — مسیر همتا مستقیماً از رابط و مبدأ تونل پایه عبور نمی‌کند.')):
                    self.bidi.click(ctx, '#meshRoutedApply')
                    self.bidi.wait_until(ctx, "!document.querySelector('#meshWgConfirm')?.hidden", desc='confirm ready for escape test')
                    self.bidi.click(ctx, '#meshWgConfirm')
                    self.bidi.wait_until(ctx, "!document.querySelector('#meshRoutedApply').disabled && document.querySelector('#meshWgConsent p')?.textContent?.includes('پیش از Apply متوقف شد')", desc='readiness failure reported')
                fail_state = json.loads(self.bidi.eval(ctx, """JSON.stringify({
                    summary: document.querySelector('#meshWgConsent p')?.textContent || '',
                    edgeItem: document.querySelector('#meshWgConsent li[data-node-id="edge"]')?.textContent || '',
                    itemsCount: document.querySelectorAll('#meshWgConsent li').length,
                    calls: window.__meshCalls.map(c => [c.path, c.status]),
                })"""))
                self.assertIn('edge', fail_state['summary'])
                self.assertIn('ناموفق در بررسی آمادگی', fail_state['edgeItem'])
                self.assertEqual(fail_state['itemsCount'], 2)
                self.assertEqual(fail_state['calls'], [
                    ['/api/v1/mesh/wg-consent-identities', 200],
                    ['/api/v1/mesh/wg-consent-review', 200],
                    ['/api/v1/mesh/wg-consent-enable', 200],
                    ['/api/v1/mesh/wg-consent-ready', 409],
                ])
                self.assertEqual(job.status()['state'], 'idle')
                self.assertNotIn('create ', (root / 'events').read_text())

                # 3. Full happy path from scratch: ONLY 1 build click + 1 informed confirmation!
                (root / 'case').write_text('ok')
                (root / 'core').unlink()
                (root / 'edge').unlink()
                (root / 'events').write_text('')
                self.bidi.eval(ctx, 'window.__meshCalls = []')
                self.bidi.click(ctx, '#meshRoutedApply')
                self.bidi.wait_until(ctx, "!document.querySelector('#meshWgConfirm')?.hidden && document.querySelector('#meshWgConsent li[data-node-id=\"edge\"]')", desc='fresh review ready')
                self.assertFalse((root / 'core').exists())
                self.assertFalse((root / 'edge').exists())
                self.assertEqual(job.status()['state'], 'idle')
                # Single informed confirmation triggers automatic enable -> automatic ready -> automatic apply!
                self.bidi.click(ctx, '#meshWgConfirm')
                self.bidi.wait_until(ctx, "document.querySelector('#meshRoutedPlanResult')?.textContent?.includes('تأیید نهایی موفق بود')", timeout=15.0, desc='unified apply completed')
                self.assertTrue((root / 'core').exists() and (root / 'edge').exists())
                self.assertEqual(job.status()['result']['backend'], 'wireguard-static')
                happy_calls = json.loads(self.bidi.eval(ctx, 'JSON.stringify(window.__meshCalls)'))
                self.assertEqual(
                    [(c['path'], c['status']) for c in happy_calls],
                    [
                        ('/api/v1/mesh/wg-consent-identities', 200),
                        ('/api/v1/mesh/wg-consent-review', 200),
                        ('/api/v1/mesh/wg-consent-enable', 200),
                        ('/api/v1/mesh/wg-consent-ready', 200),
                        ('/api/v1/mesh/routed-apply', 202),
                    ],
                )

                # 4. Replay of enable, ready (continue_ticket), and routed-apply MUST all return 409 and never re-apply!
                job_id_before_replay = job.status()['id']
                events_before_replay = (root / 'events').read_text()
                replay_statuses = json.loads(self.bidi.eval(ctx, """(async () => {
                    const out = {};
                    for (const target of ['/api/v1/mesh/wg-consent-enable', '/api/v1/mesh/wg-consent-ready', '/api/v1/mesh/routed-apply']) {
                        const rec = window.__meshCalls.find(c => c.path === target);
                        const res = await fetch(target, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: rec.body,
                        });
                        out[target] = res.status;
                    }
                    // Also verify wrong generation on a fresh ready ticket is rejected with 409.
                    const freshReady = await (await fetch('/api/v1/mesh/wg-consent-ready', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: '{}',
                    })).json();
                    const wrongGen = await fetch('/api/v1/mesh/routed-apply', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ ticket: freshReady.ticket, generation: '0'.repeat(64), confirm: true }),
                    });
                    out['wrong_generation'] = wrongGen.status;
                    return JSON.stringify(out);
                })()""", await_promise=True))
                self.assertEqual(replay_statuses, {
                    '/api/v1/mesh/wg-consent-enable': 409,
                    '/api/v1/mesh/wg-consent-ready': 409,
                    '/api/v1/mesh/routed-apply': 409,
                    'wrong_generation': 409,
                })
                # Only read-only bound probes from freshReady may occur; zero Apply writes or new job.
                self.assertEqual(job.status()['id'], job_id_before_replay)
                new_events = (root / 'events').read_text()[len(events_before_replay):].splitlines()
                self.assertLessEqual(set(new_events), {'bound local', 'bound edge'})

                # 5. All nodes already enabled -> clicking Build auto-runs identities, review, ready, then asks 1 confirm.
                self.bidi.eval(ctx, 'window.__meshCalls = []')
                self.bidi.click(ctx, '#meshRoutedApply')
                self.bidi.wait_until(ctx, "!document.querySelector('#meshWgConfirm')?.hidden && document.querySelector('#meshWgConsent p')?.textContent?.includes('تأیید شد')", desc='all-enabled ready confirmation shown')
                self.bidi.click(ctx, '#meshWgCancel')
                self.bidi.wait_until(ctx, "!document.querySelector('#meshRoutedApply').disabled", desc='all-enabled cancel finished')
                all_enabled_calls = json.loads(self.bidi.eval(ctx, 'JSON.stringify(window.__meshCalls.map(c => [c.path, c.status]))'))
                self.assertEqual(all_enabled_calls, [
                    ['/api/v1/mesh/wg-consent-identities', 200],
                    ['/api/v1/mesh/wg-consent-review', 200],
                    ['/api/v1/mesh/wg-consent-ready', 200],
                    ['/api/v1/mesh/wg-consent-cancel', 200],
                ])
                self.assertEqual(job.status()['id'], job_id_before_replay)
            finally:
                self.bidi.close_context(uc)

    def test_existing_system_trust_skips_inputs_and_reaches_single_confirmation(self):
        with enrollment_mod.setup() as f:
            f.servers[1]['proxy_server_id'] = 'alpha'
            known = {alias.split('@')[1]: key for alias, key in f.trusted.items()}
            f.trusted.clear()
            origin = f'https://127.0.0.1:{f.port}'
            uc, ctx = self.bidi.new_context(origin, f.admin)
            try:
                def trusted_only(path, wanted):
                    return {k: v for k, v in known.items() if k.encode() in wanted}
                with patch.object(enroll, '_system_host_keys', side_effect=trusted_only), \
                     patch.object(identity, 'probe', side_effect=AssertionError('no discovery')) as probe:
                    self.bidi.click(ctx, '#meshRoutedApply')
                    self.bidi.wait_until(ctx, "document.querySelector('#meshWgConfirm')?.closest('.mesh-routed-actions')?.hidden === false && document.querySelector('#meshWgConfirm')?.textContent?.includes('ساخت/اعمال') && !document.querySelector('#meshWgConfirm')?.hidden && document.querySelectorAll('#meshWgConsent input').length === 0", desc='one confirmation without fingerprint inputs')
                    self.assertFalse(f.writes)
                    probe.assert_not_called()
                    self.bidi.click(ctx, '#meshWgCancel')
                    self.bidi.wait_until(ctx, "!document.querySelector('#meshRoutedApply').disabled", desc='no changes on cancel')
                    self.assertFalse(f.writes)
            finally:
                self.bidi.close_context(uc)

    def test_active_delete_updates_receipt_map_and_other_open_tab(self):
        def snapshot(p,nodes,scope):
            return {n.name:{'rmesh-wg-route-address':{}} for n in nodes}
        def node_action(p,node,plan,action):
            return {'state':'ready','boot':False} if action=='inspect' else {'state':'removed'}

        # Keep the background read queued so the immediate update can only
        # come from the authoritative mutation receipt and its live event.
        def no_refresh(force=False):
            return {'state':'completed'}

        with enrollment_mod.setup() as f, \
             patch.object(actions,'snapshot',side_effect=snapshot), \
             patch.object(actions,'node_action',side_effect=node_action), \
             patch.object(panel,'request_mesh_status_refresh',side_effect=no_refresh):
            origin=f'https://127.0.0.1:{f.port}'
            active=panel.cache_shared_mesh_status(dict(installed=True,state='verified',applied=True,
                nodes=[dict(id='local',mesh_ip='10.252.0.1',active=True,configured=True)],
                links=[],link_count=1,active_link_count=1))
            a,creator=self.bidi.new_context(origin,f.admin)
            b,observer=self.bidi.new_context(origin,panel._new_session('admin','admin'))
            try:
                status="document.querySelector('#meshRoutedPlanResult')?.textContent"
                consent="document.querySelector('#meshWgConsent')"
                for ctx in (creator,observer):
                    self.bidi.wait_until(ctx,f"{status}?.includes('10.252.0.1')",desc='existing Mesh loaded')
                    self.bidi.click(ctx,'#meshRemove')
                    self.bidi.eval(ctx,"document.querySelector('#meshRemoveScope').value='active'")
                    self.bidi.click(ctx,'#meshWgConfirm')
                    self.bidi.wait_until(ctx,
                        "document.querySelector('#meshWgConfirm')?.textContent?.includes('حذف مش فعال') && !document.querySelector('#meshWgConfirm').hidden",
                        desc='active preview')
                self.bidi.eval(observer, """(() => {
                    const fetchReal=window.fetch.bind(window);
                    window.fetch=(input,init)=>String(input).endsWith('/wg-consent-remove')
                      ? Promise.resolve(new Response(JSON.stringify({error:'عملیات Mesh در حال اجرا است. پس از پایان دوباره بررسی کنید.'}),
                          {status:409,headers:{'Content-Type':'application/json'}})) : fetchReal(input,init);
                })()""")
                self.bidi.click(observer,'#meshWgConfirm')
                self.bidi.wait_until(observer,f"{consent}?.textContent?.includes('عملیات Mesh در حال اجرا است')",
                                     desc='earlier failure remains visible before deletion')
                self.bidi.click(creator,'#meshWgConfirm')
                self.bidi.wait_until(creator,
                    f"{consent}?.textContent?.includes('مش فعال WireGuard حذف شد') && document.querySelector('#meshWgConfirm')?.textContent?.includes('بازگرداندن')",
                    desc='removal receipt and undo')
                for ctx in (creator,observer):
                    self.bidi.wait_until(ctx,f"{status}?.includes('مش فعال WireGuard حذف شد') && !{status}?.includes('10.252.0.1')",
                                        desc='new map status without manual reload')
                self.bidi.wait_until(observer,f"{consent}?.hidden",desc='obsolete busy error removed')
                old={'status':active,'stale':False,'refreshing':False,'updated_at':42,'age_seconds':0,'last_error':None}
                self.bidi.eval(creator, """(() => {
                    const fetchReal=window.fetch.bind(window);
                    window.fetch=(input,init)=>String(input).endsWith('/routed-status') && init?.method!=='POST'
                      ? (window.__oldMeshSnapshotSeen = true, window.fetch = fetchReal, Promise.resolve(new Response(JSON.stringify("""+json.dumps(old)+"""),
                        {headers:{'Content-Type':'application/json'}}))) : fetchReal(input,init);
                })()""")
                self.bidi.wait_until(creator,'window.__oldMeshSnapshotSeen',desc='delayed old snapshot processed')
                self.assertNotIn('10.252.0.1',self.bidi.eval(creator,status))
                # A following verified live read replaces the transitional receipt in the map.
                panel.cache_shared_mesh_status({**panel.empty_routed_mesh_status({}),'state':'absent'})
                for ctx in (creator,observer):
                    self.bidi.wait_until(ctx,f"{status}?.includes('مش ساخته نشده است')",desc='verified absent result')
            finally:
                self.bidi.close_context(b)
                self.bidi.close_context(a)

    def test_identity_bootstrap_faults_mid_cancel_and_safe_delete_preserved(self):
        with enrollment_mod.setup() as f:
            origin = f'https://127.0.0.1:{f.port}'
            uc, ctx = self.bidi.new_context(origin, f.admin)
            try:
                # 1. Unknown nodes without pins + pinned jump hop -> independent SHA256 only, TOFU off.
                f.trusted.clear()
                f.servers[1]['proxy_server_id'] = 'alpha'
                hosts = {row['host']: enrollment_mod.host_blob() for row in f.servers}
                commands = []

                def probe(argv):
                    commands.append(argv)
                    host = argv[-1].split()[-1]
                    return host + ' ssh-ed25519 ' + hosts[host] + '\n'

                def append(req, timeout):
                    self.assertEqual(req['op'], 'mesh-trust-add')
                    for alias, (encoded, fp) in req['entries'].items():
                        identity.verified(alias, encoded, fp)
                        f.trusted[alias] = encoded
                    return {'ok': True}

                @contextlib.contextmanager
                def fake_sealed_host(node):
                    yield '/fixture/sealed/' + node.name

                seal_ctx = contextlib.nullcontext() if hasattr(os, 'memfd_create') else patch.object(enroll, '_sealed_host', fake_sealed_host)
                with seal_ctx, patch.object(identity, 'probe', side_effect=probe), \
                     patch.object(panel, 'privileged', side_effect=append):
                    self.bidi.click(ctx, '#meshRoutedApply')
                    self.bidi.wait_until(ctx, "document.querySelector('#meshWgConsent li button')", desc='manage identities link')
                    self.assertEqual(self.bidi.eval(ctx, "document.querySelectorAll('#meshWgConsent input').length"), 0)
                    self.assertIn('از طریق alpha', self.bidi.eval(ctx, "document.querySelector('#meshWgConsent').textContent"))
                    self.bidi.click(ctx, '#meshWgConsent li button')
                    self.bidi.wait_until(ctx, "document.querySelector('#serverMeshTrust').open", desc='trust UI in servers')
                    def import_file(data):
                        self.bidi.eval(ctx, f"""(() => {{
                            const dt = new DataTransfer();
                            dt.items.add(new File([{json.dumps(data)}], 'known_hosts', {{type: 'text/plain'}}));
                            const input = document.querySelector('#serverMeshTrustFile');
                            input.files = dt.files;
                            input.dispatchEvent(new Event('change'));
                        }})()""")
                        self.bidi.click(ctx, '#serverMeshTrustReview')
                        self.bidi.wait_until(ctx, "document.querySelector('#serverMeshTrustCommit').hidden === false", desc='one bulk approval')
                        self.bidi.click(ctx, '#serverMeshTrustCommit')
                    import_file(''.join(f'{ip} ssh-ed25519 {enrollment_mod.host_blob()}\n' for ip in hosts))
                    self.bidi.wait_until(ctx, "document.querySelector('#serverMeshTrustStatus').textContent.includes('جایگزین نمی‌شود')", desc='wrong key rejected')
                    self.assertFalse(f.trusted or f.writes)
                    import_file(''.join(f'{ip} ssh-ed25519 {key}\n' for ip, key in hosts.items()))
                    self.bidi.wait_until(ctx, "document.querySelector('#serverMeshTrustStatus').textContent.includes('3 هویت ثبت شد')", desc='bulk registration complete')
                    self.bidi.click(ctx, '[data-page="mesh"]')
                    self.bidi.click(ctx, '#meshRoutedApply')
                    self.bidi.wait_until(ctx, "document.querySelector('#meshWgConsent')?.textContent?.includes('برای فعال‌سازی')", desc='clean build review after import')
                    self.assertEqual(len(f.trusted), 3)
                    self.assertTrue(any('StrictHostKeyChecking=yes' in cmd for cmd in commands))
                    self.bidi.click(ctx, '#meshWgCancel')
                    self.bidi.wait_until(ctx, "!document.querySelector('#meshRoutedApply').disabled", desc='cancel after trust')
                    self.assertFalse(f.writes)

                # 2. Incompatible node stops in review before confirm/enable/Apply.
                f.fault = 'version'
                self.bidi.click(ctx, '#meshRoutedApply')
                self.bidi.wait_until(ctx, "!document.querySelector('#meshRoutedApply').disabled && document.querySelector('#meshWgConsent')?.textContent?.includes('سازگار نیست')", desc='incompatible shown')
                self.assertTrue(self.bidi.eval(ctx, "document.querySelector('#meshWgConfirm').hidden"))
                self.assertFalse(f.writes)

                # 3. Mid-enable cancel stops before next node and never runs ready/Apply.
                f.fault = 'wait'
                self.bidi.eval(ctx, """(() => {
                    window.__cancelStatus = 0;
                    const orig = window.fetch.bind(window);
                    window.fetch = async (input, init) => {
                        const url = typeof input === 'string' ? input : input.url;
                        const path = new URL(url, location.origin).pathname;
                        const res = await orig(input, init);
                        if (path === '/api/v1/mesh/wg-consent-cancel') window.__cancelStatus = res.status;
                        return res;
                    };
                })()""")
                self.bidi.click(ctx, '#meshRoutedApply')
                self.bidi.wait_until(ctx, "!document.querySelector('#meshWgConfirm').hidden", desc='ready for wait test')
                self.bidi.click(ctx, '#meshWgConfirm')
                try:
                    self.assertTrue(f.blocked.wait(5))
                    self.bidi.click(ctx, '#meshWgCancel')
                    self.bidi.wait_until(ctx, "window.__cancelStatus === 200", desc='cancel HTTP 200 received')
                finally:
                    f.release.set()
                self.bidi.wait_until(ctx, "!document.querySelector('#meshRoutedApply').disabled && document.querySelector('#meshWgConsent p')?.textContent?.includes('لغو شد')", desc='mid-enable cancel shown')
                self.assertEqual(f.writes, ['alpha'])

                # 4. Timeout during enable stops before ready/Apply and reports uncertain node.
                f.fault = 'timeout'
                self.bidi.click(ctx, '#meshRoutedApply')
                self.bidi.wait_until(ctx, "!document.querySelector('#meshWgConfirm').hidden", desc='ready for timeout test')
                self.bidi.click(ctx, '#meshWgConfirm')
                self.bidi.wait_until(ctx, "!document.querySelector('#meshRoutedApply').disabled && document.querySelector('#meshWgConsent p')?.textContent?.includes('متوقف شد')", desc='timeout interruption shown')
                self.assertIn('قطعی نبود', self.bidi.eval(ctx, "document.querySelectorAll('#meshWgConsent li')[1].textContent"))
                self.assertEqual(f.writes, ['alpha', 'bravo'])

                # 5. epsilon.08 safe delete (#meshRemove) works untouched.
                f.fault = ''
                operations = []
                def snapshot(p, nodes, scope):
                    return {n.name: {'rmesh-test': {'kind': scope}} for n in nodes}
                def call_del(p, node, plan, action):
                    if action == 'inspect':
                        return {'state': 'ready', 'boot': False}
                    operations.append((node.name, action))
                    return {'state': 'removed' if action == 'remove' else 'restored'}
                with patch.object(actions, 'snapshot', side_effect=snapshot), \
                     patch.object(actions, 'node_action', side_effect=call_del):
                    self.bidi.click(ctx, '#meshRemove')
                    self.bidi.wait_until(ctx, "Boolean(document.querySelector('#meshRemoveScope'))", desc='delete scope picker')
                    self.bidi.click(ctx, '#meshWgConfirm')
                    self.bidi.wait_until(ctx, "document.querySelector('#meshWgConfirm')?.textContent?.includes('پاک‌سازی')", desc='delete preview')
                    self.bidi.click(ctx, '#meshWgConfirm')
                    self.bidi.wait_until(ctx, "document.querySelector('#meshWgConfirm')?.textContent?.includes('بازگرداندن')", desc='undo ready')
                    self.bidi.click(ctx, '#meshWgConfirm')
                    self.bidi.wait_until(ctx, "document.querySelector('#meshWgConsent')?.textContent?.includes('بازگردانی تأیید شد')", desc='restore confirmed')
                    self.assertEqual(len(operations), 8)
            finally:
                self.bidi.close_context(uc)


if __name__ == '__main__':
    unittest.main(verbosity=2)
