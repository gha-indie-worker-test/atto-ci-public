import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdtemp,rm,access} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

const [profile,compiler]=process.argv.slice(2);
assert.ok(['rust-wasm','javascript','java-jvm'].includes(profile));
assert.ok(compiler,'explicit compiler required');
const root=new URL('../fixtures/closed-match-cleanup/v1/',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
assert.equal(manifest.format,'atto.closed-match-cleanup.v1-candidate');
assert.equal(manifest.status,'AUTHORED_NOT_EXECUTED');
assert.deepEqual(manifest.cases.map(c=>c.path),['nested-selected.atto','nested-lifo.atto','nested-missing-arm.atto','nested-wrong-type.atto']);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const run=(args)=>{
 const r=spawnSync(resolve(compiler),args,{encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
 assert.equal(r.error,undefined);
 assert.equal(r.signal,null);
 assert.ok(Number.isInteger(r.status));
 return r;
};
const diagnostic={
 'rust-wasm':{nonexhaustive:/E_MATCH:.*non-exhaustive/i,'incompatible-type':/E_TYPE:/},
 javascript:{nonexhaustive:/scalar match requires exhaustive coverage/i,'incompatible-type':/boolean value cannot be used as non-bool/i},
 'java-jvm':{nonexhaustive:/non-exhaustive match/i,'incompatible-type':/value match arm has type INT but expected BOOL|value match arm has type BOOL but expected INT|incompatible.*(?:bool|int)|(?:bool|int).*cannot flow|type mismatch|expected int.*bool/i}
};
const dir=await mkdtemp(join(tmpdir(),'portable-match-'));
let failures=0;
try {
 const js=profile==='javascript'?await import(pathToFileURL(resolve(compiler))):null;
 for(const [i,c] of manifest.cases.entries()){
  const bytes=await readFile(new URL(c.path,root));
  assert.equal(blob(bytes),c.git_blob_sha1,c.path);
  const source=bytes.toString('utf8');
  const path=join(dir,c.path);
  await import('node:fs/promises').then(fs=>fs.writeFile(path,bytes));
  try {
   let result,stdout='',artifact_sha256=null,error=null;
   if(profile==='rust-wasm'){
    const out=join(dir,i+'.wasm');
    const r=run([path,'-o',out]);
    if(c.expected.kind==='compile_reject'){
      assert.equal(r.status,1,r.stderr);
      await assert.rejects(access(out),{code:'ENOENT'});
      error=r.stderr;
    }else{
      assert.equal(r.status,0,r.stderr);
      const wasm=await readFile(out);
      artifact_sha256=digest(wasm);
      assert.ok(WebAssembly.validate(wasm));
      const mod=await WebAssembly.compile(wasm);
      assert.deepEqual(WebAssembly.Module.imports(mod),[{module:'atto',name:'print_str',kind:'function'}]);
      let instance;
      instance=await WebAssembly.instantiate(mod,{atto:{print_str:(ptr,len)=>{
       stdout+=new TextDecoder('utf8',{fatal:true}).decode(new Uint8Array(instance.exports.memory.buffer,ptr,len));
      }}});
      result=instance.exports.main();
      assert.equal(instance.exports.panic_code.value,0);
    }
   }else if(profile==='javascript'){
    const opts={stdout:true};
    let esm;
    try{esm=js.compileProgramV2(source,opts);}catch(e){error=String(e);}
    if(c.expected.kind==='compile_reject')assert.equal(esm,undefined,'rejected source emitted ESM');
    else{
      assert.equal(error,null);
      const ir=js.compileToProgramIRV2(source,opts);
      assert.equal(js.compileProgramIRV2(JSON.parse(JSON.stringify(ir)),opts),esm);
      artifact_sha256=digest(esm);
      const guest=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(esm));
      result=guest.main(s=>{stdout+=s;});
    }
   }else{
    const checked=run(['--strict-atto-standalone','--check',path]);
    if(c.expected.kind==='compile_reject'){
      assert.equal(checked.status,1,checked.stderr);
      error=checked.stdout+'\n'+checked.stderr;
    }else{
      assert.equal(checked.status,0,checked.stderr);
      assert.equal(checked.stdout,'');
      const executed=run(['--strict-atto-standalone',path]);
      result=executed.status;
      stdout=executed.stdout;
      assert.ok(!/error:|Exception in thread/i.test(executed.stderr),executed.stderr);
    }
   }
   if(c.expected.kind==='compile_reject'){
    assert.ok(typeof error==='string'&&diagnostic[profile][c.expected.semantic].test(error),error??'no rejection');
    console.log(JSON.stringify({profile,case:c.path,blob:c.git_blob_sha1,status:'SEMANTIC_REJECTION_OBSERVED',diagnostic:error}));
   }else{
    assert.equal(String(result),String(c.expected.result),'result mismatch');
    assert.equal(stdout,c.expected.stdout,'stdout mismatch');
    console.log(JSON.stringify({profile,case:c.path,blob:c.git_blob_sha1,status:'GUEST_OUTPUT_MATCH',result:String(result),stdout,artifact_sha256}));
   }
  }catch(e){failures++;console.error(JSON.stringify({profile,case:c.path,status:'NOT_VERIFIED',error:String(e)}));}
 }
 assert.equal(failures,0,'portable match qualification failures');
 console.log('PORTABLE_CLOSED_MATCH_PASS '+profile+' positives=2 negatives=2');
}finally{await rm(dir,{recursive:true,force:true});}
