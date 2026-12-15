import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSync} from 'esbuild';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';

const web=new URL('../web/',import.meta.url);
const chrome=process.env.AVA_CHROME_BIN;
const exec=promisify(execFile);
test('MMD searches before pagination and discards late responses', {skip:!chrome,timeout:30000},async()=>{
 const folder=mkdtempSync('/tmp/ava-mmd-search-');
 const bundled=buildSync({entryPoints:[fileURLToPath(new URL('src/panel/ava-mmd-provider.ts',web))],
   bundle:true,format:'esm',write:false}).outputFiles[0].text;
 const markup=readFileSync(new URL('index.html',web),'utf8').replace(/<script type="module"[^>]*><\/script>/g,'');
 const code=`
 import {createMmdProvider} from '/mod.js';
 const done=document.createElement('output');done.id='test-result';document.body.append(done);
 const id=x=>document.getElementById(x);
 const where=id('avaMmdUsers'), input=id('avaMmdUsersSearch'), note=id('avaMmdUsersStatus');
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const verify=(condition,message)=>{if(!condition)throw Error(message);};
 const type=q=>{input.value=q;input.dispatchEvent(new Event('input'));};
 const item=(id,name)=>({id,name,enabled:true,revoked:false,used_bytes:null,quota_bytes:null,expiry_ms:null});
 const record=[];
 const api=async(p,o)=>{
  const {search,offset}=o?.body?JSON.parse(o.body):{search:'',offset:0};
  record.push([search,offset]);
  if(search)verify(p.endsWith('/users/search')&&o.method==='POST'&&!!o.signal,'search not posted to dedicated endpoint');
  if(search==='delayed')await wait(700);
  if(search==='offline')throw Error('fixture error');
  const users=search==='none'?[]:search==='many'?[item(90+offset,'match-page-'+offset)]
   :[item(99,search||'first-page')];
  return {configured:true,users,total:search==='many'?76:users.length,next_offset:search==='many'&&!offset?75:null};
 };
 const dir=createMmdProvider(api,()=>true,()=>{});
 try{
  id('avaUsersMmd').click();await wait(30);
  verify(where.textContent.includes('first-page'),'initial list missing');
  type('many');await wait(320);
  verify(where.textContent.includes('match-page-0')&&!id('avaMmdNext').disabled,'missing first search page');
  id('avaMmdNext').click();await wait(40);
  verify(where.textContent.includes('match-page-75')&&record.at(-1).join(':')==='many:75','lost search on page change');
  type('delayed');await wait(310);type('beyond first page');await wait(860);
  verify(where.textContent.includes('beyond first page')&&!where.textContent.includes('delayed'),'a stale response overwrote the current search');
  verify(record.at(-1).join(':')==='beyond first page:0','new query did not reset pagination');
  type('none');await wait(320);
  verify(!id('avaMmdUsersFilterEmpty').hidden,'missing empty result');
  type('offline');await wait(320);
  verify(note.textContent==='fixture error'&&id('avaMmdUsersFilterEmpty').hidden,'error shown as empty');
  type('');await wait(320);
  verify(where.textContent.includes('first-page'),'clearing search did not restore list');
  type('delayed');await wait(310);id('avaUsersPasarGuard').click();await wait(750);
  verify(where.children.length===0&&input.value===''&&id('avaMmdDirectory').hidden,'stale results after leaving MMD');
  done.textContent='PASS';
 }catch(e){done.textContent=e.message;}
 `;
 const server=createServer((req,res)=>{
  const js=req.url==='/mod.js';
  res.writeHead(200,{'Content-Type':js?'text/javascript':'text/html'});
  res.end(js?bundled:markup.replace('</body>','<script type="module">'+code+'</script></body>'));
 });
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const result=await exec(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage',
    '--user-data-dir='+join(folder,'profile'),'--virtual-time-budget=5000','--dump-dom',
    'http://127.0.0.1:'+server.address().port+'/#service-users'],{maxBuffer:6_000_000,timeout:20000});
  assert.equal(result.stdout.match(/<output id="test-result">([^<]*)<\/output>/)?.[1],'PASS');
 }finally{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(folder,{force:true,recursive:true});
 }
});
