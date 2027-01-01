import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const {outputFiles} = await build({stdin:{contents:`export * from './web/src/shared/api';export * from './web/src/panel/server-update';`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const {requestJson, ApiHttpError, ApiNetworkError, createServerUpdates}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
test('gateway failure without JSON retains status and missing-detail signal',async()=>{
 const previous=globalThis.fetch; globalThis.fetch=async()=>new Response('<html>bad gateway</html>',{status:502});
 try { await assert.rejects(requestJson('/fixture'), error=>error instanceof ApiHttpError && error.status===502 && !error.hasDetail && !error.outcomeUnknown); }
 finally {globalThis.fetch=previous;}
});
test('confirmed backend diagnostic preserves explicit uncertain outcome',async()=>{
 const previous=globalThis.fetch; globalThis.fetch=async()=>new Response(JSON.stringify({error:'fixture detail',outcome_unknown:true}),{status:502});
 try { await assert.rejects(requestJson('/fixture'), error=>error instanceof ApiHttpError && error.status===502 && error.hasDetail && error.outcomeUnknown && error.message==='fixture detail'); }
 finally {globalThis.fetch=previous;}
});
test('network rejection stays distinct from a server response',async()=>{
 const previous=globalThis.fetch; globalThis.fetch=async()=>{throw new Error('fixture disconnect')};
 try { await assert.rejects(requestJson('/fixture'), ApiNetworkError); }
 finally {globalThis.fetch=previous;}
});

test('uncertain 502 shows unconfirmed dialog and no immediate retry',async()=>{
 const previous={document:globalThis.document,CSS:globalThis.CSS,setTimeout:globalThis.setTimeout};
 const nodes=new Map();
 const make=()=>({textContent:'',hidden:false,open:false,dataset:{},style:{},classList:{toggle(){},remove(){}},addEventListener(){},showModal(){this.open=true},close(){this.open=false},querySelector(){return null}});
 const button=make();
 globalThis.document={querySelector(selector){if(selector.startsWith('#serverRows'))return button;if(!nodes.has(selector))nodes.set(selector,make());return nodes.get(selector);}};
 globalThis.CSS={escape:String};
 globalThis.setTimeout=(fn)=>{fn();return 0};
 try {
  const state={serverStatus:[{id:'fixture',app_version:'epsilon.33'}],serverUpdateProgress:{}};
  let requests=0;
  const updates=createServerUpdates({state,panelVersion:()=> 'epsilon.34',refreshAll:async()=>{},api:async()=>{requests++;throw new ApiHttpError(502,false,false,'fixture gateway');}});
  await updates.runServerUpdate('fixture',button);
  assert.equal(requests,1);assert.equal(nodes.get('#serverUpdateRetry').hidden,true);
  assert.equal(nodes.get('#serverUpdateDialog').open,true);
  assert.match(nodes.get('#serverUpdateLog').textContent,/fixture gateway/);
  assert.match(nodes.get('#serverUpdateBody').textContent,/epsilon|پیش|before|верси|版本/i);
 } finally {Object.assign(globalThis,previous);}
});
