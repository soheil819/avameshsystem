import {createManagerUsers} from './ava-manager-users';
import {createManagerAppearance} from './ava-manager-appearance';
import {createAvaBilling, type BillingSnapshot} from './ava-billing';
import {createAvaTopups} from './ava-topups';
import {createExternalQueue} from './ava-external';
type Mode='wallet'|'external';
type Api=<T>(path:string,opts?:RequestInit)=>Promise<T>;
type Snapshot={
 mode?:Mode;
 wallet:({balance:number;held:number;rates:{gb:number;day:number}|null;sale:Record<string,number>|null;activity:{kind:string;amount:number;created:string}[]})|null;
 renewals:{id:number;username:string;status:string;requested_at:string}[];next_before:number|null;billing?:BillingSnapshot;
};
type Quote={charge:number;quote:number|null;balance:number};
const managerPath='/api/v1/ava-service/manager';
const rootPath='/api/v1/settings/ava-service/wallets';
const fmt=new Intl.NumberFormat('fa-IR');
const toman=(n:number)=>fmt.format(n)+' تومان';
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const post=<T>(api:Api,path:string,data:object)=>api<T>(path,{method:'POST',body:JSON.stringify(data)});
const msg=(e:unknown)=>e instanceof Error?e.message:'درخواست انجام نشد.';
const ts=(iso:string)=>{const d=new Date(iso.replace(' ','T')+(iso.includes('T')?'':'Z'));return Number.isNaN(+d)?'':d.toLocaleString('fa-IR');};
const states:Record<string,string>={pending:'در انتظار',applying:'در حال اعمال',review:'نیازمند بررسی مدیر کل',approved:'تأیید شد',rejected:'رد شد'};
const saleKeys=['retail_gb','retail_day'] as const;
function button(label:string,fn:()=>void){const e=document.createElement('button');e.type='button';e.textContent=label;e.onclick=fn;return e;}
function label(text:string){const span=document.createElement('span');span.textContent=text;return span;}
function formNumber(f:HTMLFormElement,k:string){return (f.elements.namedItem(k) as HTMLInputElement).valueAsNumber;}

