import { readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { build } from 'esbuild';

const panel = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
const { outputFiles } = await build({
  entryPoints: ['web/src/panel/tunnel-presenters.ts'], write: false,
  bundle: true, format: 'esm', platform: 'node',
});
const { tunnelTrafficCell } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

test('missing traffic is distinct from a measured zero', () => {
  for (const traffic of [undefined, null, {}, { received_bytes: null }, { sent_bytes: NaN }]) {
    assert.match(tunnelTrafficCell(traffic), /بدون نمونهٔ آمار/);
  }
  assert.match(tunnelTrafficCell({ total_bytes: 0 }), /0 B/);
  assert.match(tunnelTrafficCell({ total_bytes: 1024 }), /1\.0 KB/);
  assert.doesNotMatch(tunnelTrafficCell({ total_bytes: 0 }), /بدون نمونهٔ آمار/);
});

test('the tunnel table can be scrolled without a sticky overlay', () => {
  assert.match(panel, /class="table-wrap tunnel-table-wrap" role="region"[^>]+tabindex="0"/);
  assert.match(panel, /\.tunnel-table-wrap\{overflow-x:auto/);
  assert.doesNotMatch(panel, /#tunnelRows[^{}]*\{[^}]*position:sticky/);
});

test('forward rules come before the editor, with one shared server selector', () => {
  const forwards = panel.match(/<section data-page-view="forwards"[\s\S]*?<\/section>/)?.[0];
  assert.ok(forwards);
  const selectorPos = forwards.indexOf('id="forwardServer" form="forwardForm"');
  const listPos = forwards.indexOf('id="forwardRows"');
  const editorPos = forwards.indexOf('id="forwardForm"');
  assert.ok(selectorPos >= 0 && selectorPos < listPos && listPos < editorPos);
  assert.equal((forwards.match(/id="forwardServer"/g) || []).length, 1);
  assert.match(panel, /\.path-option>\.path-type\{[^}]*max-width:100%[^}]*overflow-wrap:anywhere/);
});
