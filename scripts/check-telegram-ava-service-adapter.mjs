/** Called inside the HTTPS service fixture; no real Telegram identity or bot token. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import https from 'node:https';
import { build } from 'esbuild';

const [port, cert, admin, viewer] = process.argv.slice(2);
assert.ok(port && cert && admin && viewer, 'Expected HTTPS fixture arguments');
const { outputFiles } = await build({
  entryPoints: ['web/src/telegram/service-adapter.ts'],
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createTelegramServiceAdapter } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64')
);
const ca = await readFile(cert);
const host = 'panel.test:8765';
const api = (session) => (path, opts = {}) => new Promise((resolve, reject) => {
  const request = https.request({
    hostname: '127.0.0.1', servername: 'panel.test', port: Number(port), path, ca,
    method: opts.method || 'GET',
    headers: {
      Host: host, Origin: 'https://' + host, 'Content-Type': 'application/json',
      Cookie: 'tunnelmgr_session=' + session,
    },
  }, (response) => {
    response.setEncoding('utf8');
    let body = '';
    response.on('data', chunk => body += chunk);
    response.on('end', () => {
      try {
        if (response.statusCode !== 200) throw new Error('HTTP ' + response.statusCode);
        assert.ok(!body.includes('never-share'));
        resolve(JSON.parse(body));
      } catch (error) { reject(error); }
    });
  });
  request.setTimeout(4000, () => request.destroy(new Error('Fixture timed out')));
  request.on('error', reject);
  request.end(opts.body);
});
const adminService = createTelegramServiceAdapter(api(admin));
const viewerService = createTelegramServiceAdapter(api(viewer));
assert.equal((await adminService.getCapabilities()).billing, true);
assert.equal((await viewerService.getCapabilities()).billing, false);
assert.equal((await viewerService.getPasarGuardUsers({ offset: 0, sort: 'username', direction: 'asc' })).items[0].username, 'sample');
const mmd = await viewerService.getMmdUsers({ offset: 0 });
assert.equal(mmd.users[0].name, 'sample2');
assert.equal(mmd.stale, true);
assert.equal((await adminService.getBillingQueue('mmd')).requests[0].manual_plan.quota_after_bytes, 456);
assert.equal((await adminService.getBillingQueue('pasarguard')).requests[0].id, 'A'.repeat(32));
await assert.rejects(viewerService.getBillingQueue('mmd'), /HTTP 403/);
console.log('Production UI adapter passed against HTTPS test server for admin and viewer');
