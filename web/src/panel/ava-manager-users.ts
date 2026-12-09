type Api=<T>(path:string,opts?:RequestInit)=>Promise<T>;
type User={id:number;username:string;status:string;used_bytes:number|null;limit_bytes:number|null;expires_at:string|null;can_reduce:boolean};
type Users={mode?:'wallet'|'external';items:User[];total:number;next_offset:number|null};
type Fee={amount:number;balance:number;anchor:number;check:string};
const path='/api/v1/ava-service/manager';
const fmt=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:2});
const toman=(n:number)=>fmt.format(n)+' تومان';
const states:Record<string,string>={active:'فعال',disabled:'غیرفعال',limited:'حجم تمام شده',expired:'منقضی',on_hold:'در انتظار'};
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const post=<T>(api:Api,obj:object)=>api<T>(path,{method:'POST',body:JSON.stringify(obj)});
const errorText=(e:unknown)=>e instanceof Error?e.message:'درخواست انجام نشد.';
function info(user:User){
 const exp=user.expires_at?new Date(user.expires_at):null;
 const volume=user.limit_bytes===0?'نامحدود':user.limit_bytes===null||user.used_bytes===null?'نامشخص':
   fmt.format(Math.max(user.limit_bytes-user.used_bytes,0)/1073741824)+' گیگ';
 const date=exp&&!Number.isNaN(+exp)?exp.toLocaleDateString('fa-IR'):'بدون انقضا';
 return (states[user.status]||'نامشخص')+' · حجم باقی‌مانده: '+volume+' · انقضا: '+date;
}

