import { requestJson } from '../shared/api';

const repRoot='/api/v1/ava-service/mmd/representative';
const ownerPath='/api/v1/settings/ava-service/mmd-billing';
const viaMmd=()=>location.hash==='#mmd-representative';
const fa=new Intl.NumberFormat('fa-IR');
const tomans=(v:number)=>fa.format(v)+' تومان';
export function mmdExpiryTarget(milliseconds:number):string {
 if(milliseconds>=0){
  const date=new Date(milliseconds);
  return 'تاریخ انقضا: '+date.toLocaleString('fa-IR')+' · '+date.toISOString();
 }
 let left=-milliseconds;
 const units=[[86_400_000,'روز'],[3_600_000,'ساعت'],[60_000,'دقیقه'],[1_000,'ثانیه'],[1,'میلی‌ثانیه']] as const;
 const parts:string[]=[];
 for(const [factor,label] of units){
  const count=Math.floor(left/factor);
  if(count){parts.push(fa.format(count)+' '+label);left%=factor;}
 }
 return 'مهلت پس از اولین استفاده: '+parts.join(' و ');
}
const elem=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const digits=(s:string)=>s.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d>'٩'?1776:1632)));
const maxPrice=1_000_000_000_000;
const maxReceiptBytes=2*1024*1024;
type Status='pending'|'applying'|'review'|'approved'|'rejected';
type Bill={id:string;username:string;days:number;gb:number;total_toman:number;status:Status;receipt:boolean;rejection_reason?:string|null;review_reason?:string|null;manual_plan?:{expiry_after_ms:number|null;quota_after_bytes:number|null}|null};
type Snapshot={card:string|null;holder:string|null;day:number|null;gb:number|null;requests:Bill[]};
const names:Record<Status,string>={pending:'در انتظار بررسی',applying:'در حال اعمال روی MMD',review:'نتیجه نامشخص؛ نیازمند بررسی دستی',approved:'تأیید شد',rejected:'رد شد'};
const msg=(e:unknown)=>e instanceof Error?e.message:'درخواست انجام نشد.';
function node<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
 const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
}
function button(label:string,action:()=>void,cls='ghost'){
 const b=node('button',label,cls);b.type='button';b.onclick=action;return b;
}
function normalizeAmount(s:string){
 const v=digits(s.trim()).replace(/[٬,\s]/g,'');
 if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)>maxPrice)throw new Error('تعرفه را به صورت عدد صحیح و به تومان وارد کن.');
 return Number(v);
}
function receiptBlob(raw:unknown){
 if(typeof raw!=='string')throw new Error('تصویر رسید معتبر نیست.');
 const base=raw.replace(/^data:image\/jpeg;base64,/,'');
 if(base.length>Math.ceil(maxReceiptBytes/3)*4||!/^[a-zA-Z0-9+/]+={0,2}$/.test(base))throw new Error('تصویر رسید معتبر نیست.');
 const bytes=Uint8Array.from(atob(base),ch=>ch.charCodeAt(0));
 if(bytes.length>maxReceiptBytes||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw new Error('تصویر رسید معتبر نیست.');
 return new Blob([bytes],{type:'image/jpeg'});
}
export function createMmdBilling(host:HTMLElement,kind:'rep'|'owner',onExpired?:()=>void){
 const path=kind==='rep'?repRoot+'/billing':ownerPath;
 const heading=node('h2',kind==='rep'?'تمدید کاربران MMD':'تمدید کاربران مستقیم MMD');
 const availability=node('p','','help');availability.setAttribute('role','status');
 const info=node('p',kind==='rep'?'حساب نمایندگی: فقط تعرفه، رسید و درخواست‌های کاربران خودت.':'حساب مدیر کل: فقط تعرفه، رسید و درخواست‌های کاربران مستقیم.','help');
 const reload=button('تازه‌سازی',()=>void load());
 const head=node('header','','row');
 head.append(heading,reload);
 const toolbar=node('div','','card');toolbar.append(head,info,availability);
 const settings=node('div','','card');
 const queue=node('div','','card');
 const status=node('p','','help');status.setAttribute('role','status');
 const dialog=node('dialog','','ava-qr-dialog ava-mmd-link-dialog');
 const title=node('h3','رسید تمدید MMD');title.id='avaMmdReceiptTitle-'+kind;
 dialog.setAttribute('aria-labelledby',title.id);
 const detail=node('p');
 const picture=node('img');picture.alt='رسید پرداخت MMD';picture.style.cssText='max-width:100%;max-height:55vh;object-fit:contain;display:block;margin:auto';
 const popupStatus=node('p','','help');popupStatus.setAttribute('role','status');
 const actions=node('div','','actions');
 const exit=button('بستن',()=>dialog.close());
 dialog.append(title,detail,picture,popupStatus,actions);
 host.append(toolbar,settings,queue,status,dialog);
 let active=false,epoch=0,url='',busy=false,read:AbortController|undefined;
 let latest:Snapshot|undefined;
 let selection:Bill|undefined;
 function resetDialog(){
  selection=undefined;picture.removeAttribute('src');picture.hidden=true;picture.onload=null;picture.onerror=null;
  if(url){URL.revokeObjectURL(url);url='';}
  actions.replaceChildren();popupStatus.textContent='';detail.textContent='';
 }
 dialog.addEventListener('close',()=>{if(!dialog.open)resetDialog()});
 function close(){
  active=false;++epoch;read?.abort();latest=undefined;
  if(dialog.open)dialog.close();resetDialog();
  settings.replaceChildren();queue.replaceChildren();status.textContent='';availability.textContent='';host.hidden=true;
 }
 function api<T>(opts:RequestInit={}){
  return requestJson<T>(path,opts,(_path,code)=>{
   if(kind==='rep'&&active&&(code===401||code===403))onExpired?.();
  });
 }
 function post<T>(body:Record<string,unknown>){return api<T>({method:'POST',body:JSON.stringify(body)});}
 async function load(keepMessage=false){
  if(!active)return;
  read?.abort();read=new AbortController();
  const turn=++epoch;
  if(!keepMessage)status.textContent='';
  availability.textContent='در حال خواندن سطح دسترسی و درخواست‌ها…';
  reload.disabled=true;
  try{
   const data=await api<Snapshot>({signal:read.signal});
   if(!active||turn!==epoch)return;
   latest=data;
   availability.textContent=kind==='rep'?'دسترسی نمایندگی تأیید شد.':'دسترسی مدیریت تمدید کاربران مستقیم تأیید شد.';
   render(data);
  }catch(e){
   if(active&&turn===epoch){latest=undefined;settings.replaceChildren();queue.replaceChildren();availability.textContent='دسترسی یا ارتباط با MMD تأیید نشد.';status.textContent=msg(e);}
  }finally{if(turn===epoch)reload.disabled=busy;}
 }
 function render(data:Snapshot){
  const form=node('form','','form');
  form.autocomplete='off';
  const fields=[
   ['card','شماره کارت دریافت وجه',data.card??'',30],
   ['holder','نام دارندهٔ کارت',data.holder??'',120],
   ['day','قیمت هر روز (تومان)',data.day==null?'':String(data.day),24],
   ['gb','قیمت هر گیگابایت (تومان)',data.gb==null?'':String(data.gb),24],
  ] as const;
  const inputs={} as Record<(typeof fields)[number][0],HTMLInputElement>;
  const submit=node('button','ذخیرهٔ تعرفه و کارت');
  for(const [key,label,value,limit] of fields){
   const f=node('label','','field'),i=node('input');i.maxLength=limit;i.value=value;
   if(key!=='holder'){i.dir='ltr';i.inputMode='numeric';}
   if(key==='day'||key==='gb')i.required=true;
   i.disabled=busy;inputs[key]=i;f.append(node('span',label),i);form.append(f);
  }
  submit.disabled=busy;const submitRow=node('div','','wide actions');submitRow.append(submit);form.append(submitRow);
  form.onsubmit=event=>{
   event.preventDefault();
   const card=digits(inputs.card.value).replace(/[\s-]/g,''),holder=inputs.holder.value.trim();
   try{
    if((card||holder)&&(!/^\d{16}$/.test(card)||/^0{16}$/.test(card)||!holder))throw new Error('شماره کارت ۱۶ رقمی و نام دارنده را با هم وارد کن؛ برای پاک کردن، هر دو را خالی بگذار.');
    void mutate({action:'settings',card,holder,day:normalizeAmount(inputs.day.value),gb:normalizeAmount(inputs.gb.value)},'تعرفه و کارت MMD ذخیره شد.');
   }catch(e){status.textContent=msg(e);}
  };
  settings.replaceChildren(node('h3','تعرفه و کارت MMD'),node('p','تعرفه‌ها بر حسب تومان هستند و می‌توانند صفر باشند. پرداخت دستی انجام می‌شود و این پنل تراکنش بانکی اجرا نمی‌کند.','help'),form);
  const items=Array.isArray(data.requests)?data.requests:[];
  queue.replaceChildren(node('h3','درخواست‌های تمدید MMD'));
  if(!items.length){queue.append(node('p','درخواستی ثبت نشده است.','empty'));return;}
  const list=node('ul','','ava-billing-list');list.style.cssText='list-style:none;padding-inline-start:0';
  for(const row of items){
   const li=node('li','','card');
   const label=node('b',row.username);label.dir='auto';
   const mark=node('span',names[row.status]??'وضعیت نامشخص','pill '+(row.status==='approved'?'up':row.status==='rejected'?'down':''));
   const caption=node('div','','row');caption.append(label,mark);
   const itemActions=node('div','','actions');
   const manual=(row.status==='review'||row.status==='applying')&&row.manual_plan;
   if(row.receipt===true||row.status==='pending'||manual)itemActions.append(button(
    row.status==='pending'?'بررسی درخواست':manual?'بررسی وضعیت ثبت در MMD':'مشاهدهٔ رسید',()=>review(row)));
   if(row.status==='review')li.append(caption,node('p','نتیجهٔ اعمال روی MMD قطعی نیست. قبل از هر اقدام، وضعیت درخواست را در خود MMD بررسی کن؛ ارسال دوباره ممکن است تمدید را تکرار کند.','help'));
   else li.append(caption);
   li.append(node('p',fa.format(row.days)+' روز · '+fa.format(row.gb)+' گیگابایت · '+tomans(row.total_toman),'help'));
   if(row.review_reason)li.append(node('p',row.review_reason,'help'));
   if(row.rejection_reason)li.append(node('p','دلیل رد: '+row.rejection_reason,'help'));
   li.append(itemActions);list.append(li);
  }
  queue.append(list);
 }
 async function mutate(payload:Record<string,unknown>,success:string){
  if(!active||!latest||busy)return;
  const turn=epoch;
  busy=true;reload.disabled=true;
  host.querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLTextAreaElement>('input,button,textarea').forEach(e=>e.disabled=true);
  status.textContent='در حال ثبت…';
  try{
   const result=await post<{status?:Status}>(payload);
   if(active&&turn===epoch){
    status.textContent=result.status==='review'?'نتیجه قطعی نیست؛ بدون بررسی دستی روی MMD اقدام را تکرار نکن.':
      result.status==='applying'?'در حال اعمال روی MMD؛ وضعیت را تازه‌سازی کن.':success;
    if(dialog.open)dialog.close();resetDialog();
    busy=false;await load(true);
   }
  }catch(e){
   if(active&&turn===epoch){
    if(payload.action==='approve'){
     status.textContent='تأیید قطعی نشد. ابتدا وضعیت درخواست و MMD را بررسی کن.';
     if(dialog.open)dialog.close();resetDialog();
     busy=false;await load(true);
    }else{
     status.textContent=msg(e);popupStatus.textContent=msg(e);
     reload.disabled=false;
     settings.querySelectorAll<HTMLButtonElement|HTMLInputElement>('button,input').forEach(el=>el.disabled=false);
     queue.querySelectorAll<HTMLButtonElement>('button').forEach(el=>el.disabled=false);
     if(dialog.open)actions.querySelectorAll<HTMLButtonElement|HTMLTextAreaElement>('button,textarea').forEach(el=>el.disabled=false);
     if(dialog.open&&selection?.status==='pending'){
      const approve=actions.querySelector<HTMLButtonElement>('[data-mmd-approve]');
      if(approve)approve.disabled=selection.total_toman>0&&(!picture.complete||!picture.naturalWidth);
     }
    }
   }
  }finally{if(turn===epoch)busy=false;}
 }
 function review(row:Bill){
  if(!active||busy||dialog.open)return;
  resetDialog();selection=row;let ready=!row.receipt&&row.total_toman===0;
  detail.textContent=row.username+' · '+tomans(row.total_toman);
  actions.append(exit);
  const plan=row.manual_plan;
  if((row.status==='review'||row.status==='applying')&&plan){
   const expiry=typeof plan.expiry_after_ms==='number'&&Number.isSafeInteger(plan.expiry_after_ms)?plan.expiry_after_ms:null;
   const quota=typeof plan.quota_after_bytes==='number'&&Number.isSafeInteger(plan.quota_after_bytes)?plan.quota_after_bytes:null;
   if(expiry!==null||quota!==null){
    const target=node('div','','notice');
    target.append(node('strong','مقادیر نهایی که باید در MMD ثبت شده باشند'));
    if(expiry!==null&&Math.abs(expiry)<=8_640_000_000_000_000)target.append(node('p',mmdExpiryTarget(expiry)));
    if(quota!==null)target.append(node('p','حجم کل: '+fa.format(quota/1_073_741_824)+' گیگابایت ('+fa.format(quota)+' بایت)'));
    target.append(node('p','اول مقدارهای فعلی را در MMD بررسی کن. اگر هنوز اعمال نشده، آن‌ها را در MMD ثبت کن. این دکمه فقط مقدارهای ثبت‌شده را بررسی می‌کند و دوباره تمدید نمی‌فرستد.','help'));
    detail.append(target);
    actions.append(button('بررسی و ثبت تأیید دستی',()=>{
     if(confirm('مقدارهای نهایی را در خود پنل MMD بررسی کرده‌ای؟'))void mutate({action:'confirm_manual',id:row.id},'مقادیر ثبت‌شده در MMD تأیید شد.');
    },''));
   }
  }
  if(row.status==='pending'){
   const approve=button('تأیید پرداخت و تمدید',()=>{
    if(ready&&confirm(row.total_toman===0?'تمدید رایگان را تأیید می‌کنی؟':'واریز را در حساب بانکی بررسی کردی و می‌خواهی پرداخت را تأیید کنی؟'))void mutate({action:'approve',id:row.id},'تمدید در MMD تأیید شد.');
   },'');
   approve.dataset.mmdApprove='';approve.disabled=!ready;
   const rejectForm=node('form','','form');
   const reason=node('textarea');reason.maxLength=500;reason.rows=2;reason.required=true;
   const l=node('label','','field');l.append(node('span','دلیل رد برای کاربر'),reason);
   const reject=node('button','رد درخواست','danger');rejectForm.append(l,reject);
   rejectForm.onsubmit=event=>{event.preventDefault();const r=reason.value.trim();if(r)void mutate({action:'reject',id:row.id,reason:r},'درخواست رد شد.');else popupStatus.textContent='دلیل رد را بنویس.';};
   actions.append(approve,rejectForm);
   picture.onload=()=>{if(selection===row&&dialog.open){ready=true;approve.disabled=false;popupStatus.textContent='تصویر رسید را با واریز بانکی تطبیق بده.';}};
  }else picture.onload=()=>{if(selection===row&&dialog.open)popupStatus.textContent='';};
  picture.onerror=()=>{if(selection===row)popupStatus.textContent='نمایش تصویر رسید ممکن نیست.';};
  dialog.showModal();
  if(!row.receipt){popupStatus.textContent=row.total_toman===0?'تمدید رایگان است و رسید بانکی ندارد.':'تصویر رسید در دسترس نیست.';return;}
  popupStatus.textContent='در حال خواندن رسید…';
  void post<{image?:string}>({action:'receipt',id:row.id}).then(result=>{
   if(selection!==row||!dialog.open)return;
   url=URL.createObjectURL(receiptBlob(result.image));picture.src=url;picture.hidden=false;
  }).catch(e=>{if(selection===row&&dialog.open)popupStatus.textContent=msg(e);});
 }
 return {open:()=>{if(!active){active=true;busy=false;host.hidden=false;void load();}},close};
}

export function createMmdRepresentative(){
 const login=elem<HTMLElement>('avaMmdLoginView'),portal=elem<HTMLElement>('avaMmdRepView');
 const form=elem<HTMLFormElement>('avaMmdLoginForm'),fieldset=elem<HTMLFieldSetElement>('avaMmdCredentials');
 const name=elem<HTMLInputElement>('avaMmdRepUsername'),password=elem<HTMLInputElement>('avaMmdRepPassword'),code=elem<HTMLInputElement>('avaMmdRepCode');
 const message=elem('avaMmdLoginMessage');
 const notice=(text:string)=>{message.textContent=text;};
 function showForm(text:string){
  portal.hidden=true;billing.close();elem('avaMmdRepName').textContent='';login.hidden=false;
  fieldset.disabled=location.protocol!=='https:';notice(text);
 }
 const billing=createMmdBilling(elem('avaMmdRepBilling'),'rep',()=>showForm('نشست نمایندگی پایان یافته یا دسترسی تغییر کرده؛ دوباره وارد شو.'));
 function signed(username:string){
  form.reset();login.hidden=true;portal.hidden=false;
  elem('avaMmdRepName').textContent=username;elem('avaMmdRepTitle').focus();billing.open();
 }
 function api<T>(action:string,body?:Record<string,string>){
  return requestJson<T>(repRoot+action,body?{method:'POST',body:JSON.stringify(body)}:{});
 }
 type Session={role:string;username:string};
 let starting=false;
 function start(){
  if(!viaMmd()||starting)return;
  starting=true;
  elem('loginView').hidden=true;elem('app').hidden=true;
  showForm('در حال بررسی نشست نمایندگی…');
  fieldset.disabled=true;
  if(location.protocol!=='https:'){notice('برای ورود نماینده از نشانی HTTPS پنل مرکزی استفاده کن.');return;}
  void api<Session>('/session').then(user=>{
   if(user.role==='mmd_representative')signed(user.username);
  }).catch(()=>showForm('با حساب نمایندگی خودِ MMD وارد شو.'));
 }
 form.onsubmit=async ev=>{
  ev.preventDefault();if(fieldset.disabled)return;
  const value=digits(code.value.trim());
  if(value&&!/^\d{6}$/.test(value)){notice('کد دومرحله‌ای باید شش رقم باشد.');return;}
  const username=name.value.trim(), secret=password.value;
  password.value='';code.value='';fieldset.disabled=true;
  notice('در حال بررسی ورود MMD…');
  try{
   const user=await api<Session>('/login',{username,password:secret,...(value?{code:value}:{})});
   if(user.role!=='mmd_representative')throw new Error('نشست نمایندگی تأیید نشد.');
   signed(user.username);
  }catch(e){showForm(msg(e));password.focus();}
 };
 const logout=elem<HTMLButtonElement>('avaMmdRepLogout');
 logout.onclick=async()=>{
  logout.disabled=true;
  try{await api('/logout',{});showForm('از حساب نمایندگی MMD خارج شدی.');}
  catch{showForm('خروج روی سرور تأیید نشد. برای تلاش دوباره صفحه را تازه‌سازی کن.');}
  finally{logout.disabled=false;}
 };
 for(const id of ['avaMmdLoginLink','avaMmdBackLogin','avaMmdBackPanel'])elem(id).addEventListener('click',event=>{
  event.preventDefault();
  // A full navigation keeps the ordinary Ava/PasarGuard session and the independent MMD portal separate.
  location.hash=id==='avaMmdLoginLink'?'mmd-representative':'';
  location.reload();
 });
 window.addEventListener('hashchange',()=>{if(viaMmd()!==starting)location.reload();});
 return {start,isRoute:viaMmd};
}
