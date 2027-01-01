import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

async function load(path) {
  const { outputFiles } = await build({ entryPoints: [path], bundle: true, write: false, format: 'esm' });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
}

const { wantsNetworkVisual } = await load('web/src/panel/assistant-visual-intent.ts');
const { summarizeTunnelSides, readNetworkVisual } = await load('web/src/panel/assistant-network-visual.ts');

test('network graphics recognize free-form requests without intercepting actions', () => {
  for (const prompt of ['نمودار وضعیت تونل‌ها رو بفرست', 'اینو گرافیکی نشون بده', 'Show a network health chart']) {
    assert.equal(wantsNetworkVisual(prompt), true, prompt);
  }
  for (const prompt of ['تونل رو حذف کن و نمودار وضعیت بده', 'بدون نمودار وضعیت شبکه رو بگو', 'chart bandwidth usage']) {
    assert.equal(wantsNetworkVisual(prompt), false, prompt);
  }
});

test('counts tunnel IDs once and reports a failed end separately from an unmeasured tunnel', () => {
  const { counts, rows } = summarizeTunnelSides([
    { id: 'a', server_id: 'edge', health: { state: 'up', rtt_ms: 20 }, metadata: { transport: 'GRE' } },
    { id: 'a', server_id: 'local', live: { active: false } },
    { id: 'b' },
    { id: 'c', health: { state: 'up' } },
    null,
  ]);
  assert.deepEqual(counts, { up: 1, down: 1, unknown: 1 });
  assert.equal(rows[0].state, 'down');
  assert.equal(rows[0].endpoints.length, 2);
  assert.equal(rows[0].rtt, 20);
  assert.equal(rows[1].state, 'unknown');
});

test('visuals read only local panel APIs and still render a healthy source if the other fails', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push([url, opts.method, opts.credentials]);
    if (url === '/api/v1/tunnels/snapshot') return new Response('unavailable', { status: 503 });
    return Response.json({ stale: true, refreshing: false, updated_at: 1, status: {
      nodes: [], links: [{ id: 'fixture', a: 'local', b: 'edge', active: true }],
    } });
  });
  const result = await readNetworkVisual(new AbortController().signal);
  assert.equal(result.tunnels, null);
  assert.deepEqual(result.mesh.counts, { up: 1, down: 0, unknown: 0 });
  assert.equal(result.meshStale, true);
  assert.deepEqual(requests, [
    ['/api/v1/tunnels/snapshot', 'GET', 'same-origin'],
    ['/api/v1/mesh/routed-status', 'GET', 'same-origin'],
  ]);
});
