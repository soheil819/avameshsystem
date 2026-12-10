import {selectCopyField,tryCopyText} from './clipboard';
import {avaSubscriptionUrl,paintAvaSubscriptionQr} from './ava-subscription-qr';

type Api=<T>(path:string, options?:RequestInit)=>Promise<T>;
type Snapshot = {paid_mode?:boolean;renewals:{id:number;username:string;status:string;direct?:boolean}[]};
const path='/api/v1/settings/ava-service/subscriptions';
const toman=(n:number)=>new Intl.NumberFormat('fa-IR').format(n)+' تومان';
const statusLabels:Record<string,string>={pending:'در انتظار تأیید',applying:'در حال اعمال',review:'نیازمند بررسی',approved:'تمدید شد',rejected:'رد شد'};

export function createAvaSubscriptions(api:Api, canView:()=>boolean) {
  const section=document.querySelector<HTMLElement>('#pasarGuardDirectory-users')!;
  const notice=section.querySelector<HTMLElement>('#avaImportNotice')!;
  const queue=section.querySelector<HTMLElement>('#avaRenewalList')!;
  const refresh=section.querySelector<HTMLButtonElement>('#avaRefreshRequests')!;
  const dialog=section.querySelector<HTMLDialogElement>('#avaQrDialog')!;
  const dialogStatus=document.createElement('p');
  dialogStatus.className='help';
  dialogStatus.id='avaQrCopyStatus';
  dialogStatus.setAttribute('role','status');
  dialog.querySelector('.actions')?.before(dialogStatus);
  const field=section.querySelector<HTMLInputElement>('#avaRowLink')!;
  const canvas=section.querySelector<HTMLCanvasElement>('#avaQrCanvas')!;
  const copy=section.querySelector<HTMLButtonElement>('#avaQrCopy')!;
  const download=section.querySelector<HTMLButtonElement>('#avaQrDownload')!;
  const close=section.querySelector<HTMLButtonElement>('#avaQrClose')!;
  let pendingLink:AbortController|null=null;
  let generation=0, handlingRenewal=false, dialogVersion=0;
  const manualCopy='کپی خودکار نشد؛ لینک انتخاب شده. با ⌘C یا Ctrl+C کپی کن.';
  const pricing=section.querySelector<HTMLDetailsElement>('#avaDirectPricing')!;
  const priceForm=section.querySelector<HTMLFormElement>('#avaDirectPricingForm')!;
  const priceStatus=section.querySelector<HTMLElement>('#avaDirectPricingStatus')!;
  const savePrice=priceForm.querySelector<HTMLButtonElement>('button')!;
  const priceField=(key:string)=>priceForm.elements.namedItem(key) as HTMLInputElement;
  let pricingVersion=0, savingPrice=false;
  async function loadPricing(){
    if(!canView()||!pricing.open||savingPrice)return;
    const turn=++pricingVersion;
    savePrice.disabled=true;priceStatus.textContent='در حال خواندن تعرفه…';
    try{
      const data=await api<{rates:{gb:number;day:number}|null;username:string}>(path+'?direct-pricing=1');
      if(!canView()||turn!==pricingVersion||!pricing.open)return;
      for(const key of ['gb','day'] as const)priceField(key).value=data.rates?String(data.rates[key]):'';
      priceStatus.textContent='مالک حساب‌ها در پاسارگارد: '+data.username;
      savePrice.disabled=false;
    }catch(error){if(canView()&&turn===pricingVersion&&pricing.open)priceStatus.textContent=error instanceof Error?error.message:'دریافت تعرفه ممکن نشد.';}
  }
  pricing.ontoggle=()=>{if(pricing.open)void loadPricing();};
  priceForm.onsubmit=async ev=>{
    ev.preventDefault();
    if(!canView()||savePrice.disabled||savingPrice)return;
    const gb=priceField('gb').valueAsNumber,day=priceField('day').valueAsNumber;
    if(![gb,day].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e12))return;
    if(!window.confirm('تعرفهٔ مشتریان مستقیم ذخیره شود؟ هر گیگ '+toman(gb)+'؛ هر روز '+toman(day)))return;
    const turn=pricingVersion;
    savingPrice=true;savePrice.disabled=true;
    try{
      await post({action:'direct_rates',gb,day});
      if(canView()&&turn===pricingVersion){priceStatus.textContent='تعرفهٔ مشتریان مستقیم ذخیره شد.';void loadRenewals();}
    }catch(error){if(canView()&&turn===pricingVersion)priceStatus.textContent=error instanceof Error?error.message:'ذخیره نشد.';}
    finally{
      savingPrice=false;
      if(canView()&&turn===pricingVersion)savePrice.disabled=false;
      else if(canView()&&pricing.open)void loadPricing();
    }
  };

  const post=<T>(body:Record<string,unknown>,sig?:AbortSignal)=>api<T>(path,{method:'POST',body:JSON.stringify(body),signal:sig});
  function text(kind:'p'|'span',value:string) { const node=document.createElement(kind);node.textContent=value;return node; }
  function button(label:string, handler:()=>void) {const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=handler;return b;}
  function clearDialog(){dialogVersion++;field.value='';dialogStatus.textContent='';canvas.width=canvas.height=1;}
  dialog.addEventListener('close',()=>{if(!dialog.open)clearDialog();});
  close.onclick=()=>{dialog.close();clearDialog();};
  dialog.addEventListener('cancel',clearDialog);
  field.addEventListener('focus',()=>field.select());
  copy.onclick=async()=>{
    if(!canView()||!dialog.open||!field.value)return;
    const turn=dialogVersion;
    const current=()=>canView()&&dialog.open&&dialogVersion===turn;
    const ok=await tryCopyText(field.value,field,current);
    if(current())dialogStatus.textContent=ok?'لینک ساب کپی شد.':manualCopy;
  };
  download.onclick=()=>{
    if(!dialog.open||!field.value||canvas.width<=1)return;
    const a=document.createElement('a');
    a.download='ava-subscription-qr.png';a.href=canvas.toDataURL('image/png');a.click();
  };

  async function reveal(userId:number, action:'show'|'copy') {
    if(!canView()||!Number.isSafeInteger(userId)||userId<1)return;
    pendingLink?.abort();
    const request=new AbortController();pendingLink=request;
    if(dialog.open){dialog.close();clearDialog();}
    notice.textContent='در حال دریافت لینک ساب…';
    try {
      const result=await post<{path:string}>({action:'reveal',id:userId},request.signal);
      if(!canView()||pendingLink!==request)return;
      if(typeof result.path!=='string'||!/^\/ava\/sub\/[A-Za-z0-9_-]{43}$/.test(result.path))throw new Error();
      const url=avaSubscriptionUrl(location.origin+result.path,location.origin);
      if(!url)throw new Error();
      if(action==='copy'){
        const current=()=>canView()&&pendingLink===request;
        const ok=await tryCopyText(url,undefined,current);
        if(!current())return;
        if(ok){notice.textContent='لینک ساب کپی شد.';return;}
      }
      paintAvaSubscriptionQr(url,location.origin,canvas);
      ++dialogVersion;
      field.value=url;
      dialogStatus.textContent=action==='copy'?'لینک آماده است؛ دوباره روی «کپی لینک» بزن.':'';
      dialog.showModal();
      selectCopyField(field);
      notice.textContent='';
    } catch(error) {
      if(canView()&&pendingLink===request){
        const reason=error instanceof Error?error.message:'';
        notice.textContent=reason.includes('Legacy link')
          ? 'لینک قدیمی همچنان معتبره، ولی بعد از صدور اولیه قابل بازیابی نیست.'
          : reason.includes('revoked') ? 'لینک این کاربر قبلاً لغو شده.'
          : reason.includes('not yet available') ? 'لینک هنوز ساخته نشده؛ بعد از همگام‌سازی خودکار دوباره امتحان کن.'
          : 'لینک در دسترس نیست؛ اتصال پاسارگارد رو بررسی کن.';
      }
    } finally{if(pendingLink===request)pendingLink=null;}
  }
  async function loadRenewals() {
    if(!canView())return;
    const turn=++generation;
    try {
      const data=await api<Snapshot>(path);
      if(turn!==generation||!canView())return;
      queue.replaceChildren();
      if(!data.renewals.length)queue.append(text('p','درخواست تمدیدی ثبت نشده.'));
      for(const item of data.renewals){
        const row=document.createElement('div');row.className='ava-sub-row';
        row.append(text('span',item.username+' · '+(statusLabels[item.status]||'نامشخص')));
        if(item.status==='pending'){
          const days=document.createElement('input');days.type='number';days.min='1';days.max='366';days.step='1';
          days.placeholder='روز';days.setAttribute('aria-label','تعداد روز تمدید');
          const apply=async (action:'approve'|'reject')=>{
            if(handlingRenewal||!canView())return;
            const period=Number(days.value);
            if(action==='approve'&&(!Number.isInteger(period)||period<1||period>366)){
              notice.textContent='تعداد روز را بین ۱ تا ۳۶۶ وارد کن.';return;
            }
            if(!window.confirm(action==='approve'?'تمدید '+item.username+' به مدت '+period+' روز اعمال شود؟':'درخواست این حساب رد شود؟'))return;
            handlingRenewal=true;
            try{await post({action,id:item.id,...(action==='approve'?{days:period}:{})});await loadRenewals();}
            catch{if(canView())notice.textContent='ثبت نتیجهٔ تمدید انجام نشد.';}
            finally{handlingRenewal=false;}
          };
          if(item.direct){
            days.min='0';
            const gb=document.createElement('input');gb.type='number';gb.min='0';gb.max='10000';gb.step='1';
            gb.placeholder='گیگ';gb.setAttribute('aria-label','گیگ حجم افزوده');
            row.append(text('span','مشتری مستقیم'),days,gb,button('محاسبه و تأیید تمدید',()=>void (async()=>{
              if(handlingRenewal||!canView())return;
              const period=Number(days.value),volume=Number(gb.value);
              if(!Number.isInteger(period)||period<0||period>366||!Number.isInteger(volume)||volume<0||volume>10000||!(period||volume)){
                notice.textContent='تعداد روز یا گیگ معتبر وارد کن.';return;
              }
              handlingRenewal=true;
              const turn=generation, draft={id:item.id,days:period,gb:volume};
              try{
                const {quote}=await post<{quote:number}>({action:'direct_quote',...draft});
                if(!canView()||generation!==turn)return;
                if(!window.confirm('تمدید '+item.username+': '+period+' روز و '+volume+' گیگ\nقیمت فروش: '+toman(quote)+'\nپرداختی در آوامش انجام نمی‌شود. تمدید اعمال شود؟'))return;
                await post({action:'direct_approve',...draft,expected:quote});
                if(canView()&&generation===turn){notice.textContent='تمدید انجام شد. قیمت فروش: '+toman(quote);await loadRenewals();}
              }catch(error){if(canView()&&generation===turn)notice.textContent=error instanceof Error?error.message:'تمدید انجام نشد.';}
              finally{handlingRenewal=false;}
            })()));
          } else if(data.paid_mode)row.append(text('span','تأیید از حساب ادمین مسئول و کیف پول او انجام می‌شود.'));
          else row.append(days,button('تأیید تمدید',()=>void apply('approve')));
          row.append(button('رد درخواست',()=>void apply('reject')));
        }
        queue.append(row);
      }
    } catch {if(turn===generation&&canView()){queue.replaceChildren(text('p','درخواست‌های تمدید در دسترس نیست.'))}}
  }
  refresh.onclick=()=>void loadRenewals();
  return {
    reveal,
    open(){void loadRenewals();},
    close(){
      ++generation;
      pendingLink?.abort();pendingLink=null;
      queue.replaceChildren();notice.textContent='';
      if(dialog.open)dialog.close();clearDialog();
    },
  };
}
