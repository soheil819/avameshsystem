type Api=<T>(path:string,opts?:RequestInit)=>Promise<T>;
type RequestRow={id:number;username:string;representative?:string;days:number;gb:number;created:number;state:string};
const states:Record<string,string>={pending:'در انتظار تأیید مدیر',applying:'در حال اعمال',review:'نیازمند تطبیق با پاسارگارد',approved:'تأیید شد',rejected:'رد شد'};
const fmt=new Intl.NumberFormat('fa-IR');
export function createExternalQueue(root:HTMLElement,api:Api,path:string,canView:()=>boolean,admin=false){
 let generation=0,busy=false;
 const out=document.createElement('p');out.className='help';out.setAttribute('role','status');
 const rows=document.createElement('div');
 const refresh=document.createElement('button');refresh.type='button';refresh.className='ghost';refresh.textContent='تازه‌سازی درخواست‌ها';
 const close=()=>{++generation;rows.replaceChildren();out.textContent='';};
 async function load(){
  if(!canView())return;
  const token=++generation;out.textContent='در حال خواندن…';
  try{
   const data=await api<{requests:RequestRow[]}>(path+'?external=1');
   if(token!==generation||!canView())return;
   rows.replaceChildren();
   for(const item of data.requests){
    const row=document.createElement('div');row.className='ava-sub-row';
    const name=document.createElement('bdi');name.textContent=item.username;
    const desc=document.createElement('span');desc.className='help';
    const units=[item.gb?fmt.format(item.gb)+' گیگ':'',item.days?fmt.format(item.days)+' روز':''].filter(Boolean).join(' + ');
    desc.textContent=[item.representative?'نماینده: '+item.representative:'',units,new Date(item.created*1000).toLocaleString('fa-IR')].filter(Boolean).join(' · ');
    const badge=document.createElement('span');
    badge.className='pill'+(item.state==='approved'?' up':item.state==='rejected'?' down':'');
    badge.textContent=states[item.state]||'نامشخص';
    row.append(name,desc,badge);
    if(admin){
     const choices=item.state==='pending'?[['external_approve','تأیید و اعمال'],['external_reject','رد درخواست']]:
       ['review','applying'].includes(item.state)?[['external_verify','ثبت تغییر انجام‌شده'],['external_not_applied','تأیید اعمال‌نشدن']]:[];
     for(const [action,label] of choices){
      const b=document.createElement('button');b.type='button';b.textContent=label;
      b.onclick=async()=>{
       if(!canView()||busy||!window.confirm(label+' برای '+item.username+' ('+units+')؟'))return;
       busy=true;b.disabled=true;
       try{
        await api(path,{method:'POST',body:JSON.stringify({action,id:item.id})});
        if(canView())await load();
       }catch(e){
        if(canView()){await load();if(canView())out.textContent=e instanceof Error?e.message:'درخواست انجام نشد.';}
       }finally{busy=false;b.disabled=false;}
      };
      row.append(b);
     }
    }
    rows.append(row);
   }
   out.textContent=data.requests.length?'':'درخواستی ثبت نشده است.';
  }catch(e){if(token===generation&&canView()){rows.replaceChildren();out.textContent=e instanceof Error?e.message:'خواندن درخواست‌ها ممکن نشد.';}}
 }
 refresh.onclick=()=>void load();
 (root.querySelector('[data-external-body]')||root).append(refresh,out,rows);
 return {load,close};
}
