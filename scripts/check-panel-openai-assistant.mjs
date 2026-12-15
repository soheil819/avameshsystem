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
test('Assistant keeps secrets out of chat and requires explicit confirmation', {skip:!chrome,timeout:60000},async()=>{
 const folder=mkdtempSync('/tmp/ava-assistant-ui-');
 let server;
 try{
  const key=join(folder,'key.pem'), cert=join(folder,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-keyout',key,'-out',cert],{stdio:'ignore'});
  const bundled=buildSync({entryPoints:[fileURLToPath(new URL('src/panel/assistant.ts',web))],
    bundle:true,format:'esm',write:false}).outputFiles[0].text;
  const markup=readFileSync(new URL('index.html',web),'utf8').replace(/<script type="module"[^>]*><\/script>/g,'');
  const code=`
  import {createPanelAssistant} from '/mod.js';
  const done=document.createElement('output');done.id='test-result';document.body.append(done);
  const el=key=>document.querySelector('[data-assist="'+key+'"]');
  const wait=(ms=25)=>new Promise(r=>setTimeout(r,ms));
  const assert=(v,e)=>{if(!v)throw Error(e);};
  const calls=[];
  const settings={configured:true,model:'codex/fixture',base_url:'https://router.example/api/v1',api_mode:'responses'};
  const proposal={id:'fixture',operation:'xray.outbound.import',parameters:{id:'demo',target:'fixture.example:443'},expires_at:Math.floor(Date.now()/1000)+120};
  let applyState={state:"applied"}, applyError=null;
  globalThis.fetch=async(url,opts)=>{
   const path=url.split('/').pop(), body=opts.body?JSON.parse(opts.body):null;
   calls.push({path,body});
   if(path==='apply'&&applyError)return {ok:false,status:409,json:async()=>({error:applyError})};
   const result=path==='chat'?{reply:'وضعیت تونل‌ها:\\n\\n- **IPIP** edge-east\\n– mesh-west (\`core\`)\\n\\n<img onerror=alert(1)>',proposal}
    :path==='outbound'?{proposal}:path==='apply'?applyState:path==='cancel'?{ok:true}
    :path==='history'?body
     ?{entries:[{created:1760000000,message:'saved earlier prompt',reply:'saved earlier reply'}],before:null}
     :{settings,entries:[{created:1760100000,message:'saved previous prompt',reply:'saved previous reply'}],before:12}
    :path==='models'?{models:['codex/fixture','router/model-b'],truncated:false}:settings;
   return {ok:true,json:async()=>result};
  };
  let view='settings';
  const assistant=createPanelAssistant(()=>view);
  const submit=key=>el(key).dispatchEvent(new Event('submit',{cancelable:true}));
  try{
   assistant.onPage();await wait();
   el('key').value='omni-fixture-value-synthetic';
   el('key').dispatchEvent(new InputEvent('input',{inputType:'insertFromPaste'}));await wait(420);
   assert(calls.at(-1).path==='models'&&calls.at(-1).body.api_key==='omni-fixture-value-synthetic','key paste did not trigger draft discovery');
   assert(!el('model-catalog').hidden&&el('model-list').options.length===3,'returned models were not populated');
   el('model-list').value='router/model-b';el('model-list').dispatchEvent(new Event('change'));
   assert(el('model').value==='router/model-b','selected model did not fill model ID');
   submit('settings-form');await wait();
   assert(el('key').value===''&&calls.at(-1).body.api_key==='omni-fixture-value-synthetic','key not cleared or missing from settings');
   assert(calls.at(-1).body.base_url==='https://router.example/api/v1'&&calls.at(-1).body.api_mode==='responses'&&calls.at(-1).body.model==='router/model-b','custom endpoint, model or API mode missing');
   el('key').value='old-provider-draft-secret';
   el('base-url').value='https://other.example/v1';
   const before=calls.filter(x=>x.path==='models').length;
   el('base-url').dispatchEvent(new Event('input'));await wait(420);
   assert(el('key').value===''&&calls.filter(x=>x.path==='models').length===before,'old key followed URL change');
   view='assistant';assistant.onPage();await wait();
   document.getElementById('app').hidden=false;
   document.querySelector('[data-page-view="assistant"]').hidden=false;

   const list=el('transcript');
   assert(list.textContent.includes('saved previous reply')&&!el('older-history').hidden&&el('preview').hidden,'history not restored as text only');
   el('older-history').click();await wait();
   assert(list.firstElementChild.textContent.includes('saved earlier prompt')&&el('older-history').hidden,'older history was not prepended');
   el('message').value='trojan://synthetic@fixture.example:443';submit('chat-form');await wait();
   assert(!calls.some(call=>call.path==='chat'),'raw Outbound link was sent to chat');
   el('message').value='synthetic question';submit('chat-form');await wait();
   assert(!el('preview').hidden&&!el('transcript').querySelector('img')&&el('transcript').textContent.includes('<img'),'preview or text-only rendering failed');
   const transcript=el('transcript'), reply=transcript.lastElementChild;
   assert(calls.at(-1).body.history.length===0,'restored history was sent to provider');
   assert(reply.querySelectorAll('ul>li').length===2&&reply.querySelector('ul strong').textContent==='IPIP','status list not rendered semantically');
   assert(reply.querySelector('ul code').textContent==='core','inline code not preserved');
   assert(getComputedStyle(reply.querySelector('.assistant-body')).color===getComputedStyle(reply.querySelector('.assistant-who')).color,'reply rendering uses low contrast secondary text');
   assert(transcript.clientWidth>150&&transcript.clientWidth<=930&&transcript.scrollWidth<=transcript.clientWidth+1,'transcript width or horizontal overflow');
   assert(!calls.some(call=>call.path==='apply'),'proposal was applied without confirmation');
   el('cancel').click();await wait();
   assert(el('preview').hidden&&calls.at(-1).path==='cancel','cancel failed');
   const priorOutbound=calls.filter(x=>x.path==='outbound').length;
   el('message').value='trojan://synthetic@fixture.example:443 روی finland-core ست کن';
   submit('chat-form');await wait();
   assert(calls.filter(x=>x.path==='outbound').length===priorOutbound,'remote request became Core');
   el('message').value='trojan://synthetic@fixture.example:443 روی Core ست کن';
   submit('chat-form');await wait();
   assert(el('message').value===''&&!el('preview').hidden&&calls.at(-1).path==='outbound'
      &&calls.at(-1).body.server_id==='local'&&!el('transcript').textContent.includes('synthetic@'),'missing private inline Outbound flow');
   el('apply').click();await wait();
   assert(calls.at(-1).path==='apply'&&Object.keys(calls.at(-1).body).join()==='id','apply did not use only the proposal ID');
   assert(transcript.querySelector('li[data-role="panel"]:last-child').textContent.includes('پنل اجرای عملیات را تأیید کرد'),'confirmed result was missing in transcript');
   const priorRequests=calls.length;
   el('message').value='شد؟';submit('chat-form');await wait();
   assert(calls.length===priorRequests&&transcript.lastElementChild.dataset.role==='panel','status follow-up was sent to the model');
   proposal.operation='tunnel.rebuild';proposal.parameters={id:'fixture-tunnel'};
   applyState={state:'needs_verification'};
   el('message').value='synthetic rebuild';submit('chat-form');await wait();
   el('apply').click();await wait();
   assert(transcript.lastElementChild.textContent.includes('fixture-tunnel')&&transcript.lastElementChild.textContent.includes('قطعی نیست'),'unknown outcome was presented as success');
   el('message').value='another synthetic rebuild';submit('chat-form');await wait();
   applyError='tunnel_change_busy';
   const beforeBusy=calls.length;
   el('apply').click();
   assert(!el('preview').hidden&&el('apply').disabled&&el('chat-status').textContent.includes('تأیید ارسال شد'),'confirmation was not visibly pending');
   await wait();
   assert(!el('preview').hidden&&!el('apply').disabled&&el('chat-status').textContent.includes('هنوز اجرا نشده'),'busy response lost the preview');
   assert(calls.length===beforeBusy+1&&calls.at(-1).body.id===proposal.id,'did not preserve the reviewed proposal');
   el('message').value='چی شد؟';submit('chat-form');await wait();
   assert(calls.length===beforeBusy+1,'question about blocked confirmation went to the model');
   applyError=null;
   applyState={state:'applied'};
   el('apply').click();await wait();
   assert(transcript.lastElementChild.textContent.includes('بازسازی هر دو سمت را تأیید کرد')&&transcript.lastElementChild.textContent.includes('وضعیت اتصال'),'rebuild success was confused with link health');
   view=null;assistant.onPage();await wait();
   assert(el('transcript').childElementCount===0&&el('message').value===''&&el('preview').hidden,'view did not clear on logout');
   done.textContent='PASS';
  }catch(e){done.textContent=e.message;}
  `;
  server=createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
   const js=req.url==='/mod.js';
   res.writeHead(200,{'Content-Type':js?'text/javascript':'text/html'});
   res.end(js?bundled:markup.replace('</body>','<script type="module">'+code+'</script></body>'));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  for(const [name,size] of [['desktop','1440,1000'],['mobile','390,844']]){
   const result=await exec(chrome,['--headless=new','--no-sandbox','--ignore-certificate-errors',
    '--window-size='+size,'--user-data-dir='+join(folder,name),'--virtual-time-budget=5000','--dump-dom',
    'https://127.0.0.1:'+server.address().port+'/#settings'],{maxBuffer:6_000_000,timeout:25000});
   assert.equal(result.stdout.match(/<output id="test-result">([^<]*)<\/output>/)?.[1],'PASS',name);
  }
 }finally{
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  rmSync(folder,{force:true,recursive:true});
 }
});
