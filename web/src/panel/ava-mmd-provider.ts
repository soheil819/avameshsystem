import {selectCopyField,tryCopyText} from './clipboard';
import {avaSubscriptionUrl,paintAvaSubscriptionQr} from './ava-subscription-qr';

type Api = <T>(path:string, options?:RequestInit)=>Promise<T>;
type Account = {id:number;name:string;enabled:boolean;revoked:boolean;used_bytes:number|null;quota_bytes:number|null;expiry_ms:number|null};
type Directory = {configured:boolean;admin_base:string|null;subscription_base:string|null;checked_at:string|null;sync_problem:'reauth'|'unavailable'|null;users:Account[];next_offset:number|null;total?:number};
type LinkAction='reveal'|'revoke'|'rotate';
const endpoint='/api/v1/settings/ava-service/mmd-provider';
const avapath=/^\/ava\/mmd\/sub\/[A-Za-z0-9_-]{43}$/;
function bytes(n:number){
 if(n<1024)return n.toLocaleString('fa-IR')+' B';
 const units=['KiB','MiB','GiB','TiB','PiB'];
 let i=0;n/=1024;
 while(n>=1024&&i<units.length-1){n/=1024;i++;}
 return n.toLocaleString('fa-IR',{maximumFractionDigits:2})+' '+units[i];
}
function syncStatus(data:Directory){
 const warning=data.sync_problem==='reauth'?'نشست نیاز به ورود دوباره دارد. ':data.sync_problem==='unavailable'
     ?'MMD موقتاً در دسترس نیست؛ آخرین فهرست همگام‌شده حفظ شده است. ':'';
 return warning+'آخرین همگام‌سازی: '+(data.checked_at?new Date(data.checked_at).toLocaleString('fa-IR'):'—');
}
function element<T extends HTMLElement>(id:string){return document.querySelector<T>('#'+id)!;}
function action(title:string,fn:()=>void){
 const button=document.createElement('button');button.type='button';button.className='ghost';
 button.textContent=title;button.onclick=fn;return button;
}

