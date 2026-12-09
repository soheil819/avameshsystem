import {paintAvaSubscriptionQr} from './ava-subscription-qr';
type Api = <T>(path: string, options?: RequestInit) => Promise<T>;
type Issued = {id:number; username:string; path:string};
type Snapshot = {
  subscriptions:{id:number; username:string; enabled:boolean}[];
  renewals:{id:number; username:string; status:string; requested_at:string}[];
  next_offset:number|null;
};
const path = '/api/v1/settings/ava-service/subscriptions';
const statuses:Record<string,string> = {pending:'در انتظار تأیید',applying:'در حال اعمال',review:'نیاز به بررسی دستی',approved:'تمدید شد',rejected:'رد شد'};

export function createAvaSubscriptions(card:HTMLElement, api:Api) {
  const box=card.querySelector<HTMLElement>('#avaSubscriptionManager')!;
  const list=box.querySelector<HTMLElement>('#avaIssuedList')!;
  const queue=box.querySelector<HTMLElement>('#avaRenewalList')!;
  const generated=box.querySelector<HTMLElement>('#avaNewLinks')!;
  const notice=box.querySelector<HTMLElement>('#avaSubscriptionNotice')!;
  const issue=box.querySelector<HTMLButtonElement>('#avaIssueBatch')!;
  const issueSingle=box.querySelector<HTMLButtonElement>('#avaIssueSingle')!;
  const username=box.querySelector<HTMLInputElement>('#avaIssueUsername')!;
  const more=box.querySelector<HTMLButtonElement>('#avaNextLinks')!;
  const reset=box.querySelector<HTMLButtonElement>('#avaFirstLinks')!;
  let providerOffset:number|null=0, shownOffset=0, busy=false, configured=false;
  const qrDialog=box.querySelector<HTMLDialogElement>('#avaQrDialog');
  const qrCanvas=box.querySelector<HTMLCanvasElement>('#avaQrCanvas');
  const existingLink=box.querySelector<HTMLInputElement>('#avaExistingLink');
  const qrDownload=box.querySelector<HTMLButtonElement>('#avaQrDownload');
  function showQr(link:string) {
    if(!qrDialog||!qrCanvas)return;
    try {
      if(!paintAvaSubscriptionQr(link,location.origin,qrCanvas)) {
        notice.textContent='لینک ساب اختصاصی همین پنل معتبر نیست.';
        return;
      }
      notice.textContent='';
      if(!qrDialog.open)qrDialog.showModal();
    } catch {notice.textContent='ساخت QR انجام نشد.';}
  }
  box.querySelector<HTMLButtonElement>('#avaExistingQr')?.addEventListener('click',()=>{
    if(existingLink){showQr(existingLink.value); existingLink.value='';}
  });
  box.querySelector<HTMLButtonElement>('#avaQrClose')?.addEventListener('click',()=>qrDialog?.close());
  qrDialog?.addEventListener('close',()=>{if(qrCanvas)qrCanvas.width=qrCanvas.height=1;});
  qrDownload?.addEventListener('click',()=>{
    if(!qrDialog?.open||!qrCanvas)return;
    const link=document.createElement('a');
    link.download='ava-subscription-qr.png';
    link.href=qrCanvas.toDataURL('image/png');
    link.click();
  });

  const post=<T>(body:Record<string,unknown>)=>api<T>(path,{method:'POST',body:JSON.stringify(body)});
  const el=<K extends keyof HTMLElementTagNameMap>(tag:K, value?:string) => {
    const node=document.createElement(tag); if(value!==undefined) node.textContent=value; return node;
  };
  function button(label:string, action:()=>void) {
    const b=el('button',label); b.type='button'; b.addEventListener('click',action); return b;
  }
  function showLink(link:Issued) {
    if(!/^\/ava\/sub\/[A-Za-z0-9_-]{43}$/.test(link.path)) return;
    const label=el('label');label.className='field';
    label.append(el('span',link.username));
    const input=el('input'); input.type='text';input.readOnly=true;input.dir='ltr';
    input.value=location.origin+link.path;input.autocomplete='off';
    input.addEventListener('focus',()=>input.select());
    label.append(input);
    const row=el('div');row.className='ava-sub-row';
    row.append(label,button('نمایش QR',()=>showQr(input.value)));
    generated.append(row);
  }
  async function load(offset=shownOffset) {
    const snapshot=await api<Snapshot>(path+'?offset='+offset);
    shownOffset=offset;
    list.replaceChildren(); queue.replaceChildren();
    more.hidden=snapshot.next_offset===null;more.onclick=()=>void run(()=>load(snapshot.next_offset!));
    reset.hidden=offset===0;reset.onclick=()=>void run(()=>load(0));
    if(!snapshot.subscriptions.length)list.append(el('p','هنوز لینکی صادر نشده.'));
    for (const sub of snapshot.subscriptions) {
      const row=el('div');row.className='ava-sub-row';
      row.append(el('span',sub.username+' · '+(sub.enabled?'فعال':'لغوشده')));
      row.append(button('صدور لینک جایگزین',()=>{
        if(window.confirm('لینک قبلی این حساب از کار می‌افتد. ادامه می‌دهید؟'))
          void run(async()=>{showLink(await post<Issued>({action:'rotate',id:sub.id}));await load();});
      }));
      if(sub.enabled) row.append(button('لغو لینک',()=>{
        if(window.confirm('دسترسی از طریق این لینک قطع می‌شود. ادامه می‌دهید؟'))
          void run(async()=>{await post({action:'revoke',id:sub.id});await load();});
      }));
      list.append(row);
    }
    if(!snapshot.renewals.length)queue.append(el('p','درخواست تمدیدی ثبت نشده.'));
    for(const item of snapshot.renewals){
      const row=el('div');row.className='ava-sub-row';
      row.append(el('span',item.username+' · '+(statuses[item.status]||'نامشخص')));
      if(item.status==='pending'){
        const days=el('input');days.type='number';days.min='1';days.max='366';days.step='1';
        days.placeholder='روز';days.setAttribute('aria-label','تعداد روز تمدید');
        row.append(days,button('تأیید تمدید',()=>{
          const period=Number(days.value);
          if(!Number.isInteger(period)||period<1||period>366){notice.textContent='تعداد روز را بین ۱ تا ۳۶۶ وارد کن.';return;}
          if(window.confirm('تمدید '+ item.username+' به مدت '+period+' روز اعمال شود؟'))
            void run(async()=>{await post({action:'approve',id:item.id,days:period});await load();});
        }),button('رد درخواست',()=>{
          if(window.confirm('درخواست این حساب رد شود؟'))
            void run(async()=>{await post({action:'reject',id:item.id});await load();});
        }));
      }
      queue.append(row);
    }
  }
  async function run(action:()=>Promise<void>){
    if(busy)return;
    busy=true;issue.disabled=issueSingle.disabled=true;notice.textContent='در حال انجام…';
    try{await action();notice.textContent='';}
    catch{notice.textContent='عملیات کامل نشد. وضعیت درخواست‌ها را بررسی کن.';try{await load();}catch{}}
    finally{busy=false;issue.disabled=!configured||providerOffset===null;issueSingle.disabled=!configured;}
  }
  issueSingle.addEventListener('click',()=>void run(async()=>{
    const exact=username.value.trim();
    if(!exact){notice.textContent='نام کاربری را وارد کن.';return;}
    const result=await post<{issued:Issued[]}>({action:'issue',username:exact});
    for(const link of result.issued)showLink(link);
    if(!result.issued.length){window.alert('این کاربر از قبل لینک دارد. برای ساخت لینک جدید از گزینهٔ جایگزین استفاده کن.');}
    await load(0);
  }));
  issue.addEventListener('click',()=>void run(async()=>{
    if(providerOffset===null)return;
    const result=await post<{issued:Issued[];next_offset:number|null}>({action:'issue',offset:providerOffset});
    for(const link of result.issued)showLink(link);
    providerOffset=result.next_offset;
    issue.textContent=providerOffset===null?'همهٔ صفحه‌ها بررسی شد':'صدور لینک برای صفحهٔ بعد';
    await load(0);
  }));
  box.querySelector<HTMLButtonElement>('#avaRefreshRequests')!.addEventListener('click',()=>void run(()=>load()));
  return {
    refresh(active:boolean) {
      configured=active;
      issue.disabled=busy||!configured||providerOffset===null;
      issueSingle.disabled=busy||!configured;
      void load().catch(()=>{notice.textContent='فهرست در دسترس نیست.';});
    },
    hide() {generated.replaceChildren();if(existingLink)existingLink.value='';if(qrDialog?.open)qrDialog.close();}
  };
}
