type Api=<T>(path:string,opts?:RequestInit)=>Promise<T>;
type RequestRow={
 id:string;username:string;days:number;gb:number;total_toman:number;charge_toman?:number|null;
 status:string;receipt:boolean;rejection_reason?:string|null;
};
export type BillingSnapshot={card:string|null;holder:string|null;requests:RequestRow[]};
const captions:Record<string,string>={pending:'در انتظار بررسی',review:'نیازمند بررسی مدیر کل',applying:'در حال اعمال',approved:'تأیید شد',rejected:'رد شد',expired:'منقضی شد'};
const number=new Intl.NumberFormat('fa-IR');
const toman=(n:number)=>number.format(n)+' تومان';
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,copy?:string)=>{
 const node=document.createElement(tag);if(copy!==undefined)node.textContent=copy;return node;
};
const button=(copy:string,action:()=>void,style='ghost')=>{
 const node=make('button',copy);node.type='button';node.className=style;node.onclick=action;return node;
};
const cardDigits=(raw:string)=>raw.replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x06f0))
 .replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x0660)).replace(/[\s-]/g,'');
const message=(error:unknown)=>error instanceof Error?error.message:'درخواست انجام نشد.';
const field=(name:string,input:HTMLElement)=>{
 const label=make('label');label.className='field';
 label.append(make('span',name),input);return label;
};

