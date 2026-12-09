import {palettes} from './palette-registry';

export function createManagerAppearance(activate:()=>void, dismiss:()=>void) {
 const panel=document.querySelector<HTMLElement>('#avaManagerAppearance')!;
 const toggle=document.querySelector<HTMLButtonElement>('#avaManagerThemeToggle')!;
 const layout=document.querySelector<HTMLSelectElement>('#avaManagerLayout')!;
 const color=document.querySelector<HTMLSelectElement>('#avaManagerPalette')!;
 const notice=document.querySelector<HTMLElement>('#avaManagerAppearanceStatus')!;
 const ids=new Set(palettes.map(p=>p.id));
 for(const palette of palettes)color.add(new Option(palette.name,palette.id));
 let key:string|null=null,restore:(()=>void)|undefined;
 function apply(){
  restore?.();
  restore=window.avatunTheme?.preview?.(color.value,layout.value);
 }
 function change(){
  if(!key)return;
  apply();
  try{
   localStorage.setItem(key,JSON.stringify({layout:layout.value,palette:color.value}));
   notice.textContent='';
  }catch{notice.textContent='تم اعمال شد، ولی این مرورگر اجازهٔ ذخیره نمی‌دهد.';}
 }
 layout.onchange=color.onchange=change;
 function show(expanded:boolean){
  panel.hidden=!expanded;
  toggle.setAttribute('aria-expanded',String(expanded));
 }
 toggle.onclick=()=>{if(key)activate();};
 function escape(e:KeyboardEvent){
  if(e.key==='Escape'&&!panel.hidden){e.preventDefault();dismiss();toggle.focus();}
 }
 panel.addEventListener('keydown',escape);
 toggle.addEventListener('keydown',escape);
 function close(){
  key=null;restore?.();restore=undefined;show(false);notice.textContent='';
 }
 function open(username:string){
  close();
  key='avamesh.representative.appearance.v1:'+username;
  let pref:unknown;
  try{pref=JSON.parse(localStorage.getItem(key)??'null');}catch{pref=null;}
  const values=pref&&typeof pref==='object'?pref as Record<string,unknown>:{};
  layout.value=values.layout==='atlas'?'atlas':'classic';
  color.value=typeof values.palette==='string'&&ids.has(values.palette)?values.palette:'teal';
  apply();
 }
 return {open,close,show};
}
