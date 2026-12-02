import type { TunnelRecord } from './forward-model';
import { escapeHtml as esc } from '../shared/html';

type GlobeNode = { id: string; name: string; host: string; city: string; country: string; lat: number; lon: number; online: boolean };
type GlobeLink = { a: string; b: string; items: TunnelRecord[] };
type GlobeServer = { id: string; name?: string; host?: string; geo_latitude?: number | string; geo_longitude?: number | string; geo_city?: string; geo_country_name?: string };
type GlobeState = {
  page: string;
  servers: GlobeServer[];
  serverStatus: Array<{ id: string; reachable?: boolean }>;
  tunnels: TunnelRecord[];
  localGeo: { latitude?: number | string; longitude?: number | string; city?: string; country_name?: string } | null;
};
type WebGlState = {
  error: false;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  indexBuffer: WebGLBuffer;
  indexCount: number;
  rotation: WebGLUniformLocation | null;
  tilt: WebGLUniformLocation | null;
  scale: WebGLUniformLocation | null;
  texture: WebGLTexture;
  loaded: boolean;
};
type GlobeVector = { x: number; y: number; z: number };
type DragState = { x: number; y: number };
type LabelRect = { x: number; y: number; w: number; h: number };
function element<T extends HTMLElement>(selector: string): T | null { return document.querySelector<T>(selector); }