export function createMmdProvider(api:Api,canViewUsers:()=>boolean,openUsersPage:()=>void){
 const card=element('avaMmdProvider'),form=element<HTMLFormElement>('avaMmdProviderForm');
 const admin=element<HTMLInputElement>('avaMmdAdminBase'),subscriber=element<HTMLInputElement>('avaMmdSubBase');
 const session=element<HTMLInputElement>('avaMmdSession'),mode=element<HTMLSelectElement>('avaMmdAuthMode');
 const loginFields=element('avaMmdLoginFields'),sessionField=element('avaMmdSessionField');
 const username=element<HTMLInputElement>('avaMmdUsername'),password=element<HTMLInputElement>('avaMmdPassword'),code=element<HTMLInputElement>('avaMmdCode');
 const sync=element<HTMLButtonElement>('avaMmdSync'),clear=element<HTMLButtonElement>('avaMmdProviderClear');
 const goUsers=element<HTMLButtonElement>('avaMmdGoUsers'),settingsStatus=element('avaMmdProviderStatus');
 const directory=element('avaMmdDirectory'),pasar=element('pasarGuardDirectory-users'),switcher=element('avaUsersSwitch');
 const mmdTab=element<HTMLButtonElement>('avaUsersMmd'),pasarTab=element<HTMLButtonElement>('avaUsersPasarGuard');
 const table=element('avaMmdUserTable'),rows=element('avaMmdUsers'),pages=element('avaMmdPages');
 const status=element('avaMmdUsersStatus'),reload=element<HTMLButtonElement>('avaMmdReload');
 const searchInput=document.querySelector<HTMLInputElement>('#avaMmdUsersSearch');
 const filterEmpty=document.querySelector<HTMLElement>('#avaMmdUsersFilterEmpty');
 const next=element<HTMLButtonElement>('avaMmdNext'),prev=element<HTMLButtonElement>('avaMmdPrev');
 const dialog=element<HTMLDialogElement>('avaMmdLinkDialog'),output=element<HTMLInputElement>('avaMmdAvaLink');
 const linkStatus=element('avaMmdLinkStatus'),canvas=element<HTMLCanvasElement>('avaMmdQrCanvas');
 let selected:'mmd'|'pasar'='pasar',settingsBusy=false,usersBusy=false,configured=false,page=0,nextPage:number|null=null;
 let liveTimer:number|undefined,settingsTimer:number|undefined,settingsVersion=0,usersVersion=0,directoryReady=false,linkVersion=0;
 let searchTimer:number|undefined,directoryRequest:AbortController|undefined;
 const searchQuery=()=>searchInput?.value.trim()||'';
 const viewing=()=>canViewUsers()&&location.hash==='#service-users'&&selected==='mmd';
 const get=(offset=0)=>api<Directory>(endpoint+(offset?'?offset='+offset:''));
 const change=<T>(body:Record<string,string|number>)=>api<T>(endpoint,{method:'POST',body:JSON.stringify(body)});
 function err(e:unknown){return e instanceof Error?e.message:'درخواست MMD انجام نشد.';}
 function formControls(){
  const withPassword=mode.value==='login';
  form.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select').forEach(el=>el.disabled=settingsBusy);
  loginFields.hidden=!withPassword;sessionField.hidden=withPassword;
  username.disabled=password.disabled=code.disabled=settingsBusy||!withPassword;
  session.disabled=settingsBusy||withPassword;
  sync.disabled=clear.disabled=settingsBusy||!configured;
  goUsers.hidden=!configured;
 }
 function directoryControls(){
  reload.disabled=usersBusy;
  if(searchInput)searchInput.disabled=usersBusy;
  const blocked=usersBusy||!directoryReady;
  prev.disabled=blocked||page===0;next.disabled=blocked||nextPage===null;
  rows.querySelectorAll<HTMLButtonElement>('button').forEach(el=>el.disabled=blocked);
 }
 function clearSecrets(){session.value=password.value=code.value='';}
 function clearQr(){linkVersion++;output.value='';canvas.width=canvas.height=1;}
 function hideLink(){
  clearQr();linkStatus.textContent='لینک را فقط به صاحب اشتراک بده.';
  if(dialog.open)dialog.close();
 }
 async function loadSettings(passive=false){
  if(location.protocol!=='https:'||location.hash!=='#settings')return;
  const turn=++settingsVersion;
  try {
   const data=await get();
   if(turn!==settingsVersion||location.hash!=='#settings'||passive&&settingsBusy)return;
   configured=data.configured;
   if(!passive){admin.value=data.admin_base||'';subscriber.value=data.subscription_base||'';}
   settingsStatus.textContent=configured?syncStatus(data):'اتصال تنظیم نشده است.';
   formControls();card.hidden=false;
  }catch(e){if(!passive&&!card.hidden)settingsStatus.textContent=err(e);}
 }
 async function load(){
  card.hidden=true;clearSecrets();
  await loadSettings();
  if(!card.hidden&&settingsTimer===undefined)settingsTimer=window.setInterval(()=>{
   if(!settingsBusy&&configured&&!card.hidden)void loadSettings(true);
  },30000);
 }
 async function run(body:Record<string,string|number>){
  if(card.hidden||settingsBusy)return;
  settingsBusy=true;formControls();settingsStatus.textContent='در حال انجام…';
  try{
   const pending=change<{count?:number}>(body);
   delete body.password;delete body.code;delete body.session;
   const result=await pending;
   if(location.hash!=='#settings')return;
   await loadSettings();
   if(typeof result.count==='number'&&!card.hidden)
    settingsStatus.textContent='همگام‌سازی شد: '+result.count.toLocaleString('fa-IR')+' کاربر.';
  }catch(e){if(location.hash==='#settings'&&!card.hidden)settingsStatus.textContent=err(e);}
  finally{settingsBusy=false;formControls();}
 }
 function cell(row:HTMLTableRowElement,content:string){
  const td=row.insertCell();td.textContent=content;return td;
 }
 function clearSearchTimer(){
  if(searchTimer!==undefined)window.clearTimeout(searchTimer);
  searchTimer=undefined;
 }
 searchInput?.addEventListener('input',()=>{
  if(!viewing()||usersBusy)return;
  clearSearchTimer();directoryRequest?.abort();usersVersion++;
  page=0;nextPage=null;directoryReady=false;
  table.hidden=pages.hidden=true;rows.replaceChildren();
  if(filterEmpty)filterEmpty.hidden=true;
  status.textContent='در حال جست‌وجوی کاربران MMD…';directoryControls();
  searchTimer=window.setTimeout(()=>{searchTimer=undefined;void refreshUsers();},275);
 });
 function renderUsers(data:Directory,query:string){
  rows.replaceChildren();
  table.hidden=!data.users.length;nextPage=data.next_offset;
  pages.hidden=page===0&&nextPage===null;
  if(filterEmpty)filterEmpty.hidden=!data.configured||!query||data.users.length>0;
  const count=query&&typeof data.total==='number'
    ? (data.users.length?(page+1).toLocaleString('fa-IR')+' تا '+(page+data.users.length).toLocaleString('fa-IR')+' از ':'')
       +data.total.toLocaleString('fa-IR')+' نتیجه · '
    : data.users.length?'فهرست MMD · ':'کاربری برای نمایش نیست. ';
  status.textContent=!data.configured?'ابتدا اتصال MMD را در تنظیمات ثبت کن.':count+syncStatus(data);
  for(const entry of data.users){
   const row=document.createElement('tr');
   const stateText=entry.revoked?'لینک لغو شده':entry.enabled?'فعال':'غیرفعال';
   const name=cell(row,'');
   const identity=document.createElement('bdi');identity.dir='ltr';identity.textContent=entry.name;name.append(identity);
   const badge=document.createElement('span');
   badge.className='pill '+(entry.revoked?'down':entry.enabled?'up':'warn');
   badge.textContent=stateText;
   cell(row,'').append(badge);
   const quota=entry.quota_bytes===0?'نامحدود':entry.quota_bytes==null?'—':bytes(entry.quota_bytes);
   const usageTd=cell(row,'');
   const usageBdi=document.createElement('bdi');usageBdi.dir='ltr';usageBdi.textContent=(entry.used_bytes==null?'—':bytes(entry.used_bytes))+' / '+quota;
   usageTd.append(usageBdi);
   cell(row,entry.expiry_ms===0?'بدون انقضا':entry.expiry_ms==null?'—':entry.expiry_ms<0
       ?'از اولین اتصال':new Date(entry.expiry_ms).toLocaleDateString('fa-IR'));
   const container=document.createElement('div');container.className='ava-mmd-table-action';
   if(!entry.revoked)container.append(action('نمایش لینک',()=>void userAction(entry,'reveal')));
   if(entry.enabled||!entry.revoked){
    const menu=document.createElement('details'),label=document.createElement('summary'),controls=document.createElement('div');
    label.textContent='بیشتر';label.setAttribute('aria-label','عملیات لینک '+entry.name);controls.className='actions';
    if(entry.enabled)controls.append(action('صدور لینک جدید',()=>void userAction(entry,'rotate')));
    if(!entry.revoked)controls.append(action('لغو لینک',()=>void userAction(entry,'revoke')));
    menu.append(label,controls);container.append(menu);
   }
   cell(row,'').append(container);rows.append(row);
  }
  directoryReady=true;directoryControls();
 }
 async function refreshUsers(offset=0,passive=false){
  if(!viewing())return;
  if(passive&&(usersBusy||dialog.open||searchTimer!==undefined||directoryRequest||directory.contains(document.activeElement)))return;
  clearSearchTimer();directoryRequest?.abort();
  const request=new AbortController();directoryRequest=request;
  const turn=++usersVersion,query=searchQuery();
  const fetchPage=(n:number)=>query
   ? api<Directory>(endpoint+'/users/search',{method:'POST',signal:request.signal,body:JSON.stringify({offset:n,search:query})})
   : api<Directory>(endpoint+(n?'?offset='+n:''),{signal:request.signal});
  const current=()=>turn===usersVersion&&viewing()&&(!passive||!usersBusy);
  try{
   let data=await fetchPage(offset);
   if(!current())return;
   if(offset&&!data.users.length){
    data=await fetchPage(0);offset=0;
    if(!current())return;
   }
   page=offset;renderUsers(data,query);
  }catch(e){if(current()&&!passive)status.textContent=err(e);}
  finally{if(directoryRequest===request)directoryRequest=undefined;}
 }
 function closeDirectory(){
  if(liveTimer!==undefined){clearInterval(liveTimer);liveTimer=undefined;}
  clearSearchTimer();directoryRequest?.abort();directoryRequest=undefined;
  if(searchInput)searchInput.value='';
  usersVersion++;directoryReady=false;hideLink();rows.replaceChildren();page=0;nextPage=null;
  directory.hidden=true;
 }
 function onPage(){
  if(!canViewUsers()||location.hash!=='#service-users'){closeDirectory();return;}
  switcher.hidden=location.protocol!=='https:';
  pasarTab.setAttribute('aria-pressed',String(selected==='pasar'));
  mmdTab.setAttribute('aria-pressed',String(selected==='mmd'));
  pasar.hidden=selected!=='pasar';
  if(!viewing()){closeDirectory();return;}
  directory.hidden=false;
  if(liveTimer!==undefined)return;
  table.hidden=pages.hidden=true;status.textContent='در حال خواندن کاربران MMD…';
  if(!directoryReady)void refreshUsers();
  liveTimer=window.setInterval(()=>{if(!document.hidden)void refreshUsers(page,true);},30000);
 }
 function close(){
  settingsVersion++;if(settingsTimer!==undefined){clearInterval(settingsTimer);settingsTimer=undefined;}
  card.hidden=true;clearSecrets();username.value='';configured=false;selected='pasar';
  closeDirectory();
 }
 async function userAction(entry:Account,kind:LinkAction){
  if(!viewing()||usersBusy||!directoryReady)return;
  if(kind==='rotate'&&!confirm('لینک قبلی این کاربر از اعتبار بیفتد و لینک تازه صادر شود؟'))return;
  if(kind==='revoke'&&!confirm('لینک Ava این کاربر لغو شود؟'))return;
  const turn=++usersVersion;usersBusy=true;directoryControls();hideLink();
  try{
   const result=await change<{path?:string}>({action:kind,id:entry.id});
   if(turn!==usersVersion||!viewing())return;
   if(kind==='revoke'){await refreshUsers(page);return;}
   if(!result.path||!avapath.test(result.path))throw Error('لینک Ava معتبر نیست.');
   if(kind==='rotate')await refreshUsers(page);
   if(!viewing())return;
   const link=avaSubscriptionUrl(location.origin+result.path,location.origin,'mmd');
   if(!link)throw Error('لینک Ava معتبر نیست.');
   paintAvaSubscriptionQr(link,location.origin,canvas,'mmd');
   output.value=link;
   if(!entry.enabled)linkStatus.textContent='اشتراک فعلاً غیرفعال است؛ این لینک پس از فعال‌شدن دوباره قابل استفاده است.';
   dialog.showModal();selectCopyField(output);
  }catch(e){if(viewing())status.textContent=err(e);}
  finally{usersBusy=false;directoryControls();}
 }
 form.addEventListener('submit',ev=>{
  ev.preventDefault();
  const addresses={admin_base:admin.value.trim(),subscription_base:subscriber.value.trim()};
  const body=mode.value==='login'
    ? {...addresses,action:'login',username:username.value.trim(),password:password.value,code:code.value.trim()}
    : {...addresses,action:'configure',session:session.value.trim()};
  clearSecrets();void run(body);
 });
 mode.onchange=()=>{clearSecrets();formControls();};
 sync.onclick=()=>void run({action:'sync'});
 clear.onclick=()=>{if(confirm('اتصال MMD پاک شود؟ لینک‌های Ava برای MMD هم از دسترس خارج می‌شوند.'))void run({action:'clear'});};
 reload.onclick=()=>{if(!usersBusy)void refreshUsers(page);};
 prev.onclick=()=>{if(!usersBusy&&directoryReady&&page)void refreshUsers(Math.max(0,page-75));};
 next.onclick=()=>{if(!usersBusy&&directoryReady&&nextPage!==null)void refreshUsers(nextPage);};
 mmdTab.onclick=()=>{selected='mmd';onPage();};
 pasarTab.onclick=()=>{selected='pasar';onPage();};
 goUsers.onclick=()=>{selected='mmd';openUsersPage();};
 element<HTMLButtonElement>('avaMmdCloseLink').onclick=hideLink;
 element<HTMLButtonElement>('avaMmdCopy').onclick=async()=>{
  if(!viewing()||!dialog.open||!output.value)return;
  const turn=linkVersion;
  const current=()=>viewing()&&dialog.open&&linkVersion===turn;
  const ok=await tryCopyText(output.value,output,current);
  if(current())linkStatus.textContent=ok?'لینک کپی شد.':'کپی خودکار نشد؛ لینک انتخاب شده. با ⌘C یا Ctrl+C کپی کن.';
 };
 element<HTMLButtonElement>('avaMmdDownloadQr').onclick=()=>{
  if(!viewing()||!dialog.open||!output.value||canvas.width<=1)return;
  const a=document.createElement('a');a.download='ava-subscription-qr.png';
  a.href=canvas.toDataURL('image/png');a.click();
 };
 dialog.addEventListener('cancel',clearQr);
 dialog.addEventListener('close',clearQr);
 window.addEventListener('hashchange',()=>{
  if(location.hash!=='#settings'){
   if(settingsTimer!==undefined){clearInterval(settingsTimer);settingsTimer=undefined;}
   card.hidden=true;clearSecrets();username.value='';settingsVersion++;
  }
  if(location.hash!=='#service-users')closeDirectory();
 });
 return {load,onPage,close};
}
