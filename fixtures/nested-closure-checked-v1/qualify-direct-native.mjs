// Full-width direct scalar closure differential, Linux native only.
// Compiler-generated expression/body/checked operations are never replaced.
// LLVM: rename only the OS wrapper, append a typed i64 result observer.
// Forge: run the untouched emitted C++ program.
// No claim of general closure placement or physical allocation counts.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {nestedCases,sourceFor} from './corpus.mjs';
const [backend,compilerArg,toolArg,...tail]=process.argv.slice(2);
const includeArg=backend==='forge'?tail.shift():undefined;
const profile=tail.shift()??'direct-angle';
const extra=tail;
assert.ok(['direct-angle','direct-bullet'].includes(profile),'explicit supported result form');
assert.ok(['llvm','forge'].includes(backend)&&compilerArg&&toolArg&&!extra.length);
assert.equal(Boolean(includeArg),backend==='forge');
const compiler=resolve(compilerArg),tool=toolArg;
const work=mkdtempSync(join(tmpdir(),'atto-direct-closure-'));
const source=join(work,'guest.atto'),ir=join(work,'guest.ll'),cpp=join(work,'guest.cpp'),exe=join(work,'guest'),driver=join(work,'driver.cpp'),obj=join(work,'driver.o');
function invoke(cmd,args){
 const r=spawnSync(cmd,args,{encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024});
 assert.ifError(r.error);
 return r;
}
function checked(cmd,args){
 const r=invoke(cmd,args);
 assert.equal(r.signal,null,cmd+' signal');
 assert.equal(r.status,0,cmd+' '+r.stderr);
 return r.stdout;
}
try{
 if(backend==='llvm'){
  writeFileSync(driver,`#include <cstdint>
#include <cinttypes>
#include <cstdio>
#include <sys/prctl.h>
extern "C" std::int64_t atto_test_entry();
int main(){
 if(prctl(PR_SET_DUMPABLE,0,0,0,0)!=0)return 2;
 std::printf("%" PRId64 "\\n",atto_test_entry());
 return 0;
}
`);
  checked('g++',['-std=c++20','-O2','-c',driver,'-o',obj]);
 }
 let cases=0,values=0,traps=0,invocations=0;
 for(const row of nestedCases()){
  try{
   writeFileSync(source,sourceFor(row,profile));
   if(backend==='llvm'){
    const generated=checked(compiler,['--target=host',source]);
    assert.equal([...generated.matchAll(/^define i32 @main\(\)/gm)].length,1,'OS wrapper');
    assert.equal([...generated.matchAll(/^define (?:internal |private )?i64 @__oreslang_guest_main\(\)/gm)].length,1,'i64 guest');
    assert.ok(!/@(?:malloc|calloc|realloc|GC_malloc|llvm\.gcroot)\b/.test(generated));
    writeFileSync(ir,generated.replace(/^define i32 @main\(\)/m,'define i32 @atto_original_process_main()')+
      '\ndefine i64 @atto_test_entry() {\nentry:\n %result = call i64 @__oreslang_guest_main()\n ret i64 %result\n}\n');
    checked(tool,['-O2',ir,obj,'-o',exe]);
   }else{
    checked(compiler,[source,'-o',cpp]);
    assert.ok(readFileSync(cpp).length>0);
    checked(tool,['-std=c++20','-O2','-I',resolve(includeArg),cpp,'-o',exe]);
   }
   for(let repeat=0;repeat<2;repeat++){
    const actual=invoke(exe,[]);
    if(row.expected.outcome==='trap'){
      if(backend==='llvm'){assert.equal(actual.signal,'SIGILL');assert.equal(actual.status,null);}
      else{assert.equal(actual.signal,null);assert.equal(actual.status,70);assert.equal(actual.stderr,'E_OVERFLOW\n');}
      assert.equal(actual.stdout,'');
    }else{
      assert.equal(actual.signal,null);assert.equal(actual.status,0);
      assert.equal(actual.stdout,row.expected.value+'\n');assert.equal(actual.stderr,'');
    }
    invocations++;
   }
   cases++;if(row.expected.outcome==='trap')traps++;else values++;
  }catch(e){throw new Error('case '+row.id+' '+profile+' '+JSON.stringify(row),{cause:e});}
 }
 assert.deepEqual({cases,values,traps,invocations},{cases:1452,values:811,traps:641,invocations:2904});
 console.log(JSON.stringify({backend,profile,cases,values,traps,invocations,guestExecution:true}));
}finally{rmSync(work,{recursive:true,force:true});}
