// Shared registry -> actual JS and Rust compilers -> ESM and Wasm engines.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
const registry=JSON.parse(readFileSync(new URL('../contracts/pipe-template-strings-v1.json',import.meta.url),'utf8'));
assert.ok(process.env.ATTO_JS_ROOT&&process.env.ATTOC);
const {compileProgramV2,compileToProgramIRV2,compileProgramIRV2}=await import(pathToFileURL(join(resolve(process.env.ATTO_JS_ROOT),'src/program-v2.mjs')));
const attoc=resolve(process.env.ATTOC);
const dir=mkdtempSync(join(tmpdir(),'atto-pipe-differential-'));
const selected=registry.cases.filter(c=>typeof c.expect?.decoded==='string'&&!Object.hasOwn(c.expect,'remaining'));
assert.equal(selected.length,24);
let rust=0,js=0,denials=0;
function runRust(id,source,expected){
  const input=join(dir,id+'.atto'),out=join(dir,id+'.wasm');
  writeFileSync(input,source);
  const r=spawnSync(attoc,[input,'-o',out],{encoding:'utf8',timeout:30000,maxBuffer:1<<20});
  assert.ifError(r.error);assert.equal(r.signal,null);
  if(expected===null){assert.notEqual(r.status,0,id);assert.equal(existsSync(out),false,id);return;}
  assert.equal(r.status,0,id+': '+r.stderr);
  const bytes=readFileSync(out);assert.ok(WebAssembly.validate(bytes));
  const mod=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
  const g=new WebAssembly.Instance(mod,{}).exports;
  assert.equal(g.main(),expected,id);assert.equal(g.panic_code.value,0,id);
  rust++;
}
async function runJS(id,source,expected){
  if(expected===null){assert.throws(()=>compileProgramV2(source),/error:/,id);return;}
  const ir=compileToProgramIRV2(source),esm=compileProgramV2(source);
  assert.equal(compileProgramIRV2(JSON.parse(JSON.stringify(ir))),esm,id);
  const g=await import('data:text/javascript;base64,'+Buffer.from(esm).toString('base64'));
  assert.equal(g.main(),expected,id);js++;
}
try{
  for(const c of selected){
    // Expected value is independent ordinary quoted data from shared registry,
    // never derived from either implementation's template decoder.
    const expected=c.expect.decoded;
    const program=value=>'pub fnc main():int { val string s = '+c.source+'; return s == '+JSON.stringify(value)+' ? 42 : 17; }';
    for(const [suffix,val,result] of [['eq',expected,42n],['neq',expected+'!',17n]]){
      const id=c.id+'-'+suffix,source=program(val);
      runRust(id,source,result);await runJS(id,source,result);
    }
  }
  for(const [id,lit] of [
    ['tag','@@bad tag|x|'],['close','@@EOF|x eof|'],['hole','@|'+ '$'+'{missing}|'],
    ['type','sql<>@@Q|select 1Q|'],['control','@|'+String.fromCharCode(0x202e)+'|'],
    ['longtag','@@'+'x'.repeat(65)+'|v|']
  ]){
    const src='pub fnc main():int { val string s = '+lit+'; return 42; }';
    runRust(id,src,null);await runJS(id,src,null);denials+=2;
  }
  assert.equal(rust,48);assert.equal(js,48);assert.equal(denials,12);
  console.log('PIPE_STATIC_COMPILED_DIFFERENTIAL_PASS vectors=24 rust=48 js=48 denials=12');
}finally{rmSync(dir,{recursive:true,force:true});}
