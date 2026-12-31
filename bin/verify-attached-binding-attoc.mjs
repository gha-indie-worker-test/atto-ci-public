// Source-local attoc execution adapter. This does not build or authenticate
// the compiler; the caller must independently bind the binary to its source head.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateAttachedContract } from './attached-binding-admission.mjs';
import { requireNormalExit, requireCompileRejection } from './binding-runner-admission.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const contract=JSON.parse(readFileSync(join(root,'contracts/attached-binding-attoc-v1.json'),'utf8'));
validateAttachedContract(contract);
const compiler=process.env.ATTOC;
assert.ok(compiler && resolve(compiler)===compiler,'ATTOC must be an absolute path');
const executable=realpathSync(compiler);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const binaryHash=hash(readFileSync(executable));
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const tmp=mkdtempSync(join(tmpdir(),'atto-attached-bindings-'));
const results=[];
try {
  for(const c of contract.required_cases){
    const input=join(root,c.path);
    assert.ok(lstatSync(input).isFile() && realpathSync(input)===input,c.id+' noncanonical fixture');
    const bytes=readFileSync(input);
    assert.equal(gitBlob(bytes),c.source_blob,c.id+' source blob mismatch');
    for(const [mode,flags,ext] of [['wasm',[],'wasm'],['esm',['--emit=js'],'mjs']]){
      const label=c.id+'/'+mode;
      const out=join(tmp,c.id+'.'+ext);
      assert.equal(existsSync(out),false,label);
      const run=spawnSync(executable,[...flags,input,'-o',out],{encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
      requireNormalExit(run);
      if(c.kind==='fail'){
        requireCompileRejection(run,c.expected_error,input);
        assert.equal(existsSync(out),false,label+' rejected artifact');
        results.push({id:c.id,mode,outcome:'rejected',diagnostic:c.expected_error,source_blob:c.source_blob});
        continue;
      }
      assert.equal(run.status,0,label+': '+run.stderr);
      assert.ok(lstatSync(out).isFile(),label+' artifact');
      const artifact=readFileSync(out);
      let exports;
      if(mode==='wasm'){
        const mod=new WebAssembly.Module(artifact);
        assert.deepEqual(WebAssembly.Module.imports(mod),[],label+' host imports');
        assert.ok(WebAssembly.Module.exports(mod).every(e=>e.kind!=='memory'),label+' memory export');
        exports=new WebAssembly.Instance(mod,{}).exports;
      }else{
        const esm=await import(pathToFileURL(out).href);
        exports=esm.instantiate({}).exports;
      }
      assert.deepEqual(Object.keys(exports).sort(),['main','panic_code'],label+' ABI');
      for(let repeat=0;repeat<2;repeat++){
        assert.equal(exports.main(),BigInt(c.expected_exit),label);
        assert.equal(Number(exports.panic_code.value),0,label+' panic');
      }
      results.push({id:c.id,mode,outcome:'executed',exit:c.expected_exit,source_blob:c.source_blob,artifact_sha256:hash(artifact)});
    }
    assert.equal(gitBlob(readFileSync(input)),c.source_blob,c.id+' source changed during execution');
  }
  assert.equal(hash(readFileSync(executable)),binaryHash,'compiler changed during execution');
  assert.equal(results.length,20);
  console.log(JSON.stringify({schema:'attached-binding-local-receipt-v1',compiler_sha256:binaryHash,
    expected_candidate_head:contract.candidate_head,source_head_authenticated:false,results}));
}finally{rmSync(tmp,{recursive:true,force:true});}
