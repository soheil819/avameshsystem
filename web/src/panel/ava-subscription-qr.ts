import qrcode from 'qrcode-generator';

type Provider = 'pasarguard' | 'mmd';
const paths = {pasarguard:/^\/ava\/sub\/[A-Za-z0-9_-]{43}$/,mmd:/^\/ava\/mmd\/sub\/[A-Za-z0-9_-]{43}$/};

// The bearer stays within this browser. No remote image, request, or storage.
export function avaSubscriptionUrl(value:string,origin:string,provider:Provider='pasarguard'):string|null {
  try {
    const link=new URL(value.trim());
    if(link.origin!==origin||link.protocol!=='https:'||link.username||link.password||link.search||link.hash||
      !paths[provider].test(link.pathname))return null;
    return link.origin+link.pathname;
  }catch{return null;}
}

export function paintAvaSubscriptionQr(value:string, origin:string, canvas:HTMLCanvasElement, provider:Provider='pasarguard'):boolean {
  const link=avaSubscriptionUrl(value,origin,provider);
  const ctx=canvas.getContext('2d');
  if(!link||!ctx)return false;
  const code=qrcode(0,'M');
  code.addData(link,'Byte');
  code.make();
  const modules=code.getModuleCount(), quiet=4, pixel=8;
  const size=(modules+quiet*2)*pixel;
  canvas.width=canvas.height=size;
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,size,size);
  ctx.fillStyle='#000';
  for(let y=0;y<modules;y++)for(let x=0;x<modules;x++){
    if(code.isDark(y,x))ctx.fillRect((x+quiet)*pixel,(y+quiet)*pixel,pixel,pixel);
  }
  return true;
}