export function createAvaManager(api:Api, logout:()=>void, reloadOnLogin?:()=>void) {
 const login=el<HTMLFormElement>('loginForm'), keyForm=el<HTMLFormElement>('avaManagerLoginForm');
 const view=el('avaManagerView'),key=el<HTMLInputElement>('avaManagerKey');
 const sale=el<HTMLFormElement>('avaManagerSale'), rows=el('avaManagerRenewals'),notice=el('avaManagerNotice');
 const prev=el<HTMLButtonElement>('avaManagerPrev'), next=el<HTMLButtonElement>('avaManagerNext');
 let back:(number|null)[]=[],cursor:number|null=null,following:number|null=null;
 let busy=false,version=0,epoch=0,active=false;
 const pages=['overview','users','renewals','wallet','pricing','settings'] as const;
 type Page=typeof pages[number];
 let page:Page='overview', mode:Mode|null=null;
 const tabs=Array.from(view.querySelectorAll<HTMLButtonElement>('[data-rep-nav]'));
 const content=Array.from(view.querySelectorAll<HTMLElement>('[data-rep-view]'));
 const title=el('avaRepTitle');
 const appearance=createManagerAppearance(()=>go('settings',true),()=>go('overview'));
 const billing=createAvaBilling(el('avaManagerBilling'),api,managerPath,()=>active&&page==='renewals',()=>void load(),true);
 const topups=createAvaTopups(el('avaManagerTopups'),api,managerPath,()=>active,false,()=>void load());
 const users=createManagerUsers(api,()=>active&&page==='users',()=>void load());
 const externalRoot=el('avaManagerExternal');
 const external=createExternalQueue(externalRoot,api,managerPath,()=>active&&mode==='external'&&page==='renewals');
 function layout(){
  const ext=mode==='external';
  for(const tab of tabs){
   if(['wallet','pricing'].includes(tab.dataset.repNav||''))tab.hidden=mode!=='wallet';
   if(tab.dataset.repNav==='renewals')tab.textContent=ext?'درخواست‌های افزایش':'تمدیدها و رسیدها';
  }
  el('avaRepWalletMetrics').hidden=mode!=='wallet';
  el('avaRepOverviewHelp').textContent=ext?'درخواست افزایش را از «کاربران من» ثبت کن. قبل از تأیید مدیر کل تغییری اعمال نمی‌شود.':
   'کاربرهای خودت، رسیدهای تمدید و وضعیت کیف پول از منوی پنل در دسترس‌اند.';
  el('avaManagerLegacy').hidden=ext;
  externalRoot.hidden=!ext;
  if(ext){billing.close();topups.close();}
  if(ext&&(page==='wallet'||page==='pricing'))go('overview',false,false);
  if(page==='renewals')title.textContent=ext?'درخواست‌های افزایش':'تمدیدها و رسیدها';
 }
 function go(next:Page,focus=false,refresh=true){
  if(!active||(mode!=='wallet'&&(next==='wallet'||next==='pricing')))return;
  page=next;
  for(const tab of tabs){
   const current=tab.dataset.repNav===next;
   tab.classList.toggle('active',current);
   if(current){tab.setAttribute('aria-current','page');title.textContent=tab.textContent;}
   else tab.removeAttribute('aria-current');
  }
  for(const panel of content)panel.hidden=panel.dataset.repView!==next;
  appearance.show(next==='settings');
  if(next!=='renewals'){billing.close();external.close();}
  if(refresh&&next==='renewals')void load();
  if(next==='users')users.reload();
  if(focus)title.focus({preventScroll:true});
 }
 for(const tab of tabs){
  const next=pages.find(candidate=>candidate===tab.dataset.repNav);
  if(next)tab.onclick=()=>go(next,true);
 }
 function resetLogin(){
  key.value='';keyForm.hidden=true;login.hidden=false;el('avaManagerLoginError').textContent='';
 }
 function close(){
  active=false;++version;++epoch;mode=null;layout();external.close();users.close();appearance.close();billing.close();topups.close();view.hidden=true;rows.replaceChildren();resetLogin();sale.reset();
  for(const id of ['avaManagerName','avaManagerBalance','avaManagerHeld','avaManagerWalletBalance','avaManagerWalletHeld','avaManagerRates','avaManagerActivity','avaManagerNotice'])el(id).replaceChildren();
 }
 el('avaSwitchLogin').onclick=()=>{const p=login.querySelector<HTMLInputElement>('input[type=password]');if(p)p.value='';login.hidden=true;keyForm.hidden=false;key.focus();};
 el('avaBackToLogin').onclick=resetLogin;
 el('avaManagerLogout').onclick=logout;
 keyForm.onsubmit=async ev=>{
  ev.preventDefault();
  const out=el('avaManagerLoginError');out.textContent='';
  const submit=keyForm.querySelector('button')!;submit.disabled=true;
  const value=key.value.trim();key.value='';
  try{
   const data=await post<{username:string}>(api,'/api/v1/auth/pasarguard',{key:value});
   if(reloadOnLogin)reloadOnLogin();else open(data.username);
  }catch(error){out.textContent=msg(error);}
  finally{submit.disabled=false;}
 };
 function open(name:string){
  el('loginView').hidden=true;el('app').hidden=true;keyForm.hidden=true;key.value='';
  view.hidden=false;active=true;++epoch;back=[];cursor=null;mode=null;layout();el('avaManagerName').textContent='ادمین پاسارگارد: '+name;
  appearance.open(name);go('overview',false,false);void load();
 }
 async function load(){
  if(!active)return;
  const token=++version;
  notice.textContent='در حال خواندن…';
  try{
   const data=await api<Snapshot>(managerPath+(cursor?'?before='+cursor:''));
   if(!active||token!==version)return;
   render(data);notice.textContent='';
  }catch(error){
   if(active&&token===version){rows.replaceChildren();billing.close();notice.textContent=msg(error);}
  }
 }
 function render(data:Snapshot){
  mode=data.mode??'wallet';layout();
  if(mode==='external'){
   rows.replaceChildren();
   if(page==='renewals')void external.load();
   return;
  }
  if(page==='renewals')billing.render(data.billing);
  if(!data.wallet)return;
  for(const id of ['avaManagerBalance','avaManagerWalletBalance'])el(id).textContent=toman(data.wallet.balance);
  for(const id of ['avaManagerHeld','avaManagerWalletHeld'])el(id).textContent=toman(data.wallet.held);
  const c=data.wallet.rates;
  el('avaManagerRates').textContent=c?'گیگ: '+toman(c.gb)+' | روز: '+toman(c.day):'هنوز تنظیم نشده';
  for(const name of saleKeys){
   const f=sale.elements.namedItem(name) as HTMLInputElement;
   f.min=String((name==='retail_gb'?c?.gb:c?.day)??0);
   if(document.activeElement!==f)f.value=data.wallet.sale?String(data.wallet.sale[name]):'';
  }
  const saleSubmit=sale.querySelector('button');if(saleSubmit)saleSubmit.disabled=c===null;
  const activity=el('avaManagerActivity');activity.replaceChildren();
  for(const event of data.wallet.activity){
   const li=document.createElement('li');
   const kind:Record<string,string>={credit:'شارژ',reserve:'رزرو تمدید',refund:'برگشت وجه',adjustment:'اصلاح موجودی',entitlement_debit:'هزینهٔ افزایش حجم یا زمان',entitlement_refund:'بازپرداخت کاهش',entitlement_reversal:'برگشت هزینهٔ تغییر ناموفق'};
   li.textContent=(kind[event.kind]||event.kind)+' · '+toman(event.amount)+' · '+ts(event.created);activity.append(li);
  }
  rows.replaceChildren();
  if(!data.renewals.length)rows.append(label('درخواستی برای کاربران تو در این صفحه نیست.'));
  for(const item of data.renewals){
   const row=document.createElement('div');row.className='ava-sub-row';
   row.append(label(item.username+' · '+(states[item.status]||'نامشخص')+' · '+ts(item.requested_at)));
   if(item.status==='pending'){
    const days=document.createElement('input'),gb=document.createElement('input');
    for(const [input,text,max] of [[days,'روز',366],[gb,'گیگ',10000]] as const){
     input.type='number';input.min='0';input.max=String(max);input.step='1';input.placeholder=text;input.setAttribute('aria-label',text);
    }
    const reject=button('رد',()=>void action(row,async()=>{if(!window.confirm('این درخواست رد شود؟'))return false;await post(api,managerPath,{action:'reject',id:item.id});return true;}));
    const approve=button('بررسی مبلغ و تأیید',()=>void action(row,async()=>{
     const authEpoch=epoch;
     const draft={days:days.value===''?0:days.valueAsNumber,gb:gb.value===''?0:gb.valueAsNumber};
     if(!days.checkValidity()||!gb.checkValidity()||!draft.days&&!draft.gb)throw Error('تعداد روز یا حجم را وارد کن.');
     const q=await post<Quote>(api,managerPath,{action:'quote',id:item.id,...draft});
     if(q.balance<q.charge)throw Error('موجودی کافی نیست. هزینه: '+toman(q.charge));
     if(!active||epoch!==authEpoch||!window.confirm(item.username+'\nکسر از کیف پول: '+toman(q.charge)+(q.quote!==null?'\nقیمت فروش: '+toman(q.quote):'')))return false;
     await post(api,managerPath,{action:'approve',id:item.id,expected:q.charge,...draft});return true;
    }));
    row.append(days,gb,approve,reject);
   }
   rows.append(row);
  }
  following=data.next_before;prev.hidden=!back.length;next.hidden=following===null;
 }
 async function action(row:HTMLElement,fn:()=>Promise<boolean>){
  if(!active||busy)return;
  busy=true;const authEpoch=epoch;
  const list=Array.from(row.querySelectorAll<HTMLButtonElement>('button'));list.forEach(b=>b.disabled=true);
  try{if(await fn()&&active&&epoch===authEpoch)await load();}catch(e){if(active&&epoch===authEpoch){const message=msg(e);await load();if(active&&epoch===authEpoch)notice.textContent=message;}}
  finally{busy=false;list.forEach(b=>b.disabled=false);}
 }
 sale.onsubmit=ev=>{
  ev.preventDefault();
  void action(sale,async()=>{
   await post(api,managerPath,{action:'sales',...Object.fromEntries(saleKeys.map(k=>[k,formNumber(sale,k)]))});
   return true;
  });
 };
 prev.onclick=()=>{if(!busy&&back.length){cursor=back.pop()??null;void load();}};
 next.onclick=()=>{if(!busy&&following!==null){back.push(cursor);cursor=following;void load();}};
 el('avaManagerReload').onclick=()=>{if(!busy){back=[];cursor=null;void load();if(page==='wallet')void topups.load();if(page==='users')users.reload();}};
 return {open,close};
}

