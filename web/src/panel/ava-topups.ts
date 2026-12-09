type Api=<T>(path:string,opts?:RequestInit)=>Promise<T>;
type Topup={id:string;amount:number;status:'pending'|'approved'|'rejected';created_at:string;has_receipt:boolean;reason:string|null;username?:string};
type Topups={card:string|null;holder:string|null;requests:Topup[]};
const maxJpeg=2*1024*1024;
const maxInput=12*1024*1024;
const maxAmount=1_000_000_000_000;
const fmt=new Intl.NumberFormat('fa-IR');
const amountText=(n:number)=>fmt.format(n)+' تومان';
const labels={pending:'در انتظار بررسی',approved:'تأیید شد',rejected:'رد شد'} as const;
const element=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{
 const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;
};
const button=(text:string,fn:()=>void,style='ghost')=>{
 const node=element('button',text);node.type='button';node.className=style;node.onclick=fn;return node;
};
const help=(text='')=>{const node=element('p',text);node.className='help';return node;};
const status=()=>{const node=help();node.setAttribute('role','status');return node;};
const field=(name:string,input:HTMLElement)=>{
 const label=element('label');label.className='field';
 label.append(element('span',name),input);return label;
};
function parsedAmount(value:string){
 const ascii=value.trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x06f0))
  .replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x0660)).replace(/[٬,]/g,',');
 if(!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(ascii))return 0;
 const n=Number(ascii.replace(/,/g,''));
 return Number.isSafeInteger(n)&&n>=1&&n<=maxAmount?n:0;
}
const dateFmt=new Intl.DateTimeFormat('fa-IR',{dateStyle:'medium',timeStyle:'short'});
function dateText(value:string){
 const normalized=value.includes('T')?value:value.replace(' ','T')+'Z';
 const d=new Date(normalized);return Number.isFinite(+d)?dateFmt.format(d):'';
}
async function encodeReceipt(file:File){
 if(!file.size||file.size>maxInput)throw Error('تصویر باید حداکثر ۱۲ مگابایت باشد.');
 const b=new Uint8Array(await file.slice(0,8).arrayBuffer());
 const jpeg=b[0]===255&&b[1]===216&&b[2]===255;
 const png=[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v);
 if(!jpeg&&!png)throw Error('فقط تصویر JPEG یا PNG پذیرفته می‌شود.');
 const src=URL.createObjectURL(new Blob([file],{type:jpeg?'image/jpeg':'image/png'}));
 try{
  const bitmap=element('img');bitmap.src=src;await bitmap.decode();
  const width=bitmap.naturalWidth,height=bitmap.naturalHeight;
  if(!width||!height||width*height>36_000_000)throw Error('ابعاد تصویر بیش از حد بزرگ است.');
  const canvas=element('canvas'),scale=Math.min(1,1600/Math.max(width,height));
  canvas.width=Math.max(1,Math.floor(width*scale));canvas.height=Math.max(1,Math.floor(height*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('آماده‌سازی تصویر ممکن نیست.');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const quality of [.91,.78,.62]){
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
   if(blob?.type==='image/jpeg'&&blob.size>0&&blob.size<=maxJpeg)return blob;
  }
  throw Error('اندازهٔ تصویر رسید باید حداکثر ۲ مگابایت باشد.');
 }finally{URL.revokeObjectURL(src);}
}
function asBase64(blob:Blob){
 return new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();reader.onerror=()=>reject(Error('خواندن تصویر ممکن نیست.'));
  reader.onload=()=>{
   const value=reader.result;
   if(typeof value==='string'&&value.startsWith('data:image/jpeg;base64,'))resolve(value.slice(23));
   else reject(Error('خواندن تصویر ممکن نیست.'));
  };
  reader.readAsDataURL(blob);
 });
}
function receiptBlob(encoded:string){
 if(typeof encoded!=='string'||encoded.length>2796204||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(encoded))
  throw Error('فرمت رسید معتبر نیست.');
 const raw=atob(encoded);
 if(raw.length>maxJpeg)throw Error('تصویر رسید بیش از حد بزرگ است.');
 return new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'image/jpeg'});
}
const errorText=(e:unknown)=>e instanceof Error?e.message:'درخواست انجام نشد.';

