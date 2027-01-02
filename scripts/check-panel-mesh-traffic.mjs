import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

async function bundle(entry) {
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
}

const { meshViewport } = await bundle('web/src/panel/mesh-viewport.ts');
const { renderTrafficDashboard } = await bundle('web/src/panel/traffic-dashboard.ts');

test('Mesh fit contains extreme saved node positions and labels with padding', () => {
  const nodes = [
    { x: 115, y: 125, label: 'Long-left-server-label', host: 'very-long-left-hostname.example.test', meshIp: '' },
    { x: 1405, y: 815, label: 'Right-edge server', host: 'host.example.test', meshIp: '2001:db8:ffff:ffff::1234' },
  ];
  const [x,y,w,h] = meshViewport(1520,940,nodes,1);
  assert.ok(x <= 115 - 9 * nodes[0].host.length - 28);
  assert.ok(x+w >= 1405 + 9 * nodes[1].meshIp.length + 28);
  assert.ok(y <= 125-148);
  assert.ok(y+h >= 940);
  const [zx,zy,zw,zh] = meshViewport(1520,940,nodes,1.2);
  assert.ok(zw<w && zh<h);
  assert.equal(zx+zw/2,x+w/2);
  assert.equal(zy+zh/2,y+h/2);
  assert.deepEqual(meshViewport(1520,940,nodes,Number.NaN), [x,y,w,h]);
});

test('responsive Mesh SVG can shrink below legacy min-width, traffic KPIs reflow evenly', async () => {
  const html = await readFile('web/index.html', 'utf8');
  const css = await readFile('web/assets/visual-theme.css', 'utf8');
  assert.match(html, /\.mesh-view-main \.mesh-canvas svg\{min-width:0;/);
  assert.match(css, /\.traffic-summary\{display:grid;grid-template-columns:repeat\(4,/);
  assert.match(css, /@container traffic-dashboard \(max-width: 860px\)\s*\{\s*\.traffic-summary\s*\{\s*grid-template-columns: repeat\(2,/);
  assert.match(css, /@container traffic-dashboard \(max-width: 430px\)\s*\{\s*\.traffic-summary\s*\{\s*grid-template-columns: minmax/);
});

test('traffic separates missing and zero forward counters, isolates LTR values in RTL', () => {
  const previous = globalThis.document;
  const root = { innerHTML: '', addEventListener() {} };
  globalThis.document = { querySelector: () => root };
  const state = {
    servers: [],
    tunnels: [{ id:'test-tunnel', traffic:{received_bytes:1024, sent_bytes:512} }],
    forwards: [{ id:'test-forward', traffic:{} }],
    serverStatus: [{ resources:{download_bytes_per_sec:3000, upload_bytes_per_sec:900} }],
  };
  try {
    renderTrafficDashboard(state);
    assert.equal((root.innerHTML.match(/class="traffic-summary-card"/g)||[]).length,4);
    assert.match(root.innerHTML, /<bdi dir="ltr" class="traffic-value">1.0 KB<\/bdi>/);
    assert.match(root.innerHTML, /Port Forwardها<\/span><p class="traffic-summary-unavailable">/);
    state.forwards[0].traffic.received_bytes=0;
    renderTrafficDashboard(state);
    assert.match(root.innerHTML, /Port Forwardها<\/span><b><bdi dir="ltr" class="traffic-value">0 B<\/bdi>/);
    assert.match(root.innerHTML, /ارسال <bdi dir="ltr" class="traffic-value">/);
  } finally { globalThis.document=previous; }
});

test('Mesh map labels and generated panel identify routed links as WireGuard', async () => {
  for (const path of ['web/src/panel/app.ts', 'web/assets/panel-app.js']) {
    const panel = await readFile(path, 'utf8');
    assert.match(panel, /WireGuard Mesh/);
    assert.doesNotMatch(panel, /IPsec\/BGP Mesh/);
  }
  const install = await readFile('web/index.html', 'utf8');
  assert.match(install, /value="ipsec-ikev2"/, 'standalone IPsec is still offered');
});
