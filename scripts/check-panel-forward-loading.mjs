import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';

const chrome=process.env.AVA_CHROME_BIN;
test('forward rules render after the host responds and old responses never replace selection',{skip:!chrome,timeout:25000},async()=>{
 const folder=mkdtempSync(join(tmpdir(),'ava-forward-fixture-'));
 const module=buildSync({entryPoints:['web/src/panel/forward-feature.ts'],bundle:true,format:'esm',write:false}).outputFiles[0].text;
 const markup=readFileSync('web/index.html','utf8').match(/<section data-page-view="forwards"[\s\S]+?<\/section>/)[0].replace(' hidden>','>');
 const script=`
 import {createForwardFeature} from '/mod.js';
 const result=document.createElement('output'); result.id='check'; document.body.append(result);
 const state={role:'admin',forwards:[],haproxy:null,tunnels:[],servers:[],serverStatus:[],routedMesh:null};
 const requests=[];
 const api=(path,options)=>new Promise((resolve,reject)=>requests.push({
   host:new URL(path,location.href).searchParams.get('server_id'), signal:options.signal,resolve,reject
 }));
 const assert=(cond,message)=>{if(!cond)throw Error(message);};
 let open=true;
 const {loadForwards,stopForwardLoad}=createForwardFeature({
   state,api,isOpen:()=>open,refreshAll:async()=>{throw Error('Global refresh must not be used by host selection');},
   renderProxyLines:()=>{},tunnelType:()=> 'IPIP'
 });
 const select=document.querySelector('#forwardServer');
 select.add(new Option('A','test-a'));select.add(new Option('B','test-b'));
 const choose=host=>{select.value=host;select.dispatchEvent(new Event('change'));};
 const reply=(call,id)=>call.resolve({server_id:call.host,
  items:id?[{id,server_id:call.host,listen_ip:'127.0.0.1',listen_port:10000,backends:[]}]:[],
  service:{active:true,inventory_available:true}});
 const rows=()=>document.querySelector('#forwardRows').textContent;
 const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
 try {
   void loadForwards();
   assert(requests.length===1&&requests[0].host==='local'&&rows().includes('در حال دریافت'),'missing initial load');
   reply(requests[0]);
   await tick();
   assert(rows().includes('ثبت نشده است'),'valid empty inventory stayed loading');
   choose('test-a'); choose('test-b');
   assert(requests[1].signal.aborted&&requests[2].host==='test-b','switch did not supersede first request');
   reply(requests[2],'fresh-b'); await tick();
   reply(requests[1],'stale-a'); await tick();
   assert(rows().includes('fresh-b')&&!rows().includes('stale-a'),'late response overwrote host B');
   document.querySelector('#forwardRefresh').click();
   requests[3].reject(Error('synthetic outage'));await tick();
   assert(rows().includes('در دسترس نیست')&&document.querySelector('#forwardSubmit').disabled,'error looked empty or actionable');
   document.querySelector('#forwardRefresh').click();
   reply(requests[4],'recovered-b');await tick();
   assert(rows().includes('recovered-b')&&!document.querySelector('#forwardSubmit').disabled,'manual retry failed');
   choose('test-a');open=false;stopForwardLoad(true);reply(requests[5],'post-logout');await tick();
   assert(requests[5].signal.aborted&&state.forwards.length===0,'late response replaced cleared dashboard');
   result.textContent='PASS';
 }catch(error){result.textContent=error.message;}
 `;
 const server=createServer((req,res)=>{
   const js=req.url==='/mod.js';
   res.writeHead(200,{'Content-Type':js?'text/javascript':'text/html; charset=utf-8'});
   res.end(js?module:'<!doctype html>'+markup+'<script type="module">'+script+'</script>');
 });
 try{
   await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
   const {stdout}=await promisify(execFile)(chrome,['--headless=new','--no-sandbox','--user-data-dir='+folder,
     '--virtual-time-budget=1200','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:14000});
   assert.equal(stdout.match(/<output id="check">([^<]+)<\/output>/)?.[1],'PASS');
 }finally{server.close();rmSync(folder,{recursive:true,force:true});}
});
