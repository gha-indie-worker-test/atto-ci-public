// Native LLVM and standalone Wasm adapter V2 routes. The native probe
// bypasses only the process exit-status wrapper, not guest arithmetic.
import assert from 'node:assert/strict';
import {auditNativeScalarImports} from './leading-lambda-v2-native-imports.mjs';
const nativeAudit=process.env.ATTO_V2_NATIVE_IMPORT_AUDIT==='1';
const allocAudit=process.env.ATTO_V2_ALLOC_WRAP==='1';
assert(!allocAudit||nativeAudit,'allocation probe requires object audit');
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {assertScalarOverflowWitness} from './leading-lambda-v2-overflow-witness.mjs';
const [route,checkoutArg,head,tree,llvmDir,wasmArg,wasmHead,wasmTree]=process.argv.slice(2);
const sha=x=>/^[0-9a-f]{40}$/.test(x??'');
assert(['llvm','wasm'].includes(route)&&checkoutArg&&sha(head)&&sha(tree)&&llvmDir&&
  (route==='llvm'||(wasmArg&&sha(wasmHead)&&sha(wasmTree))),
  'usage: node scripts/run-leading-lambda-v2-llvm-wasm.mjs <llvm|wasm> <llvm-checkout> <head> <tree> <LLVM_DIR> [wasm-checkout wasm-head wasm-tree]');
