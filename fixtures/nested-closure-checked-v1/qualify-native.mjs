// Execute actual compiler outputs. Never evaluate a guest with the oracle.
// Rust uses its emitted Wasm; Cranelift links its emitted native object.
// This is bounded scalar qualification, not proof of general heap elimination.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {nestedCases,sourceFor} from './corpus.mjs';

const [backend,compilerArg,...extra]=process.argv.slice(2);
assert.ok(['rust','cranelift'].includes(backend)&&compilerArg&&!extra.length,
  'usage: node qualify-native.mjs rust|cranelift /path/to/compiler');
const compiler=resolve(compilerArg);
const work=mkdtempSync(join(tmpdir(),'atto-nested-closure-'));
const source=join(work,'guest.atto'),obj=join(work,'guest.o'),driver=join(work,'driver.cpp');
const driverObj=join(work,'driver.o'),exe=join(work,'guest');
function run(command,args) {
  const r=spawnSync(command,args,{encoding:null,timeout:30000,maxBuffer:4*1024*1024});
  assert.ifError(r.error);
  assert.equal(r.signal,null,command+' '+args.join(' '));
  assert.equal(r.status,0,r.stderr.toString());
  return r.stdout;
}
function wasmOutput(bytes,expected) {
  assert.ok(WebAssembly.validate(bytes));
  const module=new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  let pos=8;
  while(pos<bytes.length){
    const id=bytes[pos++];let size=0,shift=0,v;
    do {
      assert.ok(pos<bytes.length&&shift<=28);
      v=bytes[pos++];size+=(v&127)*2**shift;shift+=7;
    } while(v&128);
    assert.ok(size<=bytes.length-pos);
    assert.notEqual(id,5,'guest linear memory is forbidden in this restricted profile');
    pos+=size;
  }
  const guest=new WebAssembly.Instance(module,{}).exports;
  assert.ok(guest.panic_code instanceof WebAssembly.Global);
  for(let i=0;i<2;i++){
    if(expected.outcome==='trap'){
      assert.throws(()=>guest.main(),WebAssembly.RuntimeError);
      assert.notEqual(guest.panic_code.value,0);
    }else{
      assert.equal(guest.main(),BigInt(expected.value));
      assert.equal(guest.panic_code.value,0);
    }
  }
}
try{
  if(backend==='cranelift'){
    writeFileSync(driver,`#include <cstdint>
#include <cinttypes>
#include <cstdio>
extern "C" std::int32_t oreslang_scalar_entry(std::int64_t,std::int64_t,std::int64_t,std::int64_t,std::int64_t*);
int main() {
 for(int i=0;i<2;i++) {
   std::int64_t out=0;
   auto status=oreslang_scalar_entry(0,0,0,0,&out);
   if(status==1) std::puts("trap");
   else if(status==0) std::printf("value:%" PRId64 "\\n",out);
   else return 2;
 }
 return 0;
}
`);
    run('g++',['-std=c++20','-O2','-c',driver,'-o',driverObj]);
  }
  let values=0,traps=0,invocations=0,cases=0;
  for(const row of nestedCases()){
    try {
      writeFileSync(source,sourceFor(row,'factory'));
      const bytes=run(compiler,backend==='rust'?[source]:['emit-object',source]);
      assert.ok(bytes.length,'empty emitted guest');
      if(backend==='rust') wasmOutput(bytes,row.expected);
      else {
        writeFileSync(obj,bytes);
        assert.equal(run('nm',['-u',obj]).length,0,'unexpected undefined guest symbol');
        run('g++',[driverObj,obj,'-o',exe]);
        const expected=row.expected.outcome==='trap'?'trap':'value:'+row.expected.value;
        assert.equal(run(exe,[]).toString(),expected+'\n'+expected+'\n');
      }
      cases++;invocations+=2;
      if(row.expected.outcome==='trap')traps++;else values++;
    } catch(e) {
      throw new Error('case '+row.id+' '+JSON.stringify(row),{cause:e});
    }
  }
  assert.deepEqual({cases,values,traps,invocations},{cases:1452,values:811,traps:641,invocations:2904});
  console.log(JSON.stringify({backend,cases,values,traps,invocations,guestExecution:true}));
}finally{rmSync(work,{recursive:true,force:true});}
