import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { build } from 'esbuild';
const {outputFiles} = await build({stdin:{contents:`
 export {createTunnelActions} from './web/src/panel/tunnel-actions';
 export {createTunnelSpeedtestTracker,tunnelSpeedtestKey,normalizedSpeedtest} from './web/src/panel/tunnel-speedtest-state';
 export {tunnelSpeedTestText,speedTestEligible} from './web/src/panel/tunnel-presenters';
`,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'node',write:false});
const {createTunnelActions,createTunnelSpeedtestTracker,tunnelSpeedtestKey,normalizedSpeedtest,tunnelSpeedTestText,speedTestEligible} = await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));
const pair = [
 {id:'lab',server_id:'a',metadata:{manager:'BackPack',backpack_carrier:'direct-xdi',tun_name:'bplab',tun_local:'10.0.0.1/30',tun_remote:'10.0.0.2/30'}},
 {id:'lab',server_id:'b',metadata:{manager:'BackPack',backpack_carrier:'direct-xdi',tun_name:'bplab',tun_local:'10.0.0.2/30',tun_remote:'10.0.0.1/30'}},
];

test('BackPack manual result survives row replacement and busy refresh; duplicate tests are suppressed', async () => {
 const previousDocument=globalThis.document, previousElement=globalThis.Element, previousWindow=globalThis.window;
 const tracker=createTunnelSpeedtestTracker();const key=tunnelSpeedtestKey(pair);
 const listeners={}; const node={addEventListener:(type,fn)=>listeners[type]=fn};
 class Button { dataset={tunnelSpeedtest:'lab'}; closest(){return this;} }
 globalThis.Element=Button;
 globalThis.document={querySelector:s=>s==='#tunnelRows'?node:null};
 globalThis.window={alert:()=>assert.fail('manual speedtest should report inline')};
 try {
   let calls=0,resolve,refresh=0;
   const frames=[];
   const api=async (path,options)=>{
     calls++;assert.equal(path,'/api/v1/tunnels/lab/speedtest');
     assert.deepEqual(JSON.parse(options.body),{id:'lab',server_a:'a',server_b:'b'});
     return new Promise(r=>resolve=r);
   };
   createTunnelActions(api,{tunnels:pair},async()=>{},async()=>{refresh++;return Promise.resolve()},tracker,()=>frames.push(tunnelSpeedTestText(pair,tracker.read(key))));
   const pending=listeners.click({target:new Button()});
   assert.equal(tracker.read(key).state,'running');
   assert.notEqual(frames[0],'—');
   // A live inventory refresh renders a different button, but state remains busy.
   await listeners.click({target:new Button()});
   assert.equal(calls,1);
   resolve({state:'complete',a_to_b_mbps:42,b_to_a_mbps:31});
   await pending;
   assert.equal(tracker.read(key).state,'complete');
   assert.match(frames.at(-1),/42\.00.*31\.00 Mbps/);
   assert.equal(refresh,1);
 } finally {
   globalThis.document=previousDocument;globalThis.Element=previousElement;globalThis.window=previousWindow;
 }
});

test('unsupported and transport errors produce durable inline status instead of a dash', () => {
 const tracker=createTunnelSpeedtestTracker(),key=tunnelSpeedtestKey(pair);
 const n=tracker.begin(key);tracker.finish(key,n,{state:'error',error:'sample unavailable'});
 assert.match(tunnelSpeedTestText(pair,tracker.read(key)),/sample unavailable/);
 const n2=tracker.begin(key);tracker.finish(key,n2,normalizedSpeedtest({state:'unsupported'}));
 assert.notEqual(tunnelSpeedTestText(pair,tracker.read(key)),'—');
 assert.equal(normalizedSpeedtest({state:'complete',a_to_b_mbps:'bad',b_to_a_mbps:1}).state,'error');
 tracker.clear();assert.equal(tracker.read(key),undefined);
});

test('result is isolated to current managed pair, including its endpoint configuration', () => {
 const tracker=createTunnelSpeedtestTracker(),key=tunnelSpeedtestKey(pair);
 const n=tracker.begin(key);
 const changed=pair.map(t=>({...t,metadata:{...t.metadata,tun_name:'new-tun'}}));
 assert.notEqual(tunnelSpeedtestKey(changed),key);
 assert.equal(tracker.read(tunnelSpeedtestKey(changed)),undefined);
 assert.equal(speedTestEligible(pair),true);
 assert.equal(speedTestEligible([{id:'lab',metadata:{manager:'BackPack'}}]),false);
 tracker.clear();assert.equal(tracker.finish(key,n,{state:'complete',a_to_b_mbps:1,b_to_a_mbps:1}),false);
});
