type Api = <T>(path:string, options?:RequestInit)=>Promise<T>;
type Account = {id:number;name:string;enabled:boolean;revoked:boolean;used_bytes:number|null;quota_bytes:number|null;expiry_ms:number|null};
type Directory = {configured:boolean;admin_base:string|null;subscription_base:string|null;checked_at:string|null;sync_problem:'reauth'|'unavailable'|null;users:Account[];next_offset:number|null};
const endpoint='/api/v1/settings/ava-service/mmd-provider';
function bytes(n:number){
 if(n<1024)return n.toLocaleString('fa-IR')+' B';
 const units=['KiB','MiB','GiB','TiB','PiB'];
 let i=0;n/=1024;
 while(n>=1024&&i<units.length-1){n/=1024;i++;}
 return n.toLocaleString('fa-IR',{maximumFractionDigits:2})+' '+units[i];
}
const avapath=/^\/ava\/mmd\/sub\/[A-Za-z0-9_-]{43}$/;

export function createMmdProvider(api:Api){
 const card=document.querySelector<HTMLElement>('#avaMmdProvider')!;
 const form=document.querySelector<HTMLFormElement>('#avaMmdProviderForm')!;
 const admin=document.querySelector<HTMLInputElement>('#avaMmdAdminBase')!;
 const subscriber=document.querySelector<HTMLInputElement>('#avaMmdSubBase')!;
 const session=document.querySelector<HTMLInputElement>('#avaMmdSession')!;
 const mode=document.querySelector<HTMLSelectElement>('#avaMmdAuthMode')!;
 const loginFields=document.querySelector<HTMLElement>('#avaMmdLoginFields')!;
 const sessionField=document.querySelector<HTMLElement>('#avaMmdSessionField')!;
 const username=document.querySelector<HTMLInputElement>('#avaMmdUsername')!;
 const password=document.querySelector<HTMLInputElement>('#avaMmdPassword')!;
 const code=document.querySelector<HTMLInputElement>('#avaMmdCode')!;
 const sync=document.querySelector<HTMLButtonElement>('#avaMmdSync')!;
 const clear=document.querySelector<HTMLButtonElement>('#avaMmdProviderClear')!;
 const next=document.querySelector<HTMLButtonElement>('#avaMmdNext')!;
 const prev=document.querySelector<HTMLButtonElement>('#avaMmdPrev')!;
 const output=document.querySelector<HTMLInputElement>('#avaMmdAvaLink')!;
 const status=document.querySelector<HTMLElement>('#avaMmdProviderStatus')!;
 const rows=document.querySelector<HTMLElement>('#avaMmdUsers')!;
 let version=0, busy=false, configured=false, page=0, nextPage:number|null=null;
 let timer:number|undefined;

 function buttons(){
  form.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select').forEach(el=>el.disabled=busy);
  const withPassword=mode.value==='login';
  loginFields.hidden=!withPassword;sessionField.hidden=withPassword;
  username.disabled=password.disabled=code.disabled=busy||!withPassword;
  session.disabled=busy||withPassword;
  sync.disabled=clear.disabled=busy||!configured;
  prev.disabled=busy||page===0;next.disabled=busy||nextPage===null;
  rows.querySelectorAll<HTMLButtonElement>('button').forEach(el=>el.disabled=busy);
 }
 function error(e:unknown){status.textContent=e instanceof Error?e.message:'درخواست MMD انجام نشد.';}
 const change=<T>(body:Record<string,string|number>)=>api<T>(endpoint,{method:'POST',body:JSON.stringify(body)});
 function action(title:string,fn:()=>void){
  const button=document.createElement('button');button.type='button';button.className='ghost';
  button.textContent=title;button.onclick=fn;return button;
 }
 function render(data:Directory,passive=false){
  configured=data.configured;
  nextPage=data.next_offset;
  if(!passive){
   admin.value=data.admin_base||'';
   subscriber.value=data.subscription_base||'';
  }
  rows.replaceChildren();
  for(const entry of data.users){
   const row=document.createElement('div');row.className='ava-sub-row';
   const label=document.createElement('span');
   label.textContent=entry.name+' · '+(entry.revoked?'لینک لغو شده':entry.enabled?'فعال':'غیرفعال');
   const details=document.createElement('small');details.className='help';
   const quota=entry.quota_bytes===0?'نامحدود':entry.quota_bytes==null?'—':bytes(entry.quota_bytes);
   const expires=entry.expiry_ms===0?'بدون انقضا':entry.expiry_ms==null?'—':entry.expiry_ms<0
       ?'از اولین اتصال':new Date(entry.expiry_ms).toLocaleDateString('fa-IR');
   details.textContent='مصرف: '+(entry.used_bytes==null?'—':bytes(entry.used_bytes))+' / '+quota+' · انقضا: '+expires;
   label.append(document.createElement('br'),details);
   row.append(label);
   if(entry.enabled&&!entry.revoked)row.append(action('نمایش لینک Ava',()=>void userAction(entry,'reveal')));
   if(entry.enabled)row.append(action('صدور لینک جدید',()=>void userAction(entry,'rotate')));
   if(!entry.revoked)row.append(action('لغو لینک',()=>void userAction(entry,'revoke')));
   rows.append(row);
  }
  const warning=data.sync_problem==='reauth'?'نشست نیاز به ورود دوباره دارد. ':data.sync_problem==='unavailable'
      ?'MMD موقتاً در دسترس نیست؛ فهرست آخرین اتصال نمایش داده می‌شود. ':'';
  status.textContent=(configured?warning+'آخرین همگام‌سازی: '+(data.checked_at?new Date(data.checked_at).toLocaleString('fa-IR'):'—'):'اتصال تنظیم نشده است.');
  buttons();
 }
 async function refresh(offset=0,passive=false){
  const turn=++version;
  if(!passive){output.hidden=true;output.value='';}
  const data=await api<Directory>(endpoint+(offset?'?offset='+offset:''));
  if(version!==turn||location.hash!=='#settings'||passive&&busy)return;
  if(offset&&!data.users.length){await refresh(0,passive);return;}
  page=offset;
  render(data,passive);
  card.hidden=false;
 }
 function stopPolling(){if(timer!==undefined){clearInterval(timer);timer=undefined;}}
 function startPolling(){
  stopPolling();
  timer=window.setInterval(()=>{
   if(!busy&&!card.hidden&&configured&&location.hash==='#settings')void refresh(page,true).catch(()=>{});
  },30000);
 }
 function clearSecrets(){session.value=password.value=code.value='';}
 mode.onchange=()=>{clearSecrets();buttons();};
 async function load(){
  card.hidden=true;clearSecrets();output.value='';output.hidden=true;
  if(location.protocol!=='https:')return;
  try{await refresh();if(!card.hidden)startPolling();}catch{/* only central HTTPS admins */}
 }
 async function run(body:Record<string,string|number>){
  if(card.hidden||busy)return;
  busy=true;buttons();status.textContent='در حال انجام…';
  // Save only after authenticated provider validation succeeds.
  try{
   const request=change<{count?:number}>(body);
   delete body.password;delete body.code;delete body.session;
   const result=await request;
   await refresh();
   if(typeof result.count==='number'&&!card.hidden)
    status.textContent='همگام‌سازی شد: '+result.count.toLocaleString('fa-IR')+' کاربر.';
  }catch(e){if(!card.hidden)error(e);}
  finally{busy=false;buttons();}
 }
 async function userAction(entry:Account,kind:'reveal'|'revoke'|'rotate'){
  if(card.hidden||busy)return;
  if(kind==='rotate'&&!confirm('لینک قبلی این کاربر از اعتبار بیفتد و لینک تازه صادر شود؟'))return;
  if(kind==='revoke'&&!confirm('لینک Ava این کاربر لغو شود؟'))return;
  const turn=version;
  output.hidden=true;output.value='';
  busy=true;buttons();
  try{
   const result=await change<{path?:string}>({action:kind,id:entry.id});
   if(turn!==version||card.hidden)return;
   if(kind==='revoke'){await refresh(page);return;}
   if(!result.path||!avapath.test(result.path))throw Error('لینک Ava معتبر نیست.');
   if(kind==='rotate')await refresh(page);
   if(card.hidden)return;
   output.value=location.origin+result.path;
   output.hidden=false;output.focus();output.select();
   status.textContent='این لینک خصوصی است؛ فقط به صاحب سرویس بده.';
  }catch(e){if(!card.hidden)error(e);}
  finally{busy=false;buttons();}
 }
 form.addEventListener('submit',ev=>{
  ev.preventDefault();
  const addresses={admin_base:admin.value.trim(),subscription_base:subscriber.value.trim()};
  const body=mode.value==='login'
    ? {...addresses,action:'login',username:username.value.trim(),password:password.value,code:code.value.trim()}
    : {...addresses,action:'configure',session:session.value.trim()};
  clearSecrets();
  void run(body);
 });
 sync.onclick=()=>void run({action:'sync'});
 clear.onclick=()=>{if(confirm('اتصال MMD پاک شود؟ لینک‌های Ava برای MMD هم از دسترس خارج می‌شوند.'))void run({action:'clear'});};
 prev.onclick=()=>{if(!busy&&page)void refresh(Math.max(0,page-75)).catch(error);};
 next.onclick=()=>{if(!busy&&nextPage!==null)void refresh(nextPage).catch(error);};
 window.addEventListener('hashchange',()=>{if(location.hash!=='#settings'){stopPolling();card.hidden=true;clearSecrets();username.value='';output.value='';output.hidden=true;++version;}});
 return {load};
}
