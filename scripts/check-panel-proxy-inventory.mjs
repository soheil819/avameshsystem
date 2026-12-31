import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { transform } from 'esbuild';
import { runInNewContext } from 'node:vm';

const src = readFileSync(new URL('../web/src/panel/app.ts', import.meta.url), 'utf8');
// Exercise the exact application dispatcher instead of duplicating its branches.
const dispatch = src.slice(src.indexOf('function renderPageVisuals('), src.indexOf('function stopLiveEvents('));
const renderer = src.slice(src.indexOf('function renderProxyLines('), src.indexOf('function pendingFailureNotice('));
const { code } = await transform(dispatch + '\n' + renderer, { loader: 'ts', target: 'es2020' });

function fixture(role='admin', loaded=true) {
  const elements = Object.fromEntries(['#xrayServiceState','#proxyInventoryNotice','#proxyForwardLine','#proxyForwardServer','#proxyLineSubmit','#proxyForwardSubmit','#proxyLineRows','#proxyForwardServiceState','#proxyForwardRows'].map(key=>[key,{textContent:'',innerHTML:'',className:'',value:'',options:[],dataset:{},hidden:false,disabled:false}]));
  elements['#proxyForwardServer'].value='local';
  elements['#proxyForwardServer'].options=[{value:'local'}];
  const state = {page:'proxy-lines',role,proxyLines:loaded?[{id:'line-fixture',label:'fixture',protocol:'vless',address:'192.0.2.10',port:443,private_ready:true,installed:true,listening:true}]:[],servers:[],proxyForwards:loaded?[{id:'fwd-fixture',server_id:'local',listen_ip:'127.0.0.1',listen_port:4001,target_host:'192.0.2.11',target_port:443,line_id:'line-fixture',network:'tcp',installed:true,listening:true}]:[],xrayStatus:loaded?{active:true,state:'active'}:null,proxyXrayStatus:loaded?{active:true,state:'active'}:null,proxyStatusHost:loaded?'local':undefined,proxyReadOnly:false,proxyStatusError:false};
  const context={state,$:key=>elements[key],panelText:key=>key,panelHtml:key=>key,esc:value=>String(value??''),proxyServicePresentation:(_svc,ctx)=>({tone:ctx?.pending?'':'up',label:ctx?.pending?'loading':'active'})};
  runInNewContext(code+'\nrenderPageVisuals();',context);
  return {state,elements,context};
}

test('Proxy page renders registered lines, forward inventory and selectable line',()=>{
  const {elements}=fixture();
  assert.match(elements['#proxyLineRows'].innerHTML,/line-fixture/);
  assert.match(elements['#proxyForwardRows'].innerHTML,/fwd-fixture/);
  assert.match(elements['#proxyForwardLine'].innerHTML,/value="line-fixture"/);
});

test('Proxy page reports loading and locks writes until inventory is loaded',()=>{
  const {elements}=fixture('admin',false);
  assert.match(elements['#proxyLineRows'].innerHTML,/panel.loadingList/);
  assert.equal(elements['#proxyLineSubmit'].disabled,true);
  assert.equal(elements['#proxyForwardSubmit'].disabled,true);
});

test('Proxy page does not render privileged inventory for a viewer',()=>{
  const {elements}=fixture('viewer');
  assert.equal(elements['#proxyLineRows'].innerHTML,'');
});
