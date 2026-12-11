import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';

const fromRoot = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const html = fromRoot('web/telegram-miniapp.html');

async function bundle(entry) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
}

const adapterMod = await bundle('web/src/telegram/service-adapter.ts');
const presentersMod = await bundle('web/src/telegram/presenters.ts');
const topologyMod = await bundle('web/src/telegram/topology.ts');
const dataMod = await bundle('web/src/telegram/data.ts');
const fixturesMod = await bundle('web/src/telegram/fixtures.ts');

test('Service adapter fails closed on missing or invalid capabilities', async () => {
  assert.deepEqual(adapterMod.parseCapabilitiesPayload(null), {
    ok: false,
    directory: false,
    billing: false,
    loaded: true,
    error: 'Invalid capabilities response',
  });
  assert.deepEqual(adapterMod.parseCapabilitiesPayload({ ok: false, directory: true, billing: true }), {
    ok: false,
    directory: false,
    billing: false,
    loaded: true,
    error: null,
  });
  assert.deepEqual(adapterMod.parseCapabilitiesPayload({ ok: true, directory: true, billing: false }), {
    ok: true,
    directory: true,
    billing: false,
    loaded: true,
    error: null,
  });

  const failingAdapter = adapterMod.createTelegramServiceAdapter(async () => {
    throw new Error('503 unavailable');
  });
  const caps = await failingAdapter.getCapabilities();
  assert.equal(caps.ok, false);
  assert.equal(caps.directory, false);
  assert.equal(caps.billing, false);
});