export function createOverviewGlobe(state: GlobeState): { renderOverviewGlobe: () => void } {
let overviewGlobeNodes: GlobeNode[] = [];
let overviewGlobeLinks: GlobeLink[] = [];
let overviewGlobeRotation: number | null = null;
let overviewGlobeTilt = 0;
let overviewGlobeFrame = 0;
let overviewGlobeDrag: DragState | null = null;
let overviewGlobeObserver: ResizeObserver | null = null;
let overviewGlobeWebGL: WebGlState | { error: true } | null = null;
const $ = element;
function setupGlobeTexture(){
 const canvas=$<HTMLCanvasElement>('#overviewGlobeBase');if(!canvas||overviewGlobeWebGL)return;
 const gl=canvas.getContext('webgl',{alpha:true,antialias:true});if(!gl){overviewGlobeWebGL={error:true};return}
 const compile=(type:number,source:string):WebGLShader=>{const shader=gl.createShader(type);if(!shader)throw Error('shader allocation failed');gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)||'shader compile error');return shader};
 try{
  const vertex=compile(gl.VERTEX_SHADER,'attribute vec3 aPosition;attribute vec2 aUv;uniform float uRotation;uniform float uTilt;uniform vec2 uScale;varying vec2 vUv;varying vec3 vNormal;void main(){float c=cos(uRotation),s=sin(uRotation),ct=cos(uTilt),st=sin(uTilt);vec3 y=vec3(aPosition.x*c+aPosition.z*s,aPosition.y,aPosition.z*c-aPosition.x*s);vec3 p=vec3(y.x,y.y*ct-y.z*st,y.y*st+y.z*ct);vUv=aUv;vNormal=p;gl_Position=vec4(p.x*uScale.x,p.y*uScale.y,-p.z*0.8,1.0);}');
  const fragment=compile(gl.FRAGMENT_SHADER,'precision mediump float;uniform sampler2D uMap;varying vec2 vUv;varying vec3 vNormal;void main(){vec3 color=texture2D(uMap,vUv).rgb;vec3 light=normalize(vec3(-0.38,0.42,0.82));float diffuse=max(dot(normalize(vNormal),light),0.0);float shade=0.52+0.48*diffuse;gl_FragColor=vec4(color*shade,1.0);}');
  const program=gl.createProgram();if(!program)throw Error('program allocation failed');gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||'program link error');gl.useProgram(program);
  const latSteps=48,lonSteps=96,positions:number[]=[],uvs:number[]=[],indices:number[]=[];
  for(let row=0;row<=latSteps;row++){const lat=-Math.PI/2+Math.PI*row/latSteps,cl=Math.cos(lat);for(let col=0;col<=lonSteps;col++){const lon=-Math.PI+2*Math.PI*col/lonSteps;positions.push(cl*Math.sin(lon),Math.sin(lat),cl*Math.cos(lon));uvs.push(col/lonSteps,row/latSteps)}}
  const stride=lonSteps+1;for(let row=0;row<latSteps;row++)for(let col=0;col<lonSteps;col++){const a=row*stride+col,b=a+stride;indices.push(a,b,a+1,a+1,b,b+1)}
  const buffer=(data:number[],size:number,location:string):void=>{const item=gl.createBuffer();if(!item)throw Error('buffer allocation failed');gl.bindBuffer(gl.ARRAY_BUFFER,item);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);const attr=gl.getAttribLocation(program,location);gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,size,gl.FLOAT,false,0,0)};
  buffer(positions,3,'aPosition');buffer(uvs,2,'aUv');const indexBuffer=gl.createBuffer();if(!indexBuffer)throw Error('index buffer allocation failed');gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);
  const texture=gl.createTexture();if(!texture)throw Error('texture allocation failed');gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.clearColor(0,0,0,0);
  const webgl:WebGlState={error:false,gl,program,indexBuffer,indexCount:indices.length,rotation:gl.getUniformLocation(program,'uRotation'),tilt:gl.getUniformLocation(program,'uTilt'),scale:gl.getUniformLocation(program,'uScale'),texture,loaded:false};overviewGlobeWebGL=webgl;
  const image=new Image();image.onload=()=>{gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,1);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);webgl.loaded=true};image.onerror=()=>{overviewGlobeWebGL={error:true}};image.src='/assets/world_neon_4096x2048.svg?v=beta.11';
 }catch(error){overviewGlobeWebGL={error:true};console.warn('Globe texture unavailable:',error instanceof Error?error.message:String(error))}
}
function drawGlobeTexture(width:number,height:number,radius:number,dpr:number):void{
 setupGlobeTexture();const base=$<HTMLCanvasElement>('#overviewGlobeBase'),webgl=overviewGlobeWebGL;if(!base||!webgl||webgl.error)return;
 if(base.width!==Math.round(width*dpr)||base.height!==Math.round(height*dpr)){base.width=Math.round(width*dpr);base.height=Math.round(height*dpr)}
 const {gl}=webgl;gl.viewport(0,0,base.width,base.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);if(!webgl.loaded)return;
 gl.useProgram(webgl.program);gl.bindTexture(gl.TEXTURE_2D,webgl.texture);gl.uniform1f(webgl.rotation,overviewGlobeRotation||0);gl.uniform1f(webgl.tilt,overviewGlobeTilt||0);gl.uniform2f(webgl.scale,2*radius/width,2*radius/height);gl.drawElements(gl.TRIANGLES,webgl.indexCount,gl.UNSIGNED_SHORT,0);
}
function rotateGlobeVector(v:GlobeVector,rotation=overviewGlobeRotation||0,tilt=overviewGlobeTilt||0):GlobeVector{const c=Math.cos(rotation),s=Math.sin(rotation),ct=Math.cos(tilt),st=Math.sin(tilt),x=v.x*c+v.z*s,z=v.z*c-v.x*s;return{x,y:v.y*ct-z*st,z:v.y*st+z*ct}}
function globeVector(lat:number,lon:number,rotation=overviewGlobeRotation||0):GlobeVector{const p=lat*Math.PI/180,l=lon*Math.PI/180,c=Math.cos(p);return rotateGlobeVector({x:c*Math.sin(l),y:Math.sin(p),z:c*Math.cos(l)},rotation)}
function renderOverviewGlobe(){
 const canvas=$<HTMLCanvasElement>('#overviewGlobeCanvas');if(!canvas)return;
 const nodes:GlobeNode[]=[];
 const valid=(lat:unknown,lon:unknown):boolean=>Number.isFinite(Number(lat))&&Number.isFinite(Number(lon))&&Math.abs(Number(lat))<=90&&Math.abs(Number(lon))<=180;
 const local=state.localGeo;if(local&&valid(local.latitude,local.longitude))nodes.push({id:'local',name:'سرور مرکزی',host:'',city:local.city||'',country:local.country_name||'',lat:Number(local.latitude),lon:Number(local.longitude),online:true});
 for(const server of state.servers){if(!valid(server.geo_latitude,server.geo_longitude))continue;const status=state.serverStatus.find(x=>x.id===server.id);nodes.push({id:server.id,name:server.name||server.id,host:server.host||'',city:server.geo_city||'',country:server.geo_country_name||'',lat:Number(server.geo_latitude),lon:Number(server.geo_longitude),online:status?.reachable!==false})}
 const byId=new Map(nodes.map(n=>[n.id,n])),links=new Map<string,GlobeLink>(),groups=new Map<string,TunnelRecord[]>();
 for(const tunnel of state.tunnels){const id=tunnel.id||'unknown',list=groups.get(id)||[];list.push(tunnel);groups.set(id,list)}
 for(const [id,items] of groups){const endpoints=[...new Map(items.map(t=>[String(t.server_id||'local'),t])).values()];let pairs=[];
  if(endpoints.length>1){for(let i=1;i<endpoints.length;i++)pairs.push([String(endpoints[0].server_id||'local'),String(endpoints[i].server_id||'local')])}
  else{const item=endpoints[0],source=String(item.server_id||'local'),meta=item.metadata||{};let peer=String(meta.outer_peer||meta.peer||'').replace(/^\[|\]$/g,'');if((peer.match(/:/g)||[]).length===1)peer=peer.slice(0,peer.lastIndexOf(':'));const target=state.servers.find(s=>s.host===peer)?.id;if(target)pairs.push([source,target])}
  for(const [a,b] of pairs){if(a===b||!byId.has(a)||!byId.has(b))continue;const key=[a,b].sort().join('|'),entry=links.get(key)||{a,b,items:[]};entry.items.push(...items);links.set(key,entry)}
 }
 overviewGlobeNodes=nodes;overviewGlobeLinks=[...links.values()];
 if(overviewGlobeRotation===null&&nodes.length){const avg=nodes.reduce((sum,n)=>sum+n.lon,0)/nodes.length;overviewGlobeRotation=-avg*Math.PI/180}
 const count=$<HTMLElement>('#overviewGlobeCount');if(count)count.textContent=`${nodes.length} سرور · ${overviewGlobeLinks.length} مسیر`;
 const serverList=$<HTMLElement>('#overviewGlobeServers');if(serverList)serverList.innerHTML=nodes.map(n=>`<span class="globe-server-chip ${n.online?'':'offline'}"><i></i><span>${esc(n.name)}</span><small>${esc([n.city,n.country].filter(Boolean).join(' · ')||'مکان GeoIP')}</small></span>`).join('')||'';
 const missing=state.servers.length+1-nodes.length,message=$<HTMLElement>('#overviewGlobeMessage');if(!message)return;if(document.documentElement.dataset.layoutTheme!=='atlas'&&overviewGlobeWebGL?.error){message.textContent='بافت نقشه روی این مرورگر بارگذاری نشد.';message.hidden=false}else if(missing){message.textContent=`مکان GeoIP برای ${missing} سرور هنوز مشخص نشده است؛ اگر تازه ثبت شده، چند لحظه بعد دوباره بررسی می‌شود.`;message.hidden=false}else message.hidden=true;
 if(!overviewGlobeObserver){overviewGlobeObserver=new ResizeObserver(()=>{if(state.page==='overview'&&!($<HTMLElement>('#app')?.hidden ?? true)&&!overviewGlobeFrame)overviewGlobeFrame=requestAnimationFrame(drawOverviewGlobe)});const parent=canvas.parentElement;if(parent)overviewGlobeObserver.observe(parent)}
 if(!overviewGlobeFrame)overviewGlobeFrame=requestAnimationFrame(drawOverviewGlobe);
}
function drawOverviewGlobe():void{
 overviewGlobeFrame=0;const canvas=$<HTMLCanvasElement>('#overviewGlobeCanvas'),stage=canvas?.parentElement;if(!canvas||!stage)return;
 if(state.page!=='overview'||($<HTMLElement>('#app')?.hidden ?? true))return
 const bounds=stage.getBoundingClientRect(),width=Math.max(1,bounds.width),height=Math.max(1,bounds.height),dpr=Math.min(2,window.devicePixelRatio||1);
 if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr)}
 if(document.documentElement.dataset.layoutTheme==='atlas'){drawAtlasMap(canvas,width,height,dpr);return}
 drawGlobeTexture(width,height,Math.min(width*.41,height*.47,280),dpr);const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
 const cx=width/2,cy=height/2,radius=Math.min(width*.41,height*.47,280),reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 if(!overviewGlobeDrag&&!reduced)overviewGlobeRotation=(overviewGlobeRotation||0)+.00022;
 const project=(v:GlobeVector,scale=1)=>({x:cx+v.x*radius*scale,y:cy-v.y*radius*scale,z:v.z});
 const globePath=(points:Array<[number,number]>,close=false):number=>{let open=false,segments=0;ctx.beginPath();for(const [lat,lon] of points){const q=project(globeVector(lat,lon,overviewGlobeRotation||0));if(q.z>.015){if(!open){ctx.moveTo(q.x,q.y);open=true}else ctx.lineTo(q.x,q.y);segments++}else open=false}if(close&&segments>2)ctx.closePath();return segments};
 ctx.save();ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.clip();
 ctx.strokeStyle='#72d8d522';ctx.lineWidth=.8;
 for(let lat=-60;lat<=60;lat+=30){const points:Array<[number,number]>=[];for(let lon=-180;lon<=180;lon+=4)points.push([lat,lon]);globePath(points)}
 for(let lon=-150;lon<180;lon+=30){const points:Array<[number,number]>=[];for(let lat=-88;lat<=88;lat+=3)points.push([lat,lon]);globePath(points)}
  for(const link of overviewGlobeLinks){const a=overviewGlobeNodes.find(n=>n.id===link.a),b=overviewGlobeNodes.find(n=>n.id===link.b);if(!a||!b)continue;const av=globeVectorRaw(a.lat,a.lon),bv=globeVectorRaw(b.lat,b.lon),dot=Math.max(-1,Math.min(1,av.x*bv.x+av.y*bv.y+av.z*bv.z)),angle=Math.acos(dot),sin=Math.sin(angle),up=link.items.some(t=>t.health?.state==='up'),down=link.items.some(t=>['down','error'].includes(String(t.health?.state)));ctx.beginPath();let open=false;for(let i=0;i<=48;i++){const t=i/48,wa=sin?Math.sin((1-t)*angle)/sin:1-t,wb=sin?Math.sin(t*angle)/sin:t,v=rotateGlobeVector({x:wa*av.x+wb*bv.x,y:wa*av.y+wb*bv.y,z:wa*av.z+wb*bv.z}),lift=1+.18*Math.sin(Math.PI*t),q=project(v,lift);if(q.z>0){if(!open){ctx.moveTo(q.x,q.y);open=true}else ctx.lineTo(q.x,q.y)}else open=false}ctx.strokeStyle=down?'#ef7479':up?'#35d2a5':'#b59bea';ctx.lineWidth=1.7;ctx.setLineDash(down?[4,4]:[]);ctx.shadowColor=down?'#ef747955':up?'#35d2a566':'transparent';ctx.shadowBlur=7;ctx.stroke();ctx.shadowBlur=0;ctx.setLineDash([])}
 ctx.restore();ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.strokeStyle='#70cfe966';ctx.lineWidth=1.3;ctx.stroke();
 const visible:Array<{node:GlobeNode;q:{x:number;y:number;z:number};label:string}>=[];ctx.font='600 10px Tahoma,Arial';for(const node of overviewGlobeNodes){const q=project(globeVector(node.lat,node.lon));if(q.z<0)continue;visible.push({node,q,label:node.name.length>18?node.name.slice(0,17)+'…':node.name})}
 for(const item of visible){const {node,q}=item;ctx.beginPath();ctx.arc(q.x,q.y,8,0,Math.PI*2);ctx.fillStyle=node.id==='local'?'#66e0c0':'#7de5ef';ctx.globalAlpha=.2;ctx.fill();ctx.globalAlpha=1;ctx.beginPath();ctx.arc(q.x,q.y,4,0,Math.PI*2);ctx.fillStyle=node.id==='local'?'#66e0c0':'#8beaf2';ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle='#e8ffff';ctx.stroke()}
 const placed:LabelRect[]=[],labelNodes=visible.map(x=>x.q);for(const {q,label} of visible){const tw=ctx.measureText(label).width+12,h=19,candidates:Array<[number,number]>=[[q.x+10,q.y-h/2],[q.x-tw-10,q.y-h/2],[q.x-tw/2,q.y-h-9],[q.x-tw/2,q.y+9],[q.x+8,q.y-h-5],[q.x+8,q.y+5],[q.x-tw-8,q.y-h-5],[q.x-tw-8,q.y+5]];let best:LabelRect|null=null,bestScore=Infinity;for(const [x,y] of candidates){const rect={x,y,w:tw,h},outside=Math.max(0,6-x)+Math.max(0,x+tw-width-6)+Math.max(0,6-y)+Math.max(0,y+h-height-6);let score=outside*100;for(const other of placed){const overlap=Math.max(0,Math.min(x+tw,other.x+other.w)-Math.max(x,other.x))*Math.max(0,Math.min(y+h,other.y+other.h)-Math.max(y,other.y));score+=overlap*8}for(const point of labelNodes){if(Math.abs(point.x-(x+tw/2))<tw/2+7&&Math.abs(point.y-(y+h/2))<h/2+7)score+=100}if(score<bestScore){bestScore=score;best=rect}}if(!best)continue;placed.push(best);ctx.fillStyle='#07151ddd';ctx.beginPath();ctx.roundRect(best.x,best.y,tw,h,7);ctx.fill();ctx.fillStyle='#e8f6f7';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(label,best.x+6,best.y+h/2)}
 overviewGlobeFrame=requestAnimationFrame(drawOverviewGlobe);
}
function drawAtlasMap(canvas:HTMLCanvasElement,width:number,height:number,dpr:number):void{
 const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
 const project=(node:GlobeNode)=>({x:(node.lon+180)/360*width,y:(90-node.lat)/180*height});
 const positions=new Map(overviewGlobeNodes.map(node=>[node.id,project(node)]));
 for(const link of overviewGlobeLinks){
  const a=positions.get(link.a),b=positions.get(link.b);if(!a||!b)continue;
  const up=link.items.some(t=>t.health?.state==='up'),down=link.items.some(t=>['down','error'].includes(String(t.health?.state))),color=down?'#a83f35':up?'#176b58':'#5d4d7b';
  let x2=b.x;if(Math.abs(x2-a.x)>width/2)x2+=x2<a.x?width:-width;
  const dx=x2-a.x,midX=(a.x+x2)/2,midY=(a.y+b.y)/2-Math.min(42,Math.abs(dx)*.075);
  ctx.save();ctx.globalAlpha=.95;ctx.setLineDash(down?[6,4]:[7,5]);ctx.lineCap='round';
  for(const shift of [-width,0,width]){ctx.beginPath();ctx.moveTo(a.x+shift,a.y);ctx.quadraticCurveTo(midX+shift,midY,x2+shift,b.y);ctx.strokeStyle='#fff9e9';ctx.lineWidth=6;ctx.stroke();ctx.strokeStyle='#102934';ctx.lineWidth=4;ctx.stroke();ctx.strokeStyle=color;ctx.lineWidth=2.2;ctx.stroke()}
  ctx.restore();
 }
 const placed:LabelRect[]=[],points=[...positions.values()];
 for(const node of overviewGlobeNodes){
  const p=positions.get(node.id);if(!p)continue;
  ctx.save();ctx.beginPath();ctx.arc(p.x,p.y,10,0,Math.PI*2);ctx.fillStyle=node.online?'#19765e':'#9e4039';ctx.globalAlpha=.23;ctx.fill();ctx.globalAlpha=1;
  ctx.beginPath();ctx.arc(p.x,p.y,5.5,0,Math.PI*2);ctx.fillStyle=node.online?'#146b56':'#a83f35';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#fff9e9';ctx.stroke();ctx.restore();
  const label=node.name.length>22?node.name.slice(0,21)+'…':node.name;ctx.font='700 11px "B Yekan",Tahoma,Arial';
  const tw=ctx.measureText(label).width+18,h=23,candidates:Array<[number,number]>=[[p.x+12,p.y-h/2],[p.x-tw-12,p.y-h/2],[p.x-tw/2,p.y-h-10],[p.x-tw/2,p.y+10],[p.x+9,p.y-h-8],[p.x+9,p.y+7],[p.x-tw-9,p.y-h-8],[p.x-tw-9,p.y+7]];
  let best:LabelRect|null=null,bestScore=Infinity;
  for(const [x,y] of candidates){const rect={x,y,w:tw,h},outside=Math.max(0,4-x)+Math.max(0,x+tw-width-4)+Math.max(0,4-y)+Math.max(0,y+h-height-4);let score=outside*100;
   for(const other of placed){const overlap=Math.max(0,Math.min(x+tw,other.x+other.w)-Math.max(x,other.x))*Math.max(0,Math.min(y+h,other.y+other.h)-Math.max(y,other.y));score+=overlap*10}
   for(const point of points){if(Math.abs(point.x-(x+tw/2))<tw/2+8&&Math.abs(point.y-(y+h/2))<h/2+8)score+=160}
   if(score<bestScore){bestScore=score;best=rect}
  }
  if(!best)continue;placed.push(best);ctx.save();ctx.beginPath();ctx.roundRect(best.x,best.y,tw,h,5);ctx.fillStyle='#102934';ctx.fill();ctx.lineWidth=1;ctx.strokeStyle='#f1e8ca';ctx.stroke();ctx.fillStyle='#fffdf5';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,best.x+tw/2,best.y+h/2);ctx.restore();
 }
}
function globeVectorRaw(lat:number,lon:number):GlobeVector{const p=lat*Math.PI/180,l=lon*Math.PI/180,c=Math.cos(p);return{x:c*Math.sin(l),y:Math.sin(p),z:c*Math.cos(l)}}
const overviewGlobeCanvas=$<HTMLCanvasElement>('#overviewGlobeCanvas');if(overviewGlobeCanvas){overviewGlobeCanvas.style.touchAction='none';overviewGlobeCanvas.addEventListener('pointerdown',e=>{overviewGlobeDrag={x:e.clientX,y:e.clientY};overviewGlobeCanvas.setPointerCapture(e.pointerId)});overviewGlobeCanvas.addEventListener('pointermove',e=>{if(overviewGlobeDrag){overviewGlobeRotation=(overviewGlobeRotation||0)+(e.clientX-overviewGlobeDrag.x)*.008;overviewGlobeTilt=Math.max(-Math.PI/2,Math.min(Math.PI/2,(overviewGlobeTilt||0)+(e.clientY-overviewGlobeDrag.y)*.008));overviewGlobeDrag.x=e.clientX;overviewGlobeDrag.y=e.clientY}});for(const type of ['pointerup','pointercancel','lostpointercapture'])overviewGlobeCanvas.addEventListener(type,()=>{overviewGlobeDrag=null})}

  return { renderOverviewGlobe };
}