export function createAvaWalletAdmin(api:Api,canView:()=>boolean,refreshAdmins:()=>void){
 const card=el<HTMLDetailsElement>('avaWalletAdmin'),notice=el('avaWalletAdminNotice'),
       rates=el<HTMLFormElement>('avaWalletRates'),credit=el<HTMLFormElement>('avaWalletCredit'),holds=el('avaWalletHolds');
 const topups=createAvaTopups(el('avaAdminTopups'),api,rootPath,canView,true,()=>{void load();refreshAdmins();});
 const requests=el<HTMLDetailsElement>('avaExternalAdmin');
 const external=createExternalQueue(requests,api,rootPath,()=>canView()&&requests.open,true);
 requests.ontoggle=()=>{if(requests.open)void external.load();else external.close();};
 let busy=false;
 async function load(){
  if(!canView()||!card.open)return;
  try{
   const r=await api<{rates:{gb:number;day:number}|null;holds:{renewal:number;admin:number;charge:number;status:string;username:string}[];adjustments?:{id:number;username:string;amount:number;state:string}[]}>(rootPath);
   if(!canView())return;
   for(const k of ['gb','day'] as const)(rates.elements.namedItem(k) as HTMLInputElement).value=r.rates?String(r.rates[k]):'';
   holds.replaceChildren();
   if(!r.holds.length&&!r.adjustments?.length)holds.append(label('عملیات نیازمند بررسی وجود ندارد.'));
   for(const row of r.holds){
    const div=document.createElement('div');div.className='ava-sub-row';
    div.append(label(row.username+' · '+toman(row.charge)+' · '+(states[row.status]||row.status)));
    for(const [action,text] of [['capture','ثبت تمدید انجام‌شده'],['refund','برگرداندن وجه']] as const){
     div.append(button(text,()=>void run(div,async()=>{
      if(!window.confirm(text+' برای '+row.username+'؟ فقط در صورت تطبیق با پاسارگارد اعمال می‌شود.'))return '';
      await post(api,rootPath,{action,id:row.renewal});return 'نتیجه ثبت شد.';
     })));
    }
    holds.append(div);
   }
   for(const row of r.adjustments||[]){
    const div=document.createElement('div');div.className='ava-sub-row';
    div.append(label(row.username+' · تغییر حجم یا زمان · '+toman(Math.abs(row.amount))));
    for(const [action,text] of [['adjust_capture','تأیید تغییر انجام‌شده'],['adjust_reverse','برگشت تغییر ناموفق']] as const){
     div.append(button(text,()=>void run(div,async()=>{
      if(!window.confirm(text+' برای '+row.username+'؟ پاسارگارد قبل از ثبت بررسی می‌شود.'))return '';
      await post(api,rootPath,{action,id:row.id});return 'نتیجه ثبت شد.';
     })));
    }
    holds.append(div);
   }
  }catch(e){if(canView())notice.textContent=msg(e);}
 }
 async function run(node:HTMLElement, fn:()=>Promise<string>){
  if(!canView()||busy)return;
  busy=true;const buttons=Array.from(node.querySelectorAll<HTMLButtonElement>('button'));buttons.forEach(b=>b.disabled=true);
  try{const result=await fn();if(result&&canView()){await load();notice.textContent=result;}}
  catch(e){if(canView())notice.textContent=msg(e);}
  finally{busy=false;buttons.forEach(b=>b.disabled=false);}
 }
 card.ontoggle=()=>void load();
 rates.onsubmit=ev=>{ev.preventDefault();void run(rates,async()=>{
  await post(api,rootPath,{action:'rates',gb:formNumber(rates,'gb'),day:formNumber(rates,'day')});
  return 'نرخ پایه ذخیره شد.';
 });};
 credit.onsubmit=ev=>{ev.preventDefault();void run(credit,async()=>{
  const username=String(new FormData(credit).get('username')||'').trim(),amount=formNumber(credit,'amount');
  if(!window.confirm('ثبت '+toman(amount)+' برای ادمین '+username+'؟'))return '';
  const reference=String(new FormData(credit).get('reference')||'').trim();
  const result=await post<{balance:number}>(api,rootPath,{action:'credit',username,amount,reference});
  credit.reset();return 'شارژ ثبت شد. موجودی: '+toman(result.balance);
 });};
 return {close(){card.open=false;requests.open=false;external.close();topups.close();rates.reset();credit.reset();holds.replaceChildren();notice.textContent='';}};
}

