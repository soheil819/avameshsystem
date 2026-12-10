import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSync} from 'esbuild';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

const path=fileURLToPath(new URL('../web/src/panel/clipboard.ts',import.meta.url));
const code=buildSync({entryPoints:[path],bundle:true,format:'cjs',platform:'node',write:false}).outputFiles[0].text;
const value='synthetic clipboard fixture';
function fixture({writeText,isActive=true,legacy=true}={}) {
  const calls=[];
  const activation={isActive};
  const navigator={clipboard:writeText&&{writeText},userActivation:activation};
  const module={exports:{}};
  const field={value,focus(){calls.push('focus')},select(){calls.push('select')}};
  vm.runInNewContext(code,{module,exports:module.exports,navigator,document:{execCommand(command){calls.push(command);return legacy}}});
  return {calls,field,activation,copy:module.exports.tryCopyText};
}
test('uses the modern clipboard directly during a click',async()=>{
  let copied;
  const {copy,field,calls}=fixture({writeText(v){copied=v;return Promise.resolve()}});
  assert.equal(await copy(value,field),true);
  assert.equal(copied,value);
  assert.deepEqual(calls,[]);
});
test('uses the visible selected field when the modern API fails or is missing',async()=>{
  for(const writeText of [undefined,()=>Promise.reject(Error('not allowed'))]){
    const {copy,field,calls}=fixture({writeText});
    assert.equal(await copy(value,field),true);
    assert.deepEqual(calls,['focus','select','copy']);
  }
});
test('expired activation leaves the link selected without claiming it was copied',async()=>{
  const {copy,field,calls}=fixture({isActive:false,writeText(){assert.fail('unexpected clipboard write')}});
  assert.equal(await copy(value),false);
  assert.deepEqual(calls,[]);
  assert.equal(await copy(value,field),false);
  assert.deepEqual(calls,['focus','select']);
});
test('clipboard rejection after a modal closes cannot select or copy a stale link',async()=>{
  let current=true;
  const {copy,field,calls}=fixture({writeText(){current=false;return Promise.reject(Error())}});
  assert.equal(await copy(value,field,()=>current),false);
  assert.deepEqual(calls,[]);
});
test('returns failure when even the direct fallback is unavailable',async()=>{
  const {copy,field,calls}=fixture({legacy:false});
  assert.equal(await copy(value,field),false);
  assert.deepEqual(calls,['focus','select','copy']);
});
