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
test('The authenticated users list is preloaded off-page and retained on navigation', {skip:!chrome,timeout:30000},async()=>{
 const folder=mkdtempSync('/tmp/ava-dir-preload-');
 const bundled=buildSync({entryPoints:[fileURLToPath(new URL('src/panel/pasarguard-directory.ts',web))],
   bundle:true,format:'esm',write:false}).outputFiles[0].text;
 const markup=readFileSync(new URL('index.html',web),'utf8').replace(/<script type="module"[^>]*><\/script>/g,'');
 const code=`
 import {createPasarGuardDirectory} from '/mod.js';
 const done=document.createElement('output');done.id='test-result';document.body.append(done);
 let admin=true, page='overview', calls=0;
 const where=document.querySelector('#pasarGuardUsersList');
 const api=async p=>{
  if(!admin||!p.includes('/directory/users?'))throw new Error('inaccessible directory requested');
  calls++;
  return {state:'connected',items:[{id:1,username:'fixture-user',status:'active'}],total:1,next_offset:null};
 };
 const dir=createPasarGuardDirectory(api,kind=>admin&&(kind==='users'||page==='accounts'),()=>{});
 try{
  dir.loadPasarGuardDirectory('users');
  await new Promise(r=>setTimeout(r,20));
  if(!where.textContent.includes('fixture-user')||calls!==1)throw Error('not preloaded off-page');
  page='service-users';dir.loadPasarGuardDirectory('users');
  if(!where.textContent.includes('fixture-user')||calls!==1)throw Error('navigation refetched or cleared');
  admin=false;dir.clearPasarGuardDirectory();dir.loadPasarGuardDirectory('users');
  if(where.textContent.includes('fixture-user')||calls!==1)throw Error('rows persisted after logout');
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
    '--user-data-dir='+join(folder,'profile'),'--virtual-time-budget=1500','--dump-dom',
    'http://127.0.0.1:'+server.address().port],{maxBuffer:6_000_000,timeout:20000});
  assert.equal(result.stdout.match(/<output id="test-result">([^<]*)<\/output>/)?.[1],'PASS');
 }finally{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(folder,{force:true,recursive:true});
 }
});