test('Service adapter calls confirmed /api/v1/telegram/ava-service routes and payloads', async () => {
  const calls = [];
  const adapter = adapterMod.createTelegramServiceAdapter(async (path, options = {}) => {
    calls.push({ path, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
    if (path.endsWith('/capabilities')) return { ok: true, directory: true, billing: true };
    if (path.includes('/billing/')) return { requests: [] };
    if (path.includes('/mmd/users')) return { configured: true, checked_at: null, sync_problem: null, users: [], next_offset: null };
    return { state: 'connected', items: [], next_offset: null, total: 0 };
  });

  await adapter.getCapabilities();
  await adapter.getPasarGuardUsers({ offset: 0, sort: 'username', direction: 'asc' });
  await adapter.getPasarGuardAdmins({ offset: 0 });
  await adapter.getMmdUsers({ offset: 0 });
  await adapter.getBillingQueue('pasarguard');
  await adapter.getBillingQueue('mmd');
  await adapter.postPasarGuardBilling({ action: 'billing_receipt', id: 'pg-1' });
  await adapter.postPasarGuardBilling({ action: 'billing_accept', id: 'pg-1' });
  await adapter.postPasarGuardBilling({ action: 'billing_reject', id: 'pg-1', reason: 'mismatch' });
  await adapter.postMmdBilling({ action: 'receipt', id: 'mmd-1' });
  await adapter.postMmdBilling({ action: 'approve', id: 'mmd-1' });
  await adapter.postMmdBilling({ action: 'reject', id: 'mmd-1', reason: 'blurry' });
  await adapter.postMmdBilling({ action: 'confirm_manual', id: 'mmd-2' });

  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`),
    [
      'GET /api/v1/telegram/ava-service/capabilities',
      'GET /api/v1/telegram/ava-service/directory/pasarguard/users?offset=0&sort=username&direction=asc',
      'GET /api/v1/telegram/ava-service/directory/pasarguard/admins?offset=0',
      'GET /api/v1/telegram/ava-service/directory/mmd/users?offset=0',
      'GET /api/v1/telegram/ava-service/billing/pasarguard',
      'GET /api/v1/telegram/ava-service/billing/mmd',
      'POST /api/v1/telegram/ava-service/billing/pasarguard',
      'POST /api/v1/telegram/ava-service/billing/pasarguard',
      'POST /api/v1/telegram/ava-service/billing/pasarguard',
      'POST /api/v1/telegram/ava-service/billing/mmd',
      'POST /api/v1/telegram/ava-service/billing/mmd',
      'POST /api/v1/telegram/ava-service/billing/mmd',
      'POST /api/v1/telegram/ava-service/billing/mmd',
    ],
  );
  assert.deepEqual(calls[8].body, { action: 'billing_reject', id: 'pg-1', reason: 'mismatch' });
  assert.deepEqual(calls[12].body, { action: 'confirm_manual', id: 'mmd-2' });
});

test('JPEG receipt validator accepts valid JPEG and rejects non-JPEG data', () => {
  const blob = adapterMod.decodeJpegReceiptBase64(fixturesMod.SYNTHETIC_RECEIPT_JPEG_BASE64);
  assert.equal(blob.type, 'image/jpeg');
  assert.ok(blob.size > 10);
  assert.throws(() => adapterMod.decodeJpegReceiptBase64('not-jpeg'));
  assert.throws(() => adapterMod.decodeJpegReceiptBase64(Buffer.from('PNGDATA').toString('base64')));
});

test('Subscription URL validation and local QR painting stay strict and origin-bound', () => {
  const origin = 'https://panel.example.net:8443';
  const pgPath = '/ava/sub/' + 'A'.repeat(43);
  const mmdPath = '/ava/mmd/sub/' + 'B'.repeat(43);

  assert.equal(presentersMod.safeSubscriptionUrl(pgPath, origin, 'pasarguard'), origin + pgPath);
  assert.equal(presentersMod.safeSubscriptionUrl(mmdPath, origin, 'mmd'), origin + mmdPath);
  assert.equal(presentersMod.safeSubscriptionUrl(mmdPath, origin, 'pasarguard'), null);
  assert.equal(presentersMod.safeSubscriptionUrl('https://evil.example/ava/sub/' + 'A'.repeat(43), origin, 'pasarguard'), null);
  assert.equal(presentersMod.safeSubscriptionUrl('http://panel.example.net:8443' + pgPath, origin, 'pasarguard'), null);

  const calls = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      fillStyle: '',
      fillRect(x, y, w, h) {
        calls.push([this.fillStyle, x, y, w, h]);
      },
    }),
  };
  assert.equal(presentersMod.paintLocalQr(origin + pgPath, canvas), true);
  assert.ok(canvas.width > 100);
  assert.equal(calls[0][0], '#ffffff');
});

test('Topology renders real snapshot data safely without raw HTML injection or fake empty graphs', () => {
  const emptyHtml = topologyMod.renderTopologyMarkup({ servers: [], statuses: [], tunnels: [], resources: [] }, 'en');
  assert.match(emptyHtml, /empty-card/);
  assert.doesNotMatch(emptyHtml, /<svg/);

  const xssSnap = {
    servers: [{ id: 'edge-1', name: '<img src=x onerror=alert(1)>', host: '203.0.113.9' }],
    statuses: [
      { id: 'local', reachable: true },
      { id: 'edge-1', reachable: true },
    ],
    tunnels: [
      { id: 'tun-<script>', server_id: 'local', health: { state: 'up', rtt_ms: 21 } },
      { id: 'tun-<script>', server_id: 'edge-1', health: { state: 'up', rtt_ms: 22 } },
    ],
    resources: [],
  };
  const svgHtml = topologyMod.renderTopologyMarkup(xssSnap, 'fa');
  assert.match(svgHtml, /<svg/);
  assert.doesNotMatch(svgHtml, /<img src=x/);
  assert.doesNotMatch(svgHtml, /<script>/);
  assert.match(svgHtml, /&lt;img src=x/);
});

test('Pending billing badge count fails closed for viewers and disabled capability', () => {
  const billing = {
    pasarguard: { requests: [{ id: '1', status: 'pending' }, { id: '2', status: 'approved' }] },
    mmd: { requests: [{ id: '3', status: 'review' }] },
  };
  assert.equal(dataMod.totalPendingBilling({ role: 'admin', capabilities: { billing: true }, billing }), 2);
  assert.equal(dataMod.totalPendingBilling({ role: 'viewer', capabilities: { billing: true }, billing }), 0);
  assert.equal(dataMod.totalPendingBilling({ role: 'admin', capabilities: { billing: false }, billing }), 0);
});

test('Telegram Mini App HTML includes Atlas/Neon themes, RTL/LTR, reduced motion, focus-visible, and no bank card editor', () => {
  assert.match(html, /html\[data-layout-theme="atlas"\]/);
  assert.match(html, /html\[dir="ltr"\]/);
  assert.match(html, /:focus-visible/);
  assert.match(html, /@media \(prefers-reduced-motion:reduce\)/);
  assert.match(html, /min-height:44px/);
  assert.match(html, /id="panelAdminsList"/);
  assert.match(html, /id="pgUsersList"/);
  assert.match(html, /id="mmdUsersList"/);
  assert.match(html, /id="billingList"/);
  assert.doesNotMatch(html, /billing_card/);
  assert.doesNotMatch(html, /avaMmdProviderForm/);
});

test('Mini App uses the panel SVGs, saved coordinates, and canonical pair counts', () => {
  const snapshot = {
    servers: [], statuses: [], tunnels: [], resources: [],
    topology: {
      nodes: [{ id: 'local', name: 'Core' }, { id: 'test-iran', location: 'iran' },
        { id: 'test-abroad', location: 'abroad' }],
      positions: { local: {x: 367, y: 440}, 'test-iran': {x: 1189, y: 345},
        'test-abroad': {x: 777, y: 768} },
      links: [{ id: 'pair:local:test-iran', a: 'local', b: 'test-iran', count: 4, active_count: 3 }],
    },
  };
  const rendered = topologyMod.renderTopologyMarkup(snapshot, 'en', { selectedId: 'edge:pair:local:test-iran' });
  assert.match(rendered, /translate\(367 440\)/);
  assert.match(rendered, /translate\(1189 345\)/);
  assert.match(rendered, /translate\(777 768\)/);
  for (const kind of ['central', 'iran', 'abroad']) assert.match(rendered, new RegExp('/assets/mesh-' + kind + '\\.svg'));
  assert.match(rendered, /4 links · 3 up/);
  assert.match(rendered, /topo-edge is-partial/);
  assert.match(rendered, /topo-inspector/);
});
