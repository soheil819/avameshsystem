import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, transform } from 'esbuild';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const {outputFiles}=await build({stdin:{contents:`export * from './web/src/panel/server-management';export * from './web/src/panel/server-rendering';export * from './web/src/panel/server-ssh-status';`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const {createServerManagement, createServerRenderer, sshConnectionKey, currentSshCheck, SSH_CHECK_TTL_MS}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const server={id:'fixture',host:'192.0.2.10',user:'root',location:'abroad'};
const other={...server,id:'other',host:'192.0.2.11'};
function fixture(api, refreshAll) {
  const original={document:globalThis.document,Element:globalThis.Element,window:globalThis.window,setTimeout:globalThis.setTimeout};
  const state={role:'admin',servers:[server,other],serverStatus:[{id:'fixture',reachable:false,tunnels:[]},{id:'other',reachable:false,tunnels:[]}],serverSshChecks:new Map(),tunnels:[],proxyLines:[],panelUpdateStatus:null,serverUpdateProgress:{}};
  let click, timer; const alerts=[],dialogs=[];
  const rows={innerHTML:'',addEventListener(type,fn){if(type==='click')click=fn}};
  class Button {dataset={id:'fixture',serverAction:'test'};disabled=false;closest(selector){return selector==='[data-server-action]'?this:null}}
  globalThis.document={querySelector:s=>s==='#serverRows'?rows:null};globalThis.Element=Button;globalThis.window={alert:s=>alerts.push(s)};globalThis.setTimeout=(fn,delay)=>{if(delay===SSH_CHECK_TTL_MS)timer=fn;return 1};
  const {renderServers}=createServerRenderer(state,()=> 'epsilon.31');
  createServerManagement({state,api,refreshAll,renderServers,runPanelUpdate:async()=>{},runServerUpdate:async()=>{},showServerUpdateDialog:d=>dialogs.push(d),openResourceReportDialog:()=>{}});
  renderServers();
  return {state,rows,alerts,dialogs,click:()=>click({target:new Button()}),expire:()=>timer?.(),restore:()=>Object.assign(globalThis,original)};
}
function remoteRow(text,id){return text.split('</tr>').find(s=>s.includes(`class="server-id-name">${id}</bdi>`))??''}
test('manual success paints only the tested SSH badge before the inventory refresh completes',async()=>{
 let resolveProbe,resolveRefresh;const paths=[];
 const f=fixture((path,opts)=>{paths.push([path,opts.method]);return new Promise(r=>resolveProbe=r)},()=>new Promise(r=>resolveRefresh=r));
 try {
  const pending=f.click();
  assert.match(remoteRow(f.rows.innerHTML,'fixture'),/data-server-action="test"[^>]+disabled/);
  await f.click();assert.equal(paths.length,1);
  resolveProbe({ok:true,reachable:true});await Promise.resolve();await Promise.resolve();
  assert.deepEqual(paths,[['/api/v1/servers/fixture/test','POST']]);
  assert.match(remoteRow(f.rows.innerHTML,'fixture'),/title="[^"]+">[^<]+<\/span>/);
  assert.doesNotMatch(remoteRow(f.rows.innerHTML,'fixture'),/is-offline/);
  assert.match(remoteRow(f.rows.innerHTML,'other'),/is-offline/);
  assert.equal(f.state.serverStatus[0].reachable,false);assert.equal(f.dialogs.length,1);
  // A stale inventory render must not replace the independently verified badge.
  createServerRenderer(f.state,()=> 'epsilon.31').renderServers();
  assert.doesNotMatch(remoteRow(f.rows.innerHTML,'fixture'),/is-offline/);
  resolveRefresh();await pending;f.expire();assert.match(remoteRow(f.rows.innerHTML,'fixture'),/is-offline/);
 } finally {f.restore()}
});
test('failed or ambiguous test never claims SSH success',async()=>{
 const f=fixture(async()=>({ok:true}),async()=>{});
 try{await f.click();assert.match(remoteRow(f.rows.innerHTML,'fixture'),/is-offline/);assert.equal(f.dialogs.length,0);assert.equal(f.alerts.length,1)}finally{f.restore()}
});
test('old SSH result expires and cannot survive changing the route or host',()=>{
 const check={connection:sshConnectionKey(server),phase:'verified',checkedAt:100};
 assert.equal(currentSshCheck(check,server,101),check);
 assert.equal(currentSshCheck(check,{...server,proxy_line_id:'changed'},101),undefined);
 assert.equal(currentSshCheck(check,other,101),undefined);
 assert.equal(currentSshCheck(check,server,100+SSH_CHECK_TTL_MS),undefined);
});
test('resource event repaints server cards immediately on meaningful reachability change',async()=>{
 const src=readFileSync(new URL('../web/src/panel/app.ts',import.meta.url),'utf8');
 const {code}=await transform(src.slice(src.indexOf('function applyResourceItems('),src.indexOf('function startResourceEvents(')),{loader:'ts'});
 let renders=0;const state={page:'servers',serverStatus:[{id:'fixture',reachable:false}]};
 const ctx={state,panelVisible:()=>true,renderServers:()=>renders++};
 runInNewContext(code+`\napplyResourceItems([{id:'fixture',reachable:true}]);applyResourceItems([{id:'fixture',reachable:true}]);`,ctx);
 assert.equal(renders,1);assert.equal(state.serverStatus[0].reachable,true);
});
