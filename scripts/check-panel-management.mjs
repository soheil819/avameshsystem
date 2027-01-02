import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';

const fromRoot = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const html = fromRoot('web/index.html');
const { outputFiles } = await build({ entryPoints: ['web/src/panel/proxy-features.ts'], bundle: true, write: false, format: 'esm' });
const { proxyServicePresentation } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

function page(name) {
  return html.match(new RegExp('<section data-page-view="' + name + '"[^>]*>(.*?)</section>', 's'))?.[1] || '';
}
function includesBefore(text, first, second) {
  assert.ok(text.includes(first) && text.includes(second) && text.indexOf(first) < text.indexOf(second), first + ' must precede ' + second);
}

test('management lists precede creation forms and forwarding server still belongs to the form', () => {
  includesBefore(page('servers'), 'id="serverRows"', 'id="serverForm"');
  includesBefore(page('accounts'), 'id="accountRows"', 'id="accountForm"');
  includesBefore(page('proxy-lines'), 'id="proxyLineRows"', 'id="proxyLineForm"');
  includesBefore(page('proxy-lines'), 'id="proxyForwardRows"', 'id="proxyForwardForm"');
  assert.match(page('proxy-lines'), /<select name="server_id" id="proxyForwardServer" form="proxyForwardForm">/);
});

test('server panel installation is opt-in and SSH route dropdowns have persistent visual arrows', () => {
  const section = page('servers');
  const box = section.match(/<input name="install"[^>]+>/)?.[0];
  assert.ok(box);
  assert.doesNotMatch(box, /\bchecked\b/);
  assert.match(section, /id="serverRegisterSubmit" type="submit">فقط ثبت سرور/);
  assert.match(html, /\.ssh-select-wrap::after\{[^}]+pointer-events:none/);
  assert.equal((html.match(/<span class="ssh-select-wrap"><select/g) || []).length, 5);
});

test('account identity and normal actions do not share the destructive action column', () => {
  const accountSource = fromRoot('web/src/panel/accounts.ts');
  assert.match(accountSource, /class="account-list-identity".+class="account-list-actions".+class="account-list-revoke"/);
  assert.match(accountSource, /window\.confirm\(panelText\('panel\.revokeAccessFor', \{ user: revoke\.dataset\.revoke/);
});

test('proxy service does not hide a failure as an empty inventory', () => {
  const inactive = { state: 'inactive', ok: true, active: false, result: 'success' };
  const blank = proxyServicePresentation(inactive, { configuredCount: 0 });
  assert.equal(blank.tone, '');
  assert.match(blank.label, /تنظیم نشده/);
  assert.equal(proxyServicePresentation(inactive, { configuredCount: 1 }).label, 'متوقف');
  assert.equal(proxyServicePresentation(inactive).label, 'متوقف');
  assert.equal(proxyServicePresentation({ ...inactive, ok: false }, { configuredCount: 0 }).tone, 'warn');
  assert.equal(proxyServicePresentation(inactive, { configuredCount: 0, inventoryError: true }).tone, 'warn');
  assert.match(proxyServicePresentation({ ...inactive, state: 'failed' }, { configuredCount: 0 }).label, /خطا/);
  assert.match(proxyServicePresentation({ ...inactive, state: 'unreachable' }).label, /ممکن نشد/);
  assert.equal(proxyServicePresentation({ active: true }).tone, 'up');
  assert.match(proxyServicePresentation(null, { pending: true }).label, /دریافت وضعیت/);
});
