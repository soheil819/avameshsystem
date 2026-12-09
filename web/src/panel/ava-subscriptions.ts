import {avaSubscriptionUrl,paintAvaSubscriptionQr} from './ava-subscription-qr';

type Api=<T>(path:string, options?:RequestInit)=>Promise<T>;
type Snapshot = {paid_mode?:boolean;renewals:{id:number;username:string;status:string}[]};
const path='/api/v1/settings/ava-service/subscriptions';
const statusLabels:Record<string,string>={pending:'در انتظار تأیید',applying:'در حال اعمال',review:'نیازمند بررسی',approved:'تمدید شد',rejected:'رد شد'};

export function createAvaSubscriptions(api:Api, canView:()=>boolean) {
  const section=document.querySelector<HTMLElement>('#pasarGuardDirectory-users')!;
  const notice=section.querySelector<HTMLElement>('#avaImportNotice')!;
  const queue=section.querySelector<HTMLElement>('#avaRenewalList')!;
  const refresh=section.querySelector<HTMLButtonElement>('#avaRefreshRequests')!;
  const dialog=section.querySelector<HTMLDialogElement>('#avaQrDialog')!;
  const field=section.querySelector<HTMLInputElement>('#avaRowLink')!;
  const canvas=section.querySelector<HTMLCanvasElement>('#avaQrCanvas')!;
  const copy=section.querySelector<HTMLButtonElement>('#avaQrCopy')!;
  const download=section.querySelector<HTMLButtonElement>('#avaQrDownload')!;
  const close=section.querySelector<HTMLButtonElement>('#avaQrClose')!;
  let pendingLink:AbortController|null=null;
  let generation=0, handlingRenewal=false;

  const post=<T>(body:Record<string,unknown>,sig?:AbortSignal)=>api<T>(path,{method:'POST',body:JSON.stringify(body),signal:sig});
  function text(kind:'p'|'span',value:string) { const node=document.createElement(kind);node.textContent=value;return node; }
  function button(label:string, handler:()=>void) {const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=handler;return b;}
  function clearDialog(){field.value='';canvas.width=canvas.height=1;}
  dialog.addEventListener('close',()=>{if(!dialog.open)clearDialog();});
  close.onclick=()=>{dialog.close();clearDialog();};
  dialog.addEventListener('cancel',clearDialog);
  field.addEventListener('focus',()=>field.select());
  copy.onclick=()=>{if(dialog.open && field.value) void writeClipboard(field.value);};
  download.onclick=()=>{
    if(!dialog.open||!field.value||canvas.width<=1)return;
    const a=document.createElement('a');
    a.download='ava-subscription-qr.png';a.href=canvas.toDataURL('image/png');a.click();
  };

  async function writeClipboard(value:string) {
    try {
      await navigator.clipboard.writeText(value);
      if(canView())notice.textContent='لینک ساب کپی شد.';
    } catch {
      if(canView())notice.textContent='کپی خودکار نشد؛ از پنجرهٔ لینک، آدرس را دستی کپی کن.';
    }
  }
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
      if(action==='copy'){await writeClipboard(url);return;}
      if(!paintAvaSubscriptionQr(url,location.origin,canvas))throw new Error();
      field.value=url;
      dialog.showModal();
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
          if(data.paid_mode)row.append(text('span','تأیید از حساب ادمین مسئول و کیف پول او انجام می‌شود.'));
          else row.append(days,button('تأیید تمدید',()=>void apply('approve')));
          row.append(button('رد درخواست',()=>void apply('reject')));
        }
        queue.append(row);
      }
    } catch {if(turn===generation&&canView())queue.replaceChildren(text('p','درخواست‌های تمدید در دسترس نیست.'))}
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
