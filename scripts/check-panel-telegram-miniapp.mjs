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

const topologyMod = await bundle('web/src/telegram/topology.ts');
const fixturesMod = await bundle('web/src/telegram/fixtures.ts');
const panelAccounts = await bundle('web/src/telegram/panel-accounts.ts');

test('Account listing still uses native AvaMesh administration', async () => {
  const expected = [{ name: 'fixture', role: 'admin', totp_enabled: true }];
  const result = await panelAccounts.listPanelAccounts(async (path, options) => {
    assert.equal(path, '/api/v1/admin/accounts');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { action: 'list' });
    return { items: expected };
  });
  assert.deepEqual(result, { available: true, items: expected });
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

test('Telegram Mini App HTML includes Atlas/Neon themes, RTL/LTR, reduced motion, focus-visible, and no bank card editor', () => {
  assert.match(html, /html\[data-layout-theme="atlas"\]/);
  assert.match(html, /html\[dir="ltr"\]/);
  assert.match(html, /:focus-visible/);
  assert.match(html, /@media \(prefers-reduced-motion:reduce\)/);
  assert.match(html, /min-height:44px/);
  assert.match(html, /id="panelAdminsList"/);
  assert.doesNotMatch(html, /id="pgUsersList"/);
  assert.doesNotMatch(html, /id="mmdUsersList"/);
  assert.doesNotMatch(html, /id="billingList"/);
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
