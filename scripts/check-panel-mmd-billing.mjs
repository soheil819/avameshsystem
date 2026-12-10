import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSync} from 'esbuild';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {execFile,execFileSync} from 'node:child_process';
import {createServer} from 'node:https';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const chrome=process.env.AVA_CHROME_BIN;
const exec=promisify(execFile);
const ui=new URL('../web/',import.meta.url);
const bundle=buildSync({entryPoints:[fileURLToPath(new URL('src/panel/ava-mmd-billing.ts',ui))],bundle:true,format:'esm',write:false}).outputFiles[0].text;
test('MMD expiry distinguishes delayed activation from a fixed calendar date',async()=>{
 const {mmdExpiryTarget}=await import('data:text/javascript;base64,'+Buffer.from(bundle).toString('base64'));
 assert.match(mmdExpiryTarget(1_800_000_000_000),/2027-01-15T08:00:00.000Z/);
 assert.equal(mmdExpiryTarget(-172_801_003),'مهلت پس از اولین استفاده: ۲ روز و ۱ ثانیه و ۳ میلی‌ثانیه');
});
test('MMD representative and central billing use independent scopes and verify manual renewal', {skip:!chrome,timeout:30_000},async()=>{
 const folder=mkdtempSync(join(process.platform==='darwin'?'/tmp':tmpdir(),'ava-mmd-ui-'));
 const key=join(folder,'key.pem'),cert=join(folder,'cert.pem');
 let server;
 try{
  execFileSync('openssl',['req','-new','-newkey','rsa:2048','-x509','-nodes','-days','1','-subj','/CN=localhost','-keyout',key,'-out',cert],{stdio:'ignore'});
  const panel=readFileSync(new URL('index.html',ui),'utf8').replace(/<script type="module"[^>]*><\/script>/g,'');
  const fixture=`
    import {createMmdRepresentative,createMmdBilling} from '/mod.js';
    const calls=[];
    const done=document.createElement('output');done.id='synthetic-result';document.body.append(done);
    const byId=id=>document.getElementById(id);
    const check=(v,m)=>{if(!v)throw new Error(m)};
    const req='/api/v1/ava-service/mmd/representative';
    const owner='/api/v1/settings/ava-service/mmd-billing';
    const pending={id:'fixture-1',username:'customer_A',days:2,gb:3,total_toman:0,status:'pending',receipt:false};
    const stored={card:null,holder:null,day:0,gb:0,requests:[pending]};
    const wait=async pick=>{for(let i=0;i<100;i++){const value=pick();if(value)return value;await new Promise(r=>setTimeout(r,10));}throw new Error('test wait expired');};
    const button=(container,label)=>Array.from(container.querySelectorAll('button')).find(b=>b.textContent===label&&!b.disabled);
    globalThis.confirm=()=>true;
    globalThis.fetch=async (path,opts)=>{
     const body=opts.body?JSON.parse(opts.body):null;
     calls.push([path,body]);
     let data={},status=200;
     if(path===req+'/session')status=401;
     else if(path===req+'/login'){
      check(body.username==='fixture_rep'&&body.password==='synthetic'&&body.code==='123456','wrong login payload');
      data={role:'mmd_representative',username:'fixture_rep'};
     }else if(path===req+'/logout')data={ok:true};
     else if(path===req+'/billing'){
      if(body?.action==='settings'){
       check(body.card==='1234567812345678'&&body.holder==='Ava Fixture'&&body.day===0&&body.gb===1200,'bad settings payload');
       data={ok:true};
      }else if(body?.action==='approve'){
       check(body.id===pending.id,'wrong bill');
       Object.assign(pending,{status:'review',manual_plan:{expiry_after_ms:1_800_000_000_000,quota_after_bytes:3221225472}});
       data={status:'review'};
      }else if(body?.action==='confirm_manual'){
       check(body.id===pending.id,'wrong manual confirmation');
       pending.status='approved';data={status:'approved'};
      }else data=stored;
     }else if(path===owner){
      check(!body,'unexpected owner write');
      data={...stored,requests:[{...pending,username:'direct_customer'}]};
     }else throw new Error('unexpected path');
     return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
    };
    (async()=>{
     const rep=createMmdRepresentative();
     rep.start();
     await wait(()=>!byId('avaMmdCredentials').disabled);
     byId('avaMmdRepUsername').value='fixture_rep';
     byId('avaMmdRepPassword').value='synthetic';
     byId('avaMmdRepCode').value='۱۲۳۴۵۶';
     byId('avaMmdLoginForm').requestSubmit();
     const host=byId('avaMmdRepBilling');
     await wait(()=>button(host,'بررسی درخواست'));
     check(!byId('avaMmdRepView').hidden&&byId('loginView').hidden,'portal isolation');
     check(!byId('avaMmdRepPassword').value&&!byId('avaMmdRepCode').value,'credential residue');
     const inputs=host.querySelectorAll('input');
     ['۱۲۳۴-۵۶۷۸-۱۲۳۴-۵۶۷۸','Ava Fixture','۰','۱٬۲۰۰'].forEach((value,i)=>inputs[i].value=value);
     host.querySelector('form').requestSubmit();
     await wait(()=>host.textContent.includes('تعرفه و کارت MMD ذخیره شد'));
     (await wait(()=>button(host,'بررسی درخواست'))).click();
     (await wait(()=>button(host,'تأیید پرداخت و تمدید'))).click();
     (await wait(()=>button(host,'بررسی وضعیت ثبت در MMD'))).click();
     check(host.querySelector('dialog').textContent.includes('2027-01-15'),'exact review target missing');
     check(!button(host,'تأیید پرداخت و تمدید'),'unsafe retry visible');
     (await wait(()=>button(host,'بررسی و ثبت تأیید دستی'))).click();
     await wait(()=>host.textContent.includes('تأیید شد'));
     check(calls.every(([p])=>p.startsWith(req+'/')),'rep attempted ordinary or owner endpoint');
     byId('avaMmdRepLogout').click();
     await wait(()=>byId('avaMmdRepView').hidden);
     check(!host.textContent.includes('customer_A'),'rep data remains after logout');
     const center=byId('avaMmdOwnerBilling');const manager=createMmdBilling(center,'owner');
     manager.open();await wait(()=>center.textContent.includes('direct_customer'));
     check(!center.textContent.includes('customer_A'),'owner unrelated data');
     check(calls.at(-1)[0]===owner,'wrong central scope');
     manager.close();check(!center.textContent.includes('direct_customer'),'owner data still visible');
     done.textContent='PASS';
    })().catch(e=>{done.textContent=e.message;});
  `;
  server=createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
   const js=req.url==='/mod.js';
   res.writeHead(200,{'Content-Type':js?'text/javascript':'text/html'});
   res.end(js?bundle:panel.replace('</body>','<script type="module">'+fixture+'</script></body>'));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const result=await exec(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--ignore-certificate-errors','--user-data-dir='+join(folder,'profile'),'--virtual-time-budget=3000','--dump-dom','https://127.0.0.1:'+server.address().port+'/#mmd-representative'],{maxBuffer:6_000_000,timeout:20_000});
  assert.equal(result.stdout.match(/<output id="synthetic-result">([^<]*)<\/output>/)?.[1],'PASS');
 }finally{
  server?.closeAllConnections();
  await new Promise(resolve=>server?server.close(resolve):resolve());
  rmSync(folder,{recursive:true,force:true});
 }
});
