// Execute production Forge generated C++ at O0 and O2.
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
import {fileURLToPath} from 'node:url';
const [checkoutArg,head,tree]=process.argv.slice(2);
assert(checkoutArg&&/^[0-9a-f]{40}$/.test(head)&&/^[0-9a-f]{40}$/.test(tree),
  'usage: node scripts/run-leading-lambda-v2-forge.mjs <checkout> <head> <tree>');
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
const scratch=mkdtempSync(join(tmpdir(),'atto-lambda-v2-forge-'));
try{
  const wrapObject=join(scratch,'alloc-wrap.o');
  const wrapFlags=['malloc','calloc','realloc','aligned_alloc','posix_memalign','free','_Znwm','_Znam','_ZdlPv','_ZdaPv'].map(x=>'-Wl,--wrap='+x);
  if(allocAudit)success('cc',['-std=c11','-O2','-Wall','-Wextra','-Werror','-c',join(root,'tests/leading_lambda_v2_alloc_wrap.c'),'-o',wrapObject]);
  const compiler=join(scratch,'forge_scalar');
  success('c++',['-std=c++20','-O2','-I'+join(checkout,'include'),join(checkout,'tools/forge_scalar.cpp'),'-o',compiler],300000);
  const compilerSha256=digest(readFileSync(compiler));
  const driver=join(scratch,'alloc-driver.cpp');
  if(allocAudit)writeFileSync(driver,"extern int atto_forge_guest_main(void);\nextern \"C\" void atto_alloc_begin(void);\nextern \"C\" unsigned atto_alloc_end(void);\nint main(void){atto_alloc_begin();int status=atto_forge_guest_main();if(atto_alloc_end()!=0)return 91;return status;}\n");
  const driverObject=join(scratch,'alloc-driver.o');
  if(allocAudit)success('c++',['-std=c++20','-Wall','-Wextra','-Werror','-c',driver,'-o',driverObject]);
  const rows=[];
  for(const pair of manifest.pairs)for(const fixture of pair.fixtures){
    assert.match(fixture.id,/^[a-z][a-z0-9-]*$/);
    const src=join(scratch,fixture.id+'.atto'),cpp=join(scratch,fixture.id+'.cpp');
    writeFileSync(src,fixture.source);
    const compiled=run(compiler,[src,'-o',cpp]);
    let observed,variants=[];
    if(compiled.status===2){
      assert(!existsSync(cpp)&&!existsSync(cpp+'.part'),'artifact published on rejection');
      assert.equal(compiled.stdout,'');
      assert.match(compiled.stderr,/^E_[A-Z0-9_]+/);
      observed={compile:'reject',diagnostic:compiled.stderr.trim(),guest_artifact:false};
    }else{
      assert.equal(compiled.status,0,compiled.stderr);
      const artifactSha256=digest(readFileSync(cpp));
      for(const opt of ['0','2']){
        const exe=join(scratch,fixture.id+'-O'+opt);
        let objectAudit;
        if(nativeAudit){
          const obj=exe+'.o';
          success('c++',['-std=c++20','-O'+opt,'-I'+join(checkout,'include'),...(allocAudit?['-Dmain=atto_forge_guest_main']:[]),'-c',cpp,'-o',obj],120000);
          const undefinedSymbols=auditNativeScalarImports(success('nm',['-u',obj]),'forge');
          objectAudit={undefinedSymbols,objectSha256:digest(readFileSync(obj))};
          success('c++',[obj,...(allocAudit?[driverObject,wrapObject,...wrapFlags]:[]),'-o',exe],120000);
        }else success('c++',['-std=c++20','-O'+opt,'-I'+join(checkout,'include'),cpp,'-o',exe],120000);
        const guest=run(exe,[],10000);
        let outcome;
        if(guest.status===70){
          assert.equal(guest.stdout,'');assert.equal(guest.stderr,'E_OVERFLOW\n');
          outcome={compile:'accept',outcome:'trap',reason:'checked-i64-overflow',artifactSha256};
        }else{
          assert.equal(guest.status,0,guest.stderr);assert.equal(guest.stderr,'');
          const value=guest.stdout.trim();
          assert.match(value,/^-?(0|[1-9][0-9]*)$/);
          const n=BigInt(value);assert(n>=-(1n<<63n)&&n<=(1n<<63n)-1n);
          outcome={compile:'accept',outcome:'return',value,artifactSha256};
        }
        if(observed)assert.deepEqual(outcome,observed,'optimization changed outcome');
        observed=outcome;variants.push({optimization:opt,executableSha256:digest(readFileSync(exe)),...(objectAudit??{}),...(allocAudit?{wrappedAllocationAttempts:0}: {})});
      }
    }
    const matches=Object.entries(pair.expected).every(([k,v])=>observed[k]===v);
    rows.push({id:fixture.id,sourceSha256:digest(fixture.source),expected:pair.expected,observed,variants,matches});
  }
  identity();
  console.log(JSON.stringify({schema:'leading-lambda-result-heads-v2-forge-receipt',head,tree,compilerSha256,manifestSha256:digest(bytes),route:'Forge generated native C++',rows,matches:rows.filter(r=>r.matches).length,...(nativeAudit?{nativeImportAudit:'guest ELF undefined dependency inventory; host libraries not traced'}:{}),...(allocAudit?{allocationProbe:'GNU link-wrap selected allocator/deallocator calls during guest entry; shared library internals not traced'}:{})}));
  if(rows.some(r=>!r.matches))process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