export type AdminWalletView={
 mode?:Mode;
 balance:number;held:number;
 rates:{gb:number;day:number}|null;
 custom:{gb:number;day:number}|null;
};
type EditableAdmin={id:number;username:string;wallet:AdminWalletView};

export function createAdminWalletEditor(api:Api,canView:()=>boolean,refresh:()=>void){
 const dialog=el<HTMLDialogElement>('avaAdminWalletEditor'),form=el<HTMLFormElement>('avaAdminWalletForm');
 const submit=el<HTMLButtonElement>('avaAdminWalletSave'),notice=el('avaAdminWalletStatus');
 const field=(k:string)=>form.elements.namedItem(k) as HTMLInputElement;
 const modeInput=form.elements.namedItem('mode') as HTMLSelectElement;
 const fieldsBox=el<HTMLFieldSetElement>('avaAdminWalletFields');
 let selected:EditableAdmin|null=null,busy=false,reference:string|null=null;
 function applyFields(){
  const current=selected?.wallet.mode??'wallet';
  const editWallet=current==='wallet'&&modeInput.value==='wallet';
  fieldsBox.hidden=!editWallet;fieldsBox.disabled=!editWallet||busy;
  field('gb').disabled=field('day').disabled=!field('custom').checked||busy;
  modeInput.disabled=busy;
  submit.textContent=modeInput.value!==current?'ثبت نوع نماینده':'ثبت تغییرات';
  submit.hidden=!editWallet&&modeInput.value===current;
  if(selected)el('avaAdminWalletInfo').textContent=modeInput.value!==current?
    'فقط نوع حساب تغییر می‌کند؛ موجودی و تعرفه‌های قبلی دست‌نخورده می‌مانند.':
    editWallet?'موجودی: '+toman(selected.wallet.balance)+' · مسدود: '+toman(selected.wallet.held):
    'این نماینده فقط می‌تواند درخواست افزایش حجم یا زمان ثبت کند.';
 }
 function close(){
  if(dialog.open)dialog.close();
  selected=null;reference=null;form.reset();notice.textContent='';
 }
 dialog.addEventListener('close',()=>{if(!dialog.open){selected=null;reference=null;form.reset();notice.textContent='';}});
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 el('avaAdminWalletClose').onclick=()=>{if(!busy)close();};
 field('custom').onchange=applyFields;modeInput.onchange=applyFields;
 form.oninput=()=>{if(!busy)reference=null;};
 const open=(admin:EditableAdmin)=>{
  if(!canView()||busy)return;
  selected=admin;reference=null;notice.textContent='';
  el('avaAdminWalletTitle').textContent='تنظیمات نماینده: '+admin.username;
  modeInput.value=admin.wallet.mode??'wallet';
  field('target').value=String(admin.wallet.balance);
  field('custom').checked=admin.wallet.custom!==null;
  field('gb').value=admin.wallet.rates===null?'':String(admin.wallet.rates.gb);
  field('day').value=admin.wallet.rates===null?'':String(admin.wallet.rates.day);
  applyFields();dialog.showModal();
 };
 form.onsubmit=async ev=>{
  ev.preventDefault();
  const admin=selected;
  if(!admin||!canView()||busy)return;
  const previous=admin.wallet.mode??'wallet', selectedMode=modeInput.value;
  if(selectedMode!==previous){
   if(!window.confirm('نوع حساب '+admin.username+' تغییر کند؟'))return;
   busy=true;submit.disabled=true;applyFields();notice.textContent='در حال ثبت…';
   try{
    await post(api,rootPath,{action:'configure_mode',id:admin.id,username:admin.username,mode:selectedMode,expected_mode:previous});
    if(canView()&&selected===admin){close();refresh();}
   }catch(e){if(selected===admin&&canView())notice.textContent=msg(e);}
   finally{busy=false;submit.disabled=false;applyFields();}
   return;
  }
  if(previous!=='wallet')return;
  const target=field('target').valueAsNumber;
  const rates=field('custom').checked?{gb:field('gb').valueAsNumber,day:field('day').valueAsNumber}:null;
  if(!Number.isSafeInteger(target)||target<0||(rates&&Object.values(rates).some(x=>!Number.isSafeInteger(x)||x<0))){
   notice.textContent='موجودی و نرخ‌ها باید عدد صحیح صفر یا بیشتر باشن.';return;
  }
  if(!window.confirm('ثبت تنظیمات '+admin.username+'؟\nموجودی جدید: '+toman(target)+(rates?'\nتعرفهٔ اختصاصی: '+toman(rates.gb)+' برای هر گیگ، '+toman(rates.day)+' برای هر روز':'\nاستفاده از تعرفهٔ پیش‌فرض')) )return;
  reference=reference??crypto.randomUUID();
  busy=true;submit.disabled=true;
  const fields=['target','custom'];fields.forEach(k=>field(k).disabled=true);applyFields();
  notice.textContent='در حال ثبت…';
  try{
   const updated=await post<AdminWalletView>(api,rootPath,{action:'configure_admin',id:admin.id,username:admin.username,
    target,expected:admin.wallet.balance,rates,expected_rates:admin.wallet.custom,reference});
   if(!canView()||selected!==admin)return;
   selected={...admin,wallet:updated};reference=null;close();refresh();
  }catch(e){if(selected===admin&&canView())notice.textContent=msg(e);}
  finally{busy=false;submit.disabled=false;fields.forEach(k=>field(k).disabled=false);applyFields();}
 };
 return {open,close};
}