export function createAvaBilling(host:HTMLElement,api:Api,path:string,canView:()=>boolean,refresh:()=>void,standalone=false){
 const disclosure=standalone?make('section'):make('details');disclosure.className='card ava-renewals';
 disclosure.append(make(standalone?'h2':'summary','تمدیدها و رسیدهای پرداخت'));
 const intro=make('p','کاربر پس از دریافت فاکتور، مبلغ را دستی واریز می‌کند. رسید و واریز را بررسی کن؛ آوامش پرداخت را تأیید بانکی نمی‌کند.');
 intro.className='help';
 const notice=make('p');notice.className='help';notice.setAttribute('role','status');
 const card=make('input');card.type='text';card.inputMode='numeric';card.autocomplete='off';card.maxLength=21;card.dir='ltr';card.required=true;
 const holder=make('input');holder.type='text';holder.autocomplete='off';holder.maxLength=100;holder.required=true;
 const form=make('form');form.className='form';
 const cardTitle=make('h3','کارت دریافت وجه');cardTitle.className='wide';
 const cardNotice=make('p','شماره کارت به مشتریان همین حساب برای پرداخت فاکتور نمایش داده می‌شود. رمز، CVV2 و تاریخ انقضا را وارد نکن.');
 cardNotice.className='wide help';
 const save=make('button','ذخیرهٔ کارت');save.type='submit';
 const actions=make('div');actions.className='wide actions';actions.append(save);
 form.append(cardTitle,cardNotice,field('شماره کارت (۱۶ رقم)',card),field('نام صاحب کارت',holder),actions);
 const list=make('div');
 const refreshButton=button('تازه‌سازی رسیدها',refresh);
 const filter=make('select');
 for(const [key,copy] of [['all','همهٔ وضعیت‌ها'],['pending','در انتظار بررسی'],['approved','تأییدشده'],['rejected','ردشده']])
  filter.add(new Option(copy,key));
 filter.onchange=renderRows;
 const search=make('input');search.type='search';search.placeholder='جست‌وجوی نام کاربری…';search.setAttribute('aria-label','جست‌وجوی درخواست‌های تمدید');
 search.oninput=renderRows;
 const toolbar=make('div');toolbar.className='ava-billing-toolbar';
 toolbar.append(field('جست‌وجو',search),field('فیلتر وضعیت',filter),refreshButton);
 disclosure.append(intro,notice,form,toolbar,list);

 const dialog=make('dialog');dialog.className='card ava-billing-dialog';
 const title=make('h2','بررسی رسید تمدید');
 const head=make('div');head.className='row';
 const dismiss=button('بستن',()=>clearDialog(true));
 head.append(title,dismiss);
 const details=make('p');details.className='help';
 const image=make('img');image.alt='عکس رسید پرداخت';image.hidden=true;
 const receiptState=make('p');receiptState.className='help';receiptState.setAttribute('role','status');
 const affordance=make('div');affordance.className='actions';
 const accept=button('تأیید و اعمال تمدید',()=>void approve(),'');
 const reject=button('نوشتن دلیل رد',()=>{rejectForm.hidden=false;reason.focus();},'ghost');
 affordance.append(accept,reject);
 const reason=make('textarea');reason.rows=3;reason.maxLength=500;reason.required=true;
 const rejectForm=make('form');rejectForm.hidden=true;
 const rejectSubmit=make('button','ثبت رد و ارسال دلیل');rejectSubmit.type='submit';rejectSubmit.className='danger';
 rejectForm.append(field('دلیل رد، قابل مشاهده برای مشتری',reason),rejectSubmit);
 dialog.append(head,details,receiptState,image,affordance,rejectForm);
 host.append(disclosure,dialog);host.hidden=true;
 let active:RequestRow|null=null,url='',epoch=0,busy=false,receiptReady=false,receiptAbort:AbortController|null=null;
 let current:BillingSnapshot|undefined,dirty=false,saving=false;
 function post<T>(data:object,signal?:AbortSignal){return api<T>(path,{method:'POST',body:JSON.stringify(data),signal});}
 function clearImage(){
  image.hidden=true;image.removeAttribute('src');if(url)URL.revokeObjectURL(url);url='';
  receiptReady=false;
 }
 function clearDialog(close:boolean){
  ++epoch;receiptAbort?.abort();receiptAbort=null;active=null;busy=false;
  clearImage();details.textContent='';receiptState.textContent='';reason.value='';rejectForm.hidden=true;
  if(close&&dialog.open)dialog.close();
 }
 dialog.addEventListener('close',()=>{if(!dialog.open)clearDialog(false);});
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 function setButtons(){
  const pending=active?.status==='pending';
  affordance.hidden=!pending;accept.disabled=busy||(!receiptReady&&active?.total_toman!==0);reject.disabled=busy;
  rejectSubmit.disabled=busy;dismiss.disabled=busy;
 }
 async function view(row:RequestRow){
  if(!canView()||!current||busy)return;
  clearDialog(false);active=row;const generation=epoch;
  details.textContent=summary(row);dialog.showModal();setButtons();
  if(!row.receipt){receiptState.textContent=row.total_toman===0?'فاکتور رایگان است و رسید لازم ندارد.':'برای این فاکتور تصویری ثبت نشده.';return;}
  receiptState.textContent='در حال دریافت تصویر…';
  const request=new AbortController();receiptAbort=request;
  try{
   const {image:encoded}=await post<{image:string}>({action:'billing_receipt',id:row.id},request.signal);
   if(!canView()||generation!==epoch||request.signal.aborted)return;
   if(typeof encoded!=='string'||encoded.length>2796204||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(encoded))
     throw Error('فرمت رسید معتبر نیست.');
   const raw=atob(encoded);
   if(raw.length>2097152)throw Error('تصویر رسید بیش از حد بزرگ است.');
   const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
   url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
   image.src=url;await image.decode();
   if(generation!==epoch||!canView())return;
   image.hidden=false;receiptReady=true;receiptState.textContent='';setButtons();
  }catch(error){if(canView()&&generation===epoch&&!request.signal.aborted){clearImage();receiptState.textContent=message(error);}}
 }
 function summary(row:RequestRow){
  const rates=typeof row.charge_toman==='number'?' · کسر از کیف پول: '+toman(row.charge_toman):'';
  return row.username+' · '+number.format(row.days)+' روز، '+number.format(row.gb)+' گیگ · مبلغ فاکتور: '+toman(row.total_toman)+rates;
 }
 async function approve(){
  if(!active||(!receiptReady&&active.total_toman!==0)||busy||active.status!=='pending'||!canView())return;
  const question=active.total_toman===0?'تمدید رایگان برای مشتری اعمال شود؟':'واریز '+toman(active.total_toman)+' را جداگانه بررسی کردی؟ با تأیید، تمدید اعمال می‌شود.';
  if(!window.confirm(question))return;
  await decide({action:'billing_accept',id:active.id},'تمدید تأیید شد.');
 }
 rejectForm.onsubmit=ev=>{
  ev.preventDefault();
  if(!active||active.status!=='pending'||busy||!canView())return;
  const why=reason.value.trim();if(!why){receiptState.textContent='دلیل رد را بنویس.';reason.focus();return;}
  void decide({action:'billing_reject',id:active.id,reason:why},'درخواست رد شد و دلیل برای مشتری ثبت شد.');
 };
 async function decide(body:object,success:string){
  const generation=epoch;busy=true;setButtons();
  try{
   await post(body);
   if(canView()&&generation===epoch){clearDialog(true);notice.textContent=success;refresh();}
  }catch(error){if(canView()&&generation===epoch)receiptState.textContent=message(error);}
  finally{if(generation===epoch){busy=false;setButtons();}}
 }
 form.oninput=()=>{dirty=true;};
 form.onsubmit=async ev=>{
  ev.preventDefault();if(!canView()||!current||saving)return;
  const digits=cardDigits(card.value),name=holder.value.trim();
  if(!/^\d{16}$/.test(digits)||!name){notice.textContent='شمارهٔ ۱۶ رقمی و نام صاحب کارت را وارد کن.';return;}
  if(!window.confirm('کارت با چهار رقم پایانی '+digits.slice(-4)+' برای فاکتورهای جدید این حساب ثبت شود؟'))return;
  saving=true;save.disabled=true;
  try{
   await post({action:'billing_card',card:digits,holder:name});
   if(canView()&&current){dirty=false;notice.textContent='کارت ذخیره شد.';refresh();}
  }catch(error){if(canView()&&current)notice.textContent=message(error);}
  finally{saving=false;save.disabled=false;}
 };
 function render(snapshot:BillingSnapshot|undefined){
  if(!snapshot){close();return;}
  current=snapshot;host.hidden=false;
  if(!dirty&&!saving){card.value=snapshot.card||'';holder.value=snapshot.holder||'';}
  renderRows();
  if(active&&!snapshot.requests.some(r=>r.id===active?.id&&r.status===active?.status))clearDialog(true);
 }
 function renderRows(){
  list.replaceChildren();
  if(!current)return;
  const q=search.value.trim().toLocaleLowerCase();
  const rows=current.requests.filter(row=>(filter.value==='all'||row.status===filter.value||
   (filter.value==='pending'&&(row.status==='review'||row.status==='applying')))
   &&(!q||`${row.username} ${row.rejection_reason||''}`.toLocaleLowerCase().includes(q)));
  if(!rows.length){
   const empty=make('p',filter.value==='all'&&!q?'فعلاً رسیدی برای این حساب ثبت نشده.':'فاکتوری با این فیلتر پیدا نشد.');
   empty.className='empty';
   list.append(empty);
  }
  for(const row of rows){
   const item=make('div');item.className='ava-billing-row';
   const copy=make('div');copy.className='ava-billing-copy';
   const badge=make('span',captions[row.status]||'نامشخص');
   badge.className='ava-billing-badge';badge.dataset.state=row.status;
   copy.append(badge,make('span',summary(row)));
   if(row.rejection_reason)copy.append(make('span','دلیل رد: '+row.rejection_reason));
   item.append(copy);
   if(row.receipt||row.status==='pending')item.append(button('بررسی فاکتور و رسید',()=>void view(row)));
   list.append(item);
  }
 }
 function close(){
  clearDialog(true);host.hidden=true;if(disclosure instanceof HTMLDetailsElement)disclosure.open=false;notice.textContent='';list.replaceChildren();form.reset();filter.value='all';search.value='';
  dirty=false;current=undefined;
 }
 return {render,close};
}

export function createAvaBillingPage(host:HTMLElement,status:HTMLElement,api:Api,canView:()=>boolean){
 const path='/api/v1/settings/ava-service/subscriptions';
 const billing=createAvaBilling(host,api,path,canView,()=>void open(),true);
 const retry=button('تلاش دوباره',()=>void open());retry.hidden=true;status.after(retry);
 let generation=0,request:AbortController|null=null;
 async function open(){
  if(!canView())return;
  request?.abort();request=new AbortController();
  const turn=++generation;
  retry.hidden=true;status.textContent='در حال دریافت فاکتورها…';
  try{
   const data=await api<{billing:BillingSnapshot|null}>(path+'?billing=1',{signal:request.signal});
   if(!canView()||turn!==generation)return;
   billing.render(data.billing??undefined);
   retry.hidden=!!data.billing;
   status.textContent=data.billing?'':'اتصال حساب مدیر کل پاسارگارد را بررسی کن.';
  }catch(error){if(canView()&&turn===generation){status.textContent=message(error);retry.hidden=false;}}
 }
 function close(){++generation;request?.abort();request=null;billing.close();retry.hidden=true;status.textContent='';}
 return {open,close};
}
