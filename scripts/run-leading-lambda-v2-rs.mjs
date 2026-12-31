// Execute actual Rust-generated Wasm, never infer overflow from a compiler
// rejection or an arbitrary WebAssembly.RuntimeError.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [checkoutArg,head,tree]=process.argv.slice(2);
assert(checkoutArg&&/^[0-9a-f]{40}$/.test(head)&&/^[0-9a-f]{40}$/.test(tree),
  'usage: node scripts/run-leading-lambda-v2-rs.mjs <checkout> <head> <tree>');
const checkout=resolve(checkoutArg),root=dirname(dirname(fileURLToPath(import.meta.url)));
const bytes=readFileSync(join(root,'fixtures/leading-lambda-result-heads-v2/manifest.json'));
const manifest=JSON.parse(bytes);
assert.equal(manifest.schema,'leading-lambda-result-heads-v2-extension');
const digest=b=>createHash('sha256').update(b).digest('hex');
const run=(exe,args,timeout=30000)=>{
  const r=spawnSync(exe,args,{cwd:checkout,encoding:'utf8',timeout,maxBuffer:4*1024*1024});
  assert.ifError(r.error);assert.equal(r.signal,null);return r;
};
const success=(exe,args,timeout)=>{
  const r=run(exe,args,timeout);assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return r.stdout;
};
const git=(...args)=>success('git',args).trim();
const identity=()=>{
  assert.equal(git('rev-parse','HEAD'),head);assert.equal(git('write-tree'),tree);
  assert.equal(git('status','--porcelain'),'');
};
identity();
const scratch=mkdtempSync(join(tmpdir(),'atto-lambda-v2-rs-'));
try{
  const target=join(scratch,'target');
  success('cargo',['build','--locked','--release','--bin','attoc','--target-dir',target],600000);
  const compiler=join(target,'release',process.platform==='win32'?'attoc.exe':'attoc');
  const compilerSha256=digest(readFileSync(compiler));
  const rows=[];
  for(const pair of manifest.pairs)for(const fixture of pair.fixtures){
    assert.match(fixture.id,/^[a-z][a-z0-9-]*$/);
    const src=join(scratch,fixture.id+'.atto'),wasm=join(scratch,fixture.id+'.wasm');
    writeFileSync(src,fixture.source);
    const compiled=run(compiler,[src,'-o',wasm]);
    let observed;
    if(compiled.status===1){
      assert(!existsSync(wasm),'artifact published on rejection');
      const diagnostic=compiled.stderr.match(/\bE_[A-Z0-9_]+\b/)?.[0];
      assert(diagnostic,compiled.stderr);
      observed={compile:'reject',diagnostic,guest_artifact:false};
    }else{
      assert.equal(compiled.status,0,compiled.stderr);
      const guestBytes=readFileSync(wasm),artifactSha256=digest(guestBytes);
      const mod=new WebAssembly.Module(guestBytes);
      assert.deepEqual(WebAssembly.Module.imports(mod),[]);
      const guest=new WebAssembly.Instance(mod).exports;
      assert.equal(guest.panic_code.value,0,'unclean initial panic state');
      let value;
      try{value=guest.main();}
      catch(error){
        if(!(error instanceof WebAssembly.RuntimeError)||guest.panic_code.value!==1)throw error;
        observed={compile:'accept',outcome:'trap',reason:'checked-i64-overflow',artifactSha256};
      }
      if(!observed){
        assert.equal(typeof value,'bigint','full signed i64 required');
        assert.equal(guest.panic_code.value,0,'panic code set on return');
        observed={compile:'accept',outcome:'return',value:value.toString(),artifactSha256};
      }
    }
    const matches=Object.entries(pair.expected).every(([k,v])=>observed[k]===v);
    rows.push({id:fixture.id,sourceSha256:digest(fixture.source),expected:pair.expected,observed,matches});
  }
  identity();
  console.log(JSON.stringify({schema:'leading-lambda-result-heads-v2-rs-receipt',head,tree,compilerSha256,manifestSha256:digest(bytes),route:'Rust-generated Wasm guest',rows,matches:rows.filter(r=>r.matches).length}));
  if(rows.some(r=>!r.matches))process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