export function createAvaTopups(host:HTMLElement,api:Api,path:string,canView:()=>boolean,owner:boolean,onChanged:()=>void){
 const box=element('details');box.className='card ava-renewals ava-topups';
 const heading=element('summary',owner?'درخواست‌های شارژ نمایندگان':'درخواست شارژ کیف پول');
 const note=help(owner?'رسید را با واریز بانکی تطبیق بده. تأیید، مبلغ ثبت‌شده را به کیف پول همان نماینده اضافه می‌کند.'
  :'مبلغ واریز دستی را به تومان وارد کن و عکس رسید را بفرست. کیف پول فقط بعد از تأیید مدیر کل شارژ می‌شود.');
 const notice=status(),cardInfo=help(),list=element('div');
 const refresh=button('تازه‌سازی درخواست‌ها',()=>void load());
 const amount=element('input');amount.type='text';amount.inputMode='numeric';amount.dir='ltr';amount.required=true;amount.maxLength=21;amount.autocomplete='off';
 const picker=element('input');picker.type='file';picker.accept='image/jpeg,image/png';picker.required=true;
 const form=element('form');form.className='form';
 const submit=element('button','ارسال درخواست شارژ');submit.type='submit';submit.disabled=true;
 const preview=element('img');preview.alt='پیش‌نمایش رسید شارژ';preview.hidden=true;
 const formActions=element('div');formActions.className='wide actions';formActions.append(submit);
 preview.className='wide ava-topup-preview';
 form.append(field('مبلغ واریزی (تومان)',amount),field('تصویر رسید (JPEG یا PNG)',picker),preview,formActions);
 box.append(heading,note,notice);
 if(!owner)box.append(cardInfo,form);
 box.append(refresh,list);
 host.append(box);

 const dialog=element('dialog');dialog.className='card ava-billing-dialog';
 const title=element('h2','رسید شارژ نماینده');
 const header=element('div');header.className='row';
 const dismiss=button('بستن',()=>clearReview(true));
 header.append(title,dismiss);
 const detail=help(), reviewNotice=status(), proof=element('img');proof.alt='رسید واریز نماینده';proof.hidden=true;
 const reviewActions=element('div');reviewActions.className='actions';
 const accept=button('تأیید و شارژ کیف پول',()=>void decide(true),'');accept.disabled=true;
 const reason=element('textarea');reason.rows=3;reason.maxLength=500;reason.required=true;
 const rejectForm=element('form');rejectForm.hidden=true;
 const reject=button('رد درخواست',()=>{rejectForm.hidden=false;reason.focus();});
 const rejectSubmit=element('button','ثبت دلیل رد');rejectSubmit.type='submit';rejectSubmit.className='danger';
 reviewActions.append(accept,reject);
 rejectForm.append(field('دلیل رد، قابل مشاهده برای نماینده',reason),rejectSubmit);
 dialog.append(header,detail,reviewNotice,proof,reviewActions,rejectForm);
 if(owner)host.append(dialog);

 let epoch=0,selection=0,busy=false,preparing=false,ready=false,reviewReady=false;
 let draft:Blob|null=null,previewUrl='',reviewUrl='',selected:Topup|null=null;
 let query:AbortController|null=null,reviewRequest:AbortController|null=null;
 const live=(turn:number)=>canView()&&box.open&&turn===epoch;
 const post=<T>(data:object,signal?:AbortSignal)=>api<T>(path,{method:'POST',body:JSON.stringify(data),signal});
 function setButtons(){
  submit.disabled=!ready||!draft||busy||preparing;amount.disabled=busy;picker.disabled=busy;
  accept.disabled=busy||!reviewReady;reject.disabled=busy;rejectSubmit.disabled=busy;dismiss.disabled=busy;
 }
 function clearPreview(){
  ++selection;draft=null;preview.hidden=true;preview.removeAttribute('src');
  if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';preparing=false;setButtons();
 }
 function clearReview(close:boolean){
  reviewRequest?.abort();reviewRequest=null;selected=null;detail.textContent='';reviewNotice.textContent='';reason.value='';rejectForm.hidden=true;
  reviewReady=false;proof.hidden=true;proof.removeAttribute('src');if(reviewUrl)URL.revokeObjectURL(reviewUrl);reviewUrl='';
  if(close&&dialog.open)dialog.close();setButtons();
 }
 dialog.onclose=()=>{if(!dialog.open)clearReview(false);};
 dialog.oncancel=e=>{if(busy)e.preventDefault();};
 function reset(){
  ++epoch;query?.abort();query=null;busy=false;ready=false;clearPreview();clearReview(true);
  form.reset();list.replaceChildren();cardInfo.replaceChildren();notice.textContent='';
 }
 function close(){box.open=false;reset();}
 box.ontoggle=()=>{if(box.open&&canView())void load();else reset();};
 async function load(keepMessage=false){
  if(!canView()||!box.open)return;
  const turn=epoch;query?.abort();const req=new AbortController();query=req;
  refresh.disabled=true;
  if(!keepMessage)notice.textContent='در حال دریافت درخواست‌ها…';
  try{
   const {topups}=await api<{topups:Topups}>(path+'?topups=1',{signal:req.signal});
   if(!live(turn)||req.signal.aborted)return;
   if(!topups||!Array.isArray(topups.requests))throw Error('درخواست‌ها در دسترس نیستند.');
   ready=true;setButtons();
   if(!owner){
    const digits=topups.card;
    if(digits&&/^[0-9]{16}$/.test(digits)){
     const number=element('bdi',digits.replace(/(.{4})(?!$)/g,'$1 '));number.dir='ltr';
     cardInfo.replaceChildren('کارت دریافت وجه مدیر کل: ',number,topups.holder?' · '+topups.holder:'');
    }else cardInfo.textContent='کارت مدیر کل نمایش داده نمی‌شود؛ پیش از واریز اطلاعات پرداخت را از مدیر کل بگیر.';
   }
   render(topups.requests);
   if(!keepMessage)notice.textContent='';
  }catch(e){if(live(turn)&&!req.signal.aborted)notice.textContent=errorText(e);}
  finally{if(query===req){query=null;refresh.disabled=false;}}
 }
 function render(rows:Topup[]){
  list.replaceChildren();
  if(!rows.length)list.append(help('درخواست شارژی ثبت نشده.'));
  for(const row of rows){
   const item=element('div');item.className='ava-billing-row';
   const copy=element('div');copy.className='ava-billing-copy';
   const badge=element('span',labels[row.status]||'وضعیت نامشخص');badge.className='ava-billing-badge';badge.dataset.state=row.status;
   const details=[owner?row.username:null,amountText(row.amount),dateText(row.created_at)].filter(Boolean);
   copy.append(element('p',details.join(' · ')),badge);
   if(row.reason)copy.append(help(row.reason));
   item.append(copy);
   if(owner&&row.has_receipt)item.append(button(row.status==='pending'?'بررسی رسید':'مشاهدهٔ رسید',()=>void inspect(row)));
   list.append(item);
  }
 }
 picker.onchange=async()=>{
  clearPreview();const file=picker.files?.[0];if(!file)return;
  const turn=epoch,choice=selection;preparing=true;setButtons();notice.textContent='آماده‌سازی تصویر…';
  try{
   const jpeg=await encodeReceipt(file);
   if(!live(turn)||selection!==choice)return;
   draft=jpeg;previewUrl=URL.createObjectURL(draft);preview.src=previewUrl;preview.hidden=false;notice.textContent='';
  }catch(e){
   if(live(turn)&&selection===choice){picker.value='';notice.textContent=errorText(e);}
  }finally{if(live(turn)&&selection===choice){preparing=false;setButtons();}}
 };
 form.onsubmit=async e=>{
  e.preventDefault();
  if(owner||!canView()||!box.open||!ready||!draft||busy||preparing)return;
  const value=parsedAmount(amount.value);
  if(!value){notice.textContent='مبلغ را به تومان و به‌صورت عدد صحیح مثبت وارد کن.';amount.focus();return;}
  if(!window.confirm('درخواست شارژ '+amountText(value)+' با این رسید به مدیر کل ارسال شود؟'))return;
  const turn=epoch,receipt=draft;busy=true;setButtons();notice.textContent='در حال ارسال درخواست…';
  try{
   const image=await asBase64(receipt);
   if(!live(turn))return;
   await post({action:'topup_submit',amount:value,image});
   if(live(turn)){form.reset();clearPreview();notice.textContent='درخواست به مدیر کل ارسال شد.';void load(true);onChanged();}
  }catch(e){if(live(turn))notice.textContent=errorText(e);}
  finally{if(live(turn)){busy=false;setButtons();}}
 };
 async function inspect(row:Topup){
  if(!owner||!canView()||!box.open||busy||!row.has_receipt)return;
  clearReview(false);selected=row;
  const turn=epoch,req=new AbortController();reviewRequest=req;
  detail.textContent=[row.username,amountText(row.amount),dateText(row.created_at)].filter(Boolean).join(' · ');
  reviewActions.hidden=row.status!=='pending';dialog.showModal();reviewNotice.textContent='در حال دریافت تصویر…';
  try{
   const {image}=await post<{image:string}>({action:'topup_receipt',id:row.id},req.signal);
   if(!live(turn)||req.signal.aborted||selected!==row)return;
   reviewUrl=URL.createObjectURL(receiptBlob(image));proof.src=reviewUrl;await proof.decode();
   if(!live(turn)||req.signal.aborted||selected!==row)return;
   proof.hidden=false;reviewReady=true;setButtons();reviewNotice.textContent='';
  }catch(e){if(live(turn)&&!req.signal.aborted)reviewNotice.textContent=errorText(e);}
 }
 async function decide(approve:boolean){
  if(!owner||!canView()||!box.open||busy||!selected||selected.status!=='pending'||(approve&&!reviewReady))return;
  const why=reason.value.trim();if(!approve&&!why){reason.focus();return;}
  if(approve&&!window.confirm('واریز '+amountText(selected.amount)+' را بررسی کردی؟ با تأیید، کیف پول این نماینده شارژ می‌شود.'))return;
  const turn=epoch,id=selected.id;busy=true;setButtons();
  try{
   await post(approve?{action:'topup_approve',id}:{action:'topup_reject',id,reason:why});
   if(live(turn)){clearReview(true);notice.textContent=approve?'کیف پول نماینده شارژ شد.':'درخواست رد شد.';void load(true);onChanged();}
  }catch(e){if(live(turn))reviewNotice.textContent=errorText(e);}
  finally{if(live(turn)){busy=false;setButtons();}}
 }
 rejectForm.onsubmit=e=>{e.preventDefault();void decide(false);};
 return {close,load};
}
