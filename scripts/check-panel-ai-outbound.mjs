import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSync} from 'esbuild';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:https';

const web=new URL('../web/',import.meta.url);
const chrome=process.env.AVA_CHROME_BIN;
const exec=promisify(execFile);
test('Outbound grants and source selection are explicit in panel settings', {skip:!chrome,timeout:30000},async()=>{
 const folder=mkdtempSync('/tmp/ava-outbound-ui-');
 let server;
 try{
  const key=join(folder,'key.pem'), cert=join(folder,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout',key,'-out',cert],{stdio:'ignore'});
  const bundled=buildSync({entryPoints:[fileURLToPath(new URL('src/panel/ai-tokens.ts',web))],
    bundle:true,format:'esm',write:false}).outputFiles[0].text;
  const markup=readFileSync(new URL('index.html',web),'utf8').replace(/<script type="module"[^>]*><\/script>/g,'');
  const code=`
  import {createAiTokens} from '/mod.js';
  const done=document.createElement('output');done.id='test-result';document.body.append(done);
  const host=document.querySelector('[data-ai="issue"]').closest('.card');
  const el=key=>host.querySelector('[data-ai="'+key+'"]');
  const input=value=>host.querySelector('input[value="'+value+'"]');
  const wait=()=>new Promise(r=>setTimeout(r,25));
  const assert=(v,e)=>{if(!v)throw Error(e);};
  let submitted;
  globalThis.fetch=async(url,opts)=>{
   if(opts.method==='POST'){submitted=JSON.parse(opts.body);return {ok:true,json:async()=>({token:'synthetic'})};}
   return {ok:true,json:async()=>url.endsWith('/tokens')
    ? {items:[],nodes:['local','test-a'],execute:['xray.outbound.set','xray.outbound.delete','xray.outbound.import'],outbound_refs:['approved','other']}
    : {items:[]}};
  };
  try{
   createAiTokens(host,()=>true).onPage();await wait();
   assert(el('outbound-group').hidden,'sources visible by default');
   assert(!input('xray.outbound.set').checked&&!input('xray.outbound.delete').checked,'permissions checked by default');
   input('xray.outbound.set').click();
   assert(!el('outbound-group').hidden&&!input('approved').checked,'set did not reveal unselected sources');
   el('issue').querySelector('input[name=label]').value='fixture';
   input('test-a').click();
   const submit=()=>el('issue').dispatchEvent(new Event('submit',{cancelable:true}));
   submit();await wait();assert(!submitted,'accepted without Core');
   input('local').click();
   submit();await wait();assert(!submitted,'accepted without an approved source');
   input('approved').click();submit();await wait();
   assert(submitted?.outbound_refs?.join() === 'approved'&&submitted?.execute?.join()==='xray.outbound.set','wrong issued scopes');
   submitted=undefined;input('xray.outbound.set').click();input('xray.outbound.delete').click();
   submit();await wait();
   assert(el('outbound-group').hidden&&!('outbound_refs' in submitted)&&submitted.execute.join()==='xray.outbound.delete',
    'delete is not independently scoped');
   submitted=undefined;input('xray.outbound.delete').click();input('xray.outbound.import').click();
   assert(!el('outbound-import-group').hidden&&el('outbound-group').hidden,'import destinations not isolated');
   submit();await wait();assert(!submitted,'import accepted without destinations');
   el('outbound-targets').value='fresh.example:443, another.example:8443';
   submit();await wait();
   assert(submitted?.execute.join()==='xray.outbound.import'&&submitted.outbound_targets.join()==='fresh.example:443,another.example:8443'
     &&!('outbound_refs' in submitted),'wrong import grant or destinations');
   done.textContent='PASS';
  }catch(e){done.textContent=e.message;}
  `;
  server=createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
   const js=req.url==='/mod.js';
   res.writeHead(200,{'Content-Type':js?'text/javascript':'text/html'});
   res.end(js?bundled:markup.replace('</body>','<script type="module">'+code+'</script></body>'));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const result=await exec(chrome,['--headless=new','--no-sandbox','--ignore-certificate-errors',
   '--user-data-dir='+join(folder,'browser'),'--virtual-time-budget=1500','--dump-dom',
   'https://127.0.0.1:'+server.address().port+'/#settings'],{maxBuffer:6_000_000,timeout:20000});
  assert.equal(result.stdout.match(/<output id="test-result">([^<]*)<\/output>/)?.[1],'PASS');
 }finally{
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  rmSync(folder,{force:true,recursive:true});
 }
});
