// Actual compiled guests; identical source bytes for JS and Rust.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const doc=JSON.parse(fs.readFileSync(new URL('./stdio-shared-literal-corpus-v1.json',import.meta.url),'utf8'));
assert.equal(doc.positive.length,41);assert.equal(doc.negative.length,3);
const compiler=process.env.ATTOC, jsPath=process.env.ATTO_JS_COMPILER;
if(!compiler||!jsPath)throw Error('ATTOC and ATTO_JS_COMPILER required');
const {compileProgramV2}=await import(pathToFileURL(path.resolve(jsPath)));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atto-stdio-diff-'));
const file=path.join(dir,'shared.atto');
function rustCompile(source){
  fs.writeFileSync(file,source);
  return spawnSync(path.resolve(compiler),[file],{maxBuffer:4<<20,timeout:15000});
}
function rustRun(source){
  const r=rustCompile(source);assert.equal(r.status,0,r.stderr.toString());
  assert.ok(WebAssembly.validate(r.stdout));
  const module=new WebAssembly.Module(r.stdout);
  assert.deepEqual(WebAssembly.Module.imports(module).map(x=>x.module+'.'+x.name),['atto.print_str']);
  let instance;const records=[];
  instance=new WebAssembly.Instance(module,{atto:{print_str(ptr,len){
    records.push(Buffer.from(new Uint8Array(instance.exports.memory.buffer,ptr,len)));
  }}});
  assert.equal(instance.exports.main(),7n);return records;
}
async function jsRun(source){
  const code=compileProgramV2(source,{stdout:true});
  const module=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  const records=[];assert.equal(module.main(s=>{records.push(Buffer.from(s,'utf8'));}),7n);return records;
}
let failures=0,positive=0,negative=0,rustEmpty=0,jsEmpty=0;
try{
  for(const v of doc.positive){
    try{
      const r=rustRun(v.source),j=await jsRun(v.source);
      for(const records of [r,j]){
        assert.equal(Buffer.concat(records).toString('hex'),v.stdout_utf8_hex);
        assert.equal(records.filter(x=>x.length).length,v.nonempty_records);
        assert.deepEqual(records.filter(x=>x.length).map(x=>x.toString('hex')),v.record_utf8_hex, 'nonempty record boundaries');
      }
      rustEmpty+=r.filter(x=>!x.length).length;jsEmpty+=j.filter(x=>!x.length).length;positive++;
    }catch(e){failures++;console.error('CASE_FAILED',v.id,String(e));}
  }
  for(const v of doc.negative){
    try{
      const r=rustCompile(v.source);assert.equal(r.status,1);assert.equal(r.stdout.length,0);
      assert.throws(()=>compileProgramV2(v.source,{stdout:true}));negative++;
    }catch(e){failures++;console.error('NEGATIVE_FAILED',v.id,String(e));}
  }
  console.log('SHARED_STDIO_RECEIPT',JSON.stringify({positive,negative,failures,rustEmpty,jsEmpty,scope:'exact byte and nonempty-record parity; empty callback differences disclosed'}));
  assert.equal(failures,0);
}finally{fs.rmSync(dir,{recursive:true,force:true});}
