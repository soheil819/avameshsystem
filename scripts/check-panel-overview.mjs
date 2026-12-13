import { readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import test from 'node:test';
import { build } from 'esbuild';
const [{ text }] = (await build({entryPoints:['web/src/panel/overview-resources.ts'], bundle:true, platform:'node', format:'esm', write:false})).outputFiles;
const { overviewServerCounts } = await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'));

test('overview totals count the central panel and deduplicate registered nodes',()=>{
 const servers = [{id:'local'},{id:'remote'},{id:'remote'},{id:'down'}];
 const statuses = [{id:'remote',reachable:true},{id:'local',reachable:true},{id:'down',reachable:false},{id:'deleted',reachable:true}];
 assert.deepEqual(overviewServerCounts(servers,statuses),{total:3,online:2});
});
test('unmeasured overview status is not reported as zero',()=>{
 assert.deepEqual(overviewServerCounts([{id:'remote'}],[{id:'remote'}]),{total:2,online:null});
 assert.deepEqual(overviewServerCounts([{id:'remote'}],[{id:'remote',reachable:false}]),{total:2,online:0});
});
test('route redraw uses bulk snapshot and does not await per-tunnel probes',async()=>{
 const source=await readFile('web/src/panel/app.ts','utf8');
 const refresh=source.slice(source.indexOf('async function refreshAll('),source.indexOf('async function refreshReportButtons('));
 assert.match(refresh,/api<MonitorCursor & \{items:TunnelRecord\[\]\}>\('\/api\/v1\/tunnels\/snapshot'\)/);
 assert.ok(refresh.indexOf('render();')<refresh.indexOf('loadLocalTunnelDetails('));
 assert.doesNotMatch(refresh,/await .*t\.items\.map\(/);
});
