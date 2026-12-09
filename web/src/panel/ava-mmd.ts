type Api = <T>(path: string, options?: RequestInit) => Promise<T>;
type Profile = {name:string;protocol:string;source:'download'|'record';state:'available'|'needs_file'|'unsupported'};
type Inventory = {origin:string|null;checked_at:string|null;profiles:Profile[]};
const endpoint='/api/v1/settings/ava-service/mmd';

export function createAvaMmd(api:Api) {
 const card=document.querySelector<HTMLElement>('#avaMmdCard')!;
 const origin=document.querySelector<HTMLInputElement>('#avaMmdOrigin')!;
 const link=document.querySelector<HTMLInputElement>('#avaMmdSubscription')!;
 const originForm=document.querySelector<HTMLFormElement>('#avaMmdOriginForm')!;
 const subForm=document.querySelector<HTMLFormElement>('#avaMmdSubscriptionForm')!;
 const clear=document.querySelector<HTMLButtonElement>('#avaMmdClear')!;
 const preview=document.querySelector<HTMLButtonElement>('#avaMmdPreview')!;
 const status=document.querySelector<HTMLElement>('#avaMmdStatus')!;
 const list=document.querySelector<HTMLUListElement>('#avaMmdProfiles')!;
 let pending=false,configured=false,version=0;

 function controls() {
  origin.disabled=pending;
  originForm.querySelector('button')!.disabled=pending;
  link.disabled=pending||!configured;
  subForm.querySelectorAll('button').forEach(button=>button.disabled=pending||!configured);
  clear.disabled=pending||!configured;
 }

 function render(data:Inventory, saved:boolean) {
  configured=Boolean(data.origin);
  origin.value=data.origin||'';
  list.replaceChildren();
  for(const item of data.profiles){
   const li=document.createElement('li');
   const title=document.createElement('strong');
   title.textContent=item.name;
   title.dir='ltr';
   const details=document.createElement('span');
   details.className='help';
   details.textContent=' · '+(item.source==='download'?'فایل رسمی MMD':'رکورد اشتراک')+
    (item.state==='unsupported'?(item.protocol==='ssh'
      ?' · درگاه SSH این سرویس با نسخهٔ فعلی AvaClient سازگار نیست':' · در AvaClient پشتیبانی نمی‌شود'):
     item.state==='needs_file'?' · فایل کامل یا نوع پروتکل تأیید نشد':'');
   li.append(title,details);
   list.append(li);
  }
  status.textContent=data.profiles.length
   ? (saved?'فهرست ثبت‌شده: ':'پیش‌نمایش (ذخیره نشده): ')+data.profiles.length.toLocaleString('fa-IR')+' مورد'+
      (data.checked_at?' · '+new Date(data.checked_at).toLocaleString('fa-IR'):'')
   : configured?'دامنه ثبت شد؛ لینک اشتراک را وارد کن.':'ابتدا دامنهٔ MMD را ثبت کن.';
  controls();
 }

 async function load() {
  const turn=++version;
  card.hidden=true;
  link.value='';
  if(location.protocol!=='https:')return;
  try {
   const result=await api<Inventory>(endpoint);
   if(turn!==version || location.hash!=='#settings')return;
   render(result,true);
   card.hidden=false;
  }catch{/* This section is only available to central HTTPS administrators. */}
 }

 async function post(data:Record<string,string>) {
  if(card.hidden||pending)return;
  const turn=++version;
  pending=true;controls();
  status.textContent='در حال انجام…';
  try {
   const result=await api<Inventory>(endpoint,{method:'POST',body:JSON.stringify(data)});
   if(version===turn&&!card.hidden)render(result,data.action!=='inspect');
  }catch(error) {
   if(version===turn&&!card.hidden)status.textContent=error instanceof Error?error.message:'بررسی MMD انجام نشد.';
  }finally{pending=false;controls();}
 }
 originForm.addEventListener('submit',event=>{
  event.preventDefault();
  const address=origin.value.trim();
  if(address)void post({action:'set_origin',origin:address});
 });
 function inspect(action:'inspect'|'import'){
  if(link.disabled||!link.reportValidity())return;
  const subscription_url=link.value.trim();
  if(action==='import')link.value='';
  if(subscription_url)void post({action,subscription_url});
 }
 preview.addEventListener('click',()=>inspect('inspect'));
 subForm.addEventListener('submit',event=>{event.preventDefault();inspect('import');});
 clear.addEventListener('click',()=>{if(confirm('دامنه و فهرست ثبت‌شدهٔ MMD پاک شود؟'))void post({action:'clear'});});
 window.addEventListener('hashchange',()=>{if(location.hash!=='#settings'){card.hidden=true;link.value='';++version;}});
 return {load};
}