export function createManagerUsers(api:Api,canView:()=>boolean,onWalletChange:()=>void){
 const rows=el('avaManagerUsers'),message=el('avaManagerUserStatus');
 const prev=el<HTMLButtonElement>('avaManagerUsersPrev'), next=el<HTMLButtonElement>('avaManagerUsersNext');
 const dialog=el<HTMLDialogElement>('avaUserAdjustment'),form=el<HTMLFormElement>('avaUserAdjustmentForm');
 const submit=el<HTMLButtonElement>('avaUserAdjustmentSubmit'),closeButton=el<HTMLButtonElement>('avaUserAdjustmentClose');
 const note=el('avaUserAdjustmentNotice');
 const direction=form.elements.namedItem('direction') as HTMLSelectElement;
 const gb=form.elements.namedItem('gb') as HTMLInputElement,days=form.elements.namedItem('days') as HTMLInputElement;
 let offset=0,after:number|null=null,trail:number[]=[];
 let generation=0,busy=false,user:User|null=null,nonce:string|null=null,external=false;
 async function load(target=offset,history=trail){
  if(!canView())return;
  const token=++generation;
  prev.disabled=next.disabled=true;
  message.textContent='در حال خواندن کاربران…';
  try{
   const data=await api<Users>(path+'/users?offset='+target);
   if(token!==generation||!canView())return;
   offset=target;after=data.next_offset;trail=history;
   external=data.mode==='external';
   el('avaRepUsersHelp').textContent=external?'فقط درخواست افزایش ثبت می‌شود. تغییر بعد از تأیید مدیر کل اعمال می‌شود.':'افزایش از کیف پول کسر می‌شود. کاهش فقط از حجم یا زمان باقی‌مانده خریدهای آوامش است و با همان قیمت خرید به کیف پول برمی‌گردد.';
   rows.replaceChildren();
   for(const u of data.items){
    const row=document.createElement('div');row.className='ava-sub-row ava-admin-wallet-row';
    const name=document.createElement('bdi');name.textContent=u.username;
    const desc=document.createElement('span');desc.className='help';desc.textContent=info(u);
    const b=document.createElement('button');b.type='button';b.className='ghost';b.textContent=external?'درخواست افزایش':'تغییر حجم و زمان';
    b.setAttribute('aria-label',b.textContent+' '+u.username);
    b.disabled=!['active','expired','limited'].includes(u.status);
    b.onclick=()=>open(u);
    row.append(name,desc,b);rows.append(row);
   }
   message.textContent=data.items.length?fmt.format(target+1)+' تا '+fmt.format(target+data.items.length)+' از '+fmt.format(data.total):'کاربری در این صفحه نیست.';
   prev.hidden=!trail.length;next.hidden=after===null;
  }catch(e){if(token===generation&&canView()){rows.replaceChildren();message.textContent=errorText(e);}}
  finally{if(token===generation){prev.disabled=next.disabled=false;}}
 }
 function open(item:User){
  if(!canView()||busy)return;
  user=item;nonce=null;form.reset();direction.value='add';
  direction.options[1].disabled=external||!item.can_reduce;
  el('avaUserAdjustmentDirection').hidden=external;
  submit.textContent=external?'ارسال درخواست به مدیر کل':'محاسبهٔ مبلغ و تأیید تغییر';
  el('avaUserAdjustmentTitle').textContent='حجم و زمان '+item.username;
  el('avaUserAdjustmentInfo').textContent=info(item)+(external?' · پس از تأیید مدیر کل اعمال می‌شود.':item.can_reduce?'':' · کاهش برای این کاربر در دسترس نیست.');
  note.textContent='';dialog.showModal();
 }
 function close(){
  ++generation;
  user=null;nonce=null;form.reset();note.textContent='';
  if(dialog.open)dialog.close();
 }
 closeButton.onclick=()=>{if(!busy){user=null;nonce=null;dialog.close();}};
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();else{user=null;nonce=null;}});
 form.oninput=()=>{if(!busy)nonce=null;};
 form.onsubmit=async ev=>{
  ev.preventDefault();const subject=user;
  if(!subject||!canView()||busy)return;
  const params={id:subject.id,direction:direction.value,gb:gb.valueAsNumber,days:days.valueAsNumber};
  if(!params.gb&&!params.days){note.textContent='برای حجم یا زمان، عددی بیشتر از صفر وارد کن.';return;}
  if(params.direction==='remove'&&!subject.can_reduce)return;
  busy=true;[direction,gb,days,submit,closeButton].forEach(e=>e.disabled=true);
  try{
   if(external){
    nonce=nonce??crypto.randomUUID();
    note.textContent='در حال ثبت درخواست…';
    await post(api,{action:'request_increase',id:params.id,gb:params.gb,days:params.days,nonce});
    if(!canView()||user!==subject)return;
    close();message.textContent='درخواست ثبت شد. تا تأیید مدیر کل تغییری اعمال نمی‌شود.';return;
   }
   note.textContent='در حال محاسبه…';
   const q=await post<Fee>(api,{action:'quote_adjust',...params});
   if(!canView()||user!==subject)return;
   if(q.amount>q.balance){note.textContent='موجودی کافی نیست. هزینه: '+toman(q.amount);return;}
   const action=params.direction==='add'?'افزایش':'کاهش';
   const price=q.amount>0?'کسر از کیف پول: '+toman(q.amount):q.amount<0?'برگشت به کیف پول: '+toman(-q.amount):'بدون هزینه';
   if(!window.confirm(action+' برای '+subject.username+'\n'+price+'؟')){note.textContent=price;return;}
   nonce=nonce??crypto.randomUUID();
   const r=await post<{status:string}>(api,{action:'apply_adjust',...params,nonce,anchor:q.anchor,check:q.check});
   if(!canView()||user!==subject)return;
   close();
   await load();
   if(canView())message.textContent=r.status==='applied'?'تغییر ثبت شد.':'نتیجهٔ قبلی بررسی و برگردانده شد.';
   onWalletChange();
  }catch(e){if(user===subject&&canView()){note.textContent=errorText(e);onWalletChange();}}
  finally{busy=false;[direction,gb,days,submit,closeButton].forEach(e=>e.disabled=false);}
 };
 prev.onclick=()=>{if(trail.length)void load(trail[trail.length-1],trail.slice(0,-1));};
 next.onclick=()=>{if(after!==null)void load(after,[...trail,offset]);};
 return {reload:()=>void load(0,[]),close(){close();rows.replaceChildren();message.textContent='';prev.hidden=next.hidden=true;offset=0;trail=[];after=null;}};
}
