// Execute linked Cranelift native objects with the checked scalar status ABI.
import assert from 'node:assert/strict';
import {auditNativeScalarImports} from './leading-lambda-v2-native-imports.mjs';
const allocAudit=process.env.ATTO_V2_ALLOC_WRAP==='1';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [checkoutArg,head,tree]=process.argv.slice(2);
assert(checkoutArg&&/^[0-9a-f]{40}$/.test(head)&&/^[0-9a-f]{40}$/.test(tree),
  'usage: node scripts/run-leading-lambda-v2-cranelift.mjs <checkout> <head> <tree>');
const checkout=resolve(checkoutArg),root=dirname(dirname(fileURLToPath(import.meta.url)));
const bytes=readFileSync(join(root,'fixtures/leading-lambda-result-heads-v2/manifest.json'));
const manifest=JSON.parse(bytes);
assert.equal(manifest.schema,'leading-lambda-result-heads-v2-extension');
const digest=b=>createHash('sha256').update(b).digest('hex');
const run=(exe,args,timeout=30000)=>{
  const r=spawnSync(exe,args,{cwd:checkout,timeout,maxBuffer:4*1024*1024});
  assert.ifError(r.error);assert.equal(r.signal,null);return r;
};
const success=(exe,args,timeout)=>{
  const r=run(exe,args,timeout);assert.equal(r.status,0,r.stderr.toString());return r.stdout;
};
const git=(...args)=>success('git',args).toString().trim();
const identity=()=>{
  assert.equal(git('rev-parse','HEAD'),head);assert.equal(git('write-tree'),tree);
  assert.equal(git('status','--porcelain'),'');
};
identity();
const scratch=mkdtempSync(join(tmpdir(),'atto-lambda-v2-clif-'));
try{
  const wrapObject=join(scratch,'alloc-wrap.o');
  const wrapFlags=['malloc','calloc','realloc','aligned_alloc','posix_memalign','free','_Znwm','_Znam','_ZdlPv','_ZdaPv'].map(x=>'-Wl,--wrap='+x);
  if(allocAudit)success('cc',['-std=c11','-O2','-Wall','-Wextra','-Werror','-c',join(root,'tests/leading_lambda_v2_alloc_wrap.c'),'-o',wrapObject]);
  const target=join(scratch,'target');
  success('cargo',['build','--locked','--release','--bin','orescranelift','--target-dir',target],600000);
  const compiler=join(target,'release','orescranelift');
  const compilerSha256=digest(readFileSync(compiler));
  const driver=join(scratch,'driver.c');
  writeFileSync(driver,[
    '#include <stdint.h>',
    '#include <inttypes.h>',
    '#include <stdio.h>',
    'extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);',
    ...(allocAudit?['extern void atto_alloc_begin(void);','extern unsigned atto_alloc_end(void);']:[]),
    'int main(void) {',
    '  const int64_t sentinel=INT64_C(1234605616436508552);',
    '  int64_t result=sentinel;',
    ...(allocAudit?['  atto_alloc_begin();']:[]),
    '  int32_t status=oreslang_scalar_entry(0,0,0,0,&result);',
    ...(allocAudit?['  if(atto_alloc_end()!=0)return 91;']:[]),
    '  if(status==0){printf("%" PRId64 "\\n",result);return 0;}',
    '  if(status==1&&result==sentinel){fputs("ATTO_CHECKED_I64_OVERFLOW\\n",stderr);return 70;}',
    '  fputs("UNEXPECTED_NATIVE_STATUS_OR_OUTPUT\\n",stderr);return 71;',
    '}'
  ].join('\n'));
  const rows=[];
  for(const pair of manifest.pairs)for(const fixture of pair.fixtures){
    assert.match(fixture.id,/^[a-z][a-z0-9-]*$/);
    const src=join(scratch,fixture.id+'.atto'),obj=join(scratch,fixture.id+'.o'),exe=join(scratch,fixture.id);
    writeFileSync(src,fixture.source);
    const compiled=run(compiler,['emit-object',src]);
    let observed,allocation;
    if(compiled.status===1){
      assert.equal(compiled.stdout.length,0,'rejected object emitted bytes');
      assert.match(compiled.stderr.toString(),/^orescranelift: .+/);
      observed={compile:'reject',diagnostic:compiled.stderr.toString().trim(),guest_artifact:false};
    }else{
      assert.equal(compiled.status,0,compiled.stderr.toString());
      assert(compiled.stdout.length>0);
      writeFileSync(obj,compiled.stdout);
      const artifactSha256=digest(compiled.stdout);
      const undefinedSymbols=allocAudit?auditNativeScalarImports(success('nm',['-u',obj]).toString(),'llvm'):undefined;
      success('cc',['-std=c11','-Wall','-Wextra','-Werror',driver,obj,...(allocAudit?[wrapObject,...wrapFlags,'-lstdc++']:[]),'-o',exe]);
      const guest=run(exe,[],10000);
      if(guest.status===70){
        assert.equal(guest.stdout.length,0);
        assert.equal(guest.stderr.toString().trim(),'ATTO_CHECKED_I64_OVERFLOW');
        observed={compile:'accept',outcome:'trap',reason:'checked-i64-overflow',artifactSha256};
      }else{
        assert.equal(guest.status,0,guest.stderr.toString());
        assert.equal(guest.stderr.length,0);
        const value=guest.stdout.toString().trim();
        assert.match(value,/^-?(0|[1-9][0-9]*)$/);
        const n=BigInt(value);assert(n>=-(1n<<63n)&&n<=(1n<<63n)-1n);
        observed={compile:'accept',outcome:'return',value,artifactSha256};
      }
      if(allocAudit)allocation={undefinedSymbols,wrappedAllocationAttempts:0,executableSha256:digest(readFileSync(exe))};
    }
    const matches=Object.entries(pair.expected).every(([k,v])=>observed[k]===v);
    rows.push({id:fixture.id,sourceSha256:digest(fixture.source),expected:pair.expected,observed,matches,...(allocation?{allocation}:{})});
  }
  identity();
  console.log(JSON.stringify({schema:'leading-lambda-result-heads-v2-cranelift-receipt',head,tree,compilerSha256,manifestSha256:digest(bytes),route:'Cranelift linked native object',rows,matches:rows.filter(r=>r.matches).length,...(allocAudit?{allocationProbe:'GNU link-wrap selected allocator/deallocator calls during guest entry; shared library internals not traced'}:{})}));
  if(rows.some(r=>!r.matches))process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
