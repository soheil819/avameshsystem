import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';

const fromRoot = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const html = fromRoot('web/index.html');
const css = fromRoot('web/assets/visual-theme.css');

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

const { createServerRenderer } = await bundle('web/src/panel/server-rendering.ts');
const { renderTrafficDashboard } = await bundle('web/src/panel/traffic-dashboard.ts');

test('Servers distinguishes Core from slaves, separates destructive delete, and isolates LTR values', () => {
  const elements = Object.fromEntries(
    ['#serverRows', '#serverForm', '#serverRegistrationCard', '#sharedServerNotice', '#newTunnel']
      .map((key) => [key, { innerHTML: '', hidden: false, textContent: '' }]),
  );
  const prev = globalThis.document;
  globalThis.document = { querySelector: (selector) => elements[selector] || null };
  try {
    const state = {
      role: 'admin',
      sharedMeshView: null,
      servers: [
        { id: 'edge-de1', host: '203.0.113.10', user: 'root', location: 'abroad' },
        { id: 'edge-old', host: '203.0.113.20', user: 'ubuntu', location: 'iran' },
      ],
      serverStatus: [
        { id: 'local', reachable: true, app_version: 'delta.31', services: ['active'] },
        { id: 'edge-de1', reachable: true, app_version: 'delta.31', services: ['active'], tunnels: [{ id: 't1' }] },
        { id: 'edge-old', reachable: false, app_version: 'delta.29', services: ['inactive'], tunnels: [] },
      ],
      tunnels: [{ id: 't1', server_id: 'local' }],
      proxyLines: [],
      panelUpdateStatus: { state: 'idle', update_available: false },
      serverUpdateProgress: {},
    };
    const { renderServers } = createServerRenderer(state, () => 'delta.31');
    renderServers();
    const markup = elements['#serverRows'].innerHTML;

    // Core vs slave distinction
    assert.match(markup, /class="server-row server-row-core"/);
    assert.match(markup, /server-role-badge is-core/);
    assert.match(markup, /class="server-row server-row-slave"/);
    assert.match(markup, /server-role-badge is-slave/);

    // Keep operational actions distinct from deletion; preflight is automatic.
    assert.match(markup, /class="server-actions-main"[\s\S]*data-server-action="test"[\s\S]*data-server-action="install"[\s\S]*data-server-action="edit"[\s\S]*class="server-actions-danger"[\s\S]*data-server-action="delete"/);
    assert.doesNotMatch(markup, /data-server-action="ipsec-preflight"|بررسی IPsec/);

    // Update badge and SSH down state are semantically distinct
    assert.match(markup, /<span class="pill down">دردسترس نیست<\/span>/);
    assert.match(markup, /<span class="pill warn">نیاز به به‌روزرسانی<\/span>/);

    // Technical values isolated with LTR bdi
    assert.match(markup, /<bdi dir="ltr" class="server-host-addr">root@203\.0\.113\.10<\/bdi>/);
    assert.match(markup, /<bdi dir="ltr">delta\.29<\/bdi>/);
  } finally {
    globalThis.document = prev;
  }
});

test('Traffic dashboard includes bar legend and preserves semantic table pill overrides', () => {
  const prev = globalThis.document;
  const root = { innerHTML: '', addEventListener() {} };
  globalThis.document = { querySelector: () => root };
  try {
    renderTrafficDashboard({
      servers: [],
      tunnels: [{ id: 't1', traffic: { received_bytes: 2048, sent_bytes: 1024 } }],
      forwards: [],
      serverStatus: [{ id: 'local', resources: { download_bytes_per_sec: 100, upload_bytes_per_sec: 50 } }],
    });
    assert.match(root.innerHTML, /class="traffic-bar-legend"/);
  } finally {
    globalThis.document = prev;
  }

  // Semantic pill overrides exist inside tables for both Neon and Atlas
  assert.match(css, /\.table-wrap \.pill\.down/);
  assert.match(css, /\.tunnel-table \.pill\.down/);
  assert.match(css, /html\[data-layout-theme="atlas"\] \.table-wrap \.pill\.warn/);
});

test('User directories provide quick search/filter controls and Atlas badge contrast', () => {
  assert.match(html, /id="pasarGuardUsersSearch"[^>]+type="search"/);
  assert.match(html, /id="pasarGuardUsersStatusFilter"/);
  assert.match(html, /id="avaMmdUsersSearch"[^>]+type="search"/);
  assert.match(css, /html\[data-layout-theme="atlas"\] \.ava-user-badge\.is-active/);
  assert.match(css, /html\[data-layout-theme="atlas"\] \.ava-user-badge\.is-expired/);
});

test('Panel CSS supports English LTR, responsive server cards, focus-visible, and reduced motion', () => {
  assert.match(css, /html\[dir="ltr"\] body/);
  assert.match(css, /\.server-table tr\.server-row td\[data-label\]::before/);
  assert.match(css, /:focus-visible\s*\{/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('Pass 2 redesign keeps interactive Earth globe first on Overview, full-stage Mesh studio, and grouped rail nav', () => {
  const overview = html.match(/<section data-page-view="overview"[\s\S]*?<\/section>/)?.[0] || '';
  assert.ok(overview.includes('overview-command-stage'));
  assert.ok(overview.includes('id="overviewGlobeCanvas"'));
  assert.ok(overview.indexOf('id="overviewGlobeCanvas"') < overview.indexOf('id="resourceCards"'), 'Globe must appear before resource cards');

  const mesh = html.match(/<section data-page-view="mesh"[\s\S]*?<\/section>/)?.[0] || '';
  assert.ok(mesh.includes('mesh-studio-header'));
  assert.ok(mesh.includes('mesh-stage-hud'));
  assert.ok(mesh.includes('id="meshGraph"'));
  assert.ok(mesh.includes('id="meshTabMatrix"'));
  assert.ok(mesh.includes('id="meshTabList"'));

  // Grouped navigation preserves all destinations and icon labels
  assert.equal((html.match(/class="nav-group"/g) || []).length, 3);
  assert.match(html, /data-page="overview"[\s\S]*data-i18n="nav\.overview"/);
  assert.match(html, /data-page="mesh"[\s\S]*data-i18n="nav\.mesh"/);
});
