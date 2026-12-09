import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSync} from 'esbuild';
import vm from 'node:vm';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const path=fileURLToPath(new URL('../web/src/panel/ava-subscription-qr.ts',import.meta.url));
const code=buildSync({entryPoints:[path],bundle:true,format:'cjs',platform:'node',write:false}).outputFiles[0].text;
const m={exports:{}};
vm.runInNewContext(code,{module:m,exports:m.exports,URL});
const {avaSubscriptionUrl,paintAvaSubscriptionQr}=m.exports;
const origin='https://panel.example.net:8765';
const link=origin+'/ava/sub/'+'A'.repeat(43);

test('QR accepts only an HTTPS Ava link on this panel',()=>{
  assert.equal(avaSubscriptionUrl(link,origin),link);
  for(const disallowed of [
    link.replace('https','http'), link+'?x=1',link+'#t',
    link.replace('panel.example.net','other.example.net'),
    link.replace('/ava/sub/','/sub/'),link.replace('https://','https://admin@')
  ]) assert.equal(avaSubscriptionUrl(disallowed,origin),null);
});

test('QR is drawn locally with a white quiet zone',()=>{
  const canvas={width:0,height:0,getContext:()=>ctx};
  const calls=[];
  const ctx={fillStyle:null,fillRect(...r){calls.push([this.fillStyle,...r]);}};
  assert.equal(paintAvaSubscriptionQr(link,origin,canvas),true);
  assert.equal(canvas.height,canvas.width);
  assert.deepEqual(calls[0],['#fff',0,0,canvas.width,canvas.height]);
  assert.ok(calls.slice(1).length>300);
  for(const [color,x,y,w,h] of calls.slice(1)){
    assert.equal(color,'#000');assert.equal(w,8);assert.equal(h,8);
    assert.ok(x>=32&&y>=32&&x+w<=canvas.width-32&&y+h<=canvas.height-32);
  }
  if(process.env.AVA_QR_FIXTURE)writeFileSync(process.env.AVA_QR_FIXTURE,JSON.stringify({side:canvas.width,calls}));
});

test('MMD QR uses the same local painter, with its own strict route',()=>{
  const mixed=origin+'/ava/mmd/sub/'+'B'.repeat(43);
  const canvas={width:0,height:0,getContext:()=>({fillRect(){}})};
  assert.equal(avaSubscriptionUrl(mixed,origin),null);
  assert.equal(avaSubscriptionUrl(link,origin,'mmd'),null);
  assert.equal(avaSubscriptionUrl(mixed+'/configs/ovpn-2-tcp',origin,'mmd'),null);
  assert.equal(avaSubscriptionUrl(mixed+'?html=1',origin,'mmd'),null);
  assert.equal(avaSubscriptionUrl(mixed,origin,'mmd'),mixed);
  assert.equal(paintAvaSubscriptionQr(mixed,origin,canvas,'mmd'),true);
  assert.ok(canvas.width>1);
});