const checkout=resolve(checkoutArg),root=dirname(dirname(fileURLToPath(import.meta.url)));
const bytes=readFileSync(join(root,'fixtures/leading-lambda-result-heads-v2/manifest.json'));
const manifest=JSON.parse(bytes);
assert.equal(manifest.schema,'leading-lambda-result-heads-v2-extension');
const digest=b=>createHash('sha256').update(b).digest('hex');
const run=(exe,args,timeout=30000,cwd=checkout)=>{
  const r=spawnSync(exe,args,{cwd,encoding:'utf8',timeout,maxBuffer:8*1024*1024});
  assert.ifError(r.error);return r;
};
const success=(exe,args,timeout,cwd)=>{
  const r=run(exe,args,timeout,cwd);
  assert.equal(r.signal,null);assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return r.stdout;
};
const identity=(dir,h,t)=>{
  const git=(...args)=>success('git',args,30000,dir).trim();
  assert.equal(git('rev-parse','HEAD'),h);assert.equal(git('write-tree'),t);
  assert.equal(git('status','--porcelain'),'');
};
identity(checkout,head,tree);
let adapter;
const wasmCheckout=wasmArg?resolve(wasmArg):null;
if(route==='wasm'){
  identity(wasmCheckout,wasmHead,wasmTree);
  ({compileOresToWasm:adapter}=await import(pathToFileURL(join(wasmCheckout,'scripts/compile-ores.mjs'))));
}
const scratch=mkdtempSync(join(tmpdir(),'atto-lambda-v2-llvm-'));
try{
  const wrapObject=join(scratch,'alloc-wrap.o');
  const wrapFlags=['malloc','calloc','realloc','aligned_alloc','posix_memalign','free','_Znwm','_Znam','_ZdlPv','_ZdaPv'].map(x=>'-Wl,--wrap='+x);
  if(allocAudit)success('cc',['-std=c11','-O2','-Wall','-Wextra','-Werror','-c',join(root,'tests/leading_lambda_v2_alloc_wrap.c'),'-o',wrapObject]);
  const build=join(scratch,'build');
  success('cmake',['-S',checkout,'-B',build,'-DCMAKE_BUILD_TYPE=Release','-DBUILD_TESTING=OFF','-DLLVM_DIR='+resolve(llvmDir)],120000);
  success('cmake',['--build',build,'--target','oreslang-llvmc','--parallel','2'],900000);
  const compiler=join(build,'oreslang-llvmc');
  const compilerSha256=digest(readFileSync(compiler));
  const driver=join(scratch,'driver.c');
  writeFileSync(driver,'#include <stdint.h>\n#include <inttypes.h>\n#include <stdio.h>\nextern int64_t atto_v2_full_width(void);\nint main(void){printf("%" PRId64 "\\n",atto_v2_full_width());return 0;}\n');
  if(allocAudit){
    assert.equal(route,'llvm');
    writeFileSync(driver,"#include <stdint.h>\n#include <inttypes.h>\n#include <stdio.h>\nextern int64_t atto_v2_full_width(void);\nextern void atto_alloc_begin(void);\nextern unsigned atto_alloc_end(void);\nint main(void){atto_alloc_begin();int64_t result=atto_v2_full_width();if(atto_alloc_end()!=0)return 91;printf(\"%\" PRId64 \"\\n\",result);return 0;}\n");
  }
  const rows=[];
  for(const pair of manifest.pairs)for(const fixture of pair.fixtures){
    assert.match(fixture.id,/^[a-z][a-z0-9-]*$/);
    // The standalone adapter stages every input under this basename.
    const src=join(scratch,'source.atto');
    writeFileSync(src,fixture.source);
    const args=route==='wasm'?['--tree-shake','--tree-shake-root=main','--target=wasm32',src]:[src];
    const compiled=run(compiler,args);
    assert.equal(compiled.signal,null);
    let observed,variants=[];
    if(compiled.status!==0){
      assert.equal(compiled.stdout,'','rejected source emitted IR');
      assert.match(compiled.stderr,/^oreslang-llvmc: /);
      // For Wasm, require the real adapter also to reject without publication.
      if(adapter){
        const output=join(scratch,fixture.id+'.wasm');
        await assert.rejects(()=>adapter({compiler,compilerSha256,source:src,output,environment:'browser'}),/oreslang-llvmc:/);
        assert(!existsSync(output),'adapter published rejected guest');
      }
      observed={compile:'reject',diagnostic:compiled.stderr.trim(),guest_artifact:false};
    }else{
      const ir=compiled.stdout,irSha256=digest(ir);
      if(route==='wasm'){
        const output=join(scratch,fixture.id+'.wasm');
        const record=await adapter({compiler,compilerSha256,source:src,output,environment:'browser'});
        assert.equal(record.llvmIrSha256,irSha256,'adapter IR differs from independently inspected IR');
        const artifact=readFileSync(output),artifactSha256=digest(artifact);
        const mod=new WebAssembly.Module(artifact);
        assert.deepEqual(WebAssembly.Module.imports(mod),[]);
        const guest=new WebAssembly.Instance(mod).exports;
        let value;
        try{value=guest.main();}
        catch(error){
          if(!(error instanceof WebAssembly.RuntimeError))throw error;
          assertScalarOverflowWitness(ir,'main');
          observed={compile:'accept',outcome:'trap',reason:'checked-i64-overflow',artifactSha256};
        }
        if(!observed){
          assert.equal(typeof value,'bigint');
          observed={compile:'accept',outcome:'return',value:value.toString(),artifactSha256};
        }
      }else{
        assert.match(ir,/^define[^\n]*\bi64\s+@__oreslang_guest_main\(\)/m);
        assert.equal((ir.match(/@main\b/g)||[]).length,1,'unexpected host main references');
        assert.match(ir,/^define[^\n]*\bi32\s+@main\(\)/m);
        assert(!ir.includes('@atto_v2_full_width')&&!ir.includes('@atto_v2_unused_os_main'));
        const adapted=ir.replace(/@main\b/,'@atto_v2_unused_os_main')+
          '\ndefine i64 @atto_v2_full_width() {\nentry:\n  %r = call i64 @__oreslang_guest_main()\n  ret i64 %r\n}\n';
        const ll=join(scratch,fixture.id+'.ll');
        writeFileSync(ll,adapted);
        for(const opt of ['0','2']){
          const obj=join(scratch,fixture.id+'-O'+opt+'.o'),exe=join(scratch,fixture.id+'-O'+opt);
          success('clang',['-O'+opt,'-x','ir','-c',ll,'-o',obj],120000);
          const undefinedSymbols=nativeAudit?auditNativeScalarImports(success('nm',['-u',obj]),'llvm'):undefined;
          success('clang',['-std=c11',driver,obj,...(allocAudit?[wrapObject,...wrapFlags,'-lstdc++']:[]),'-o',exe],120000);
          const result=run(exe,[],10000);
          let outcome;
          if(['SIGILL','SIGTRAP'].includes(result.signal)){
            assert.equal(result.stdout,'');assert.equal(result.stderr,'');
            assertScalarOverflowWitness(ir,'__oreslang_guest_main');
            outcome={compile:'accept',outcome:'trap',reason:'checked-i64-overflow',artifactSha256:irSha256};
          }else{
            assert.equal(result.signal,null);assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
            const value=result.stdout.trim();
            assert.match(value,/^-?(0|[1-9][0-9]*)$/);
            const n=BigInt(value);assert(n>=-(1n<<63n)&&n<=(1n<<63n)-1n);
            outcome={compile:'accept',outcome:'return',value,artifactSha256:irSha256};
          }
          if(observed)assert.deepEqual(outcome,observed,'optimization changed outcome');
          observed=outcome;
          variants.push({optimization:opt,adaptedIrSha256:digest(adapted),objectSha256:digest(readFileSync(obj)),executableSha256:digest(readFileSync(exe)),...(nativeAudit?{undefinedSymbols}: {}),...(allocAudit?{wrappedAllocationAttempts:0}: {})});
        }
      }
    }
    const matches=Object.entries(pair.expected).every(([k,v])=>observed[k]===v);
    rows.push({id:fixture.id,sourceSha256:digest(fixture.source),expected:pair.expected,observed,variants,matches});
  }
  identity(checkout,head,tree);
  if(adapter)identity(wasmCheckout,wasmHead,wasmTree);
  console.log(JSON.stringify({schema:'leading-lambda-result-heads-v2-'+route+'-receipt',head,tree,compilerSha256,manifestSha256:digest(bytes),route:route==='llvm'?'LLVM native full-width guest entry (adapted OS wrapper)':'LLVM frontend via standalone Wasm adapter',...(adapter?{wasmHead,wasmTree}:{}),rows,matches:rows.filter(r=>r.matches).length,...(nativeAudit?{nativeImportAudit:'guest ELF undefined dependency inventory; host libraries not traced'}:{}),...(allocAudit?{allocationProbe:'GNU link-wrap selected allocator/deallocator calls during guest entry; shared library internals not traced'}:{})}));
  if(rows.some(r=>!r.matches))process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
