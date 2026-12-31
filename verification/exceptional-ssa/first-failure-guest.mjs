// Actual restricted checked-i64 guest correspondence; not arbitrary CFG refinement.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [backend,compilerArg]=process.argv.slice(2);
assert.ok(['js','rust-wasm','cranelift','llvm'].includes(backend)&&compilerArg&&process.argv.length===4);
const compiler=resolve(compilerArg);
const work=mkdtempSync(join(tmpdir(),'atto-first-failure-'));
const lo=-(1n<<63n),hi=(1n<<63n)-1n;
const edge=[lo,lo+1n,-2n,-1n,0n,1n,2n,hi-1n,hi];
const shapes=[
  {name:'add_mul_div',expr:'((a+b)*c)/d',ops:['+','*','/']},
  {name:'mul_add_div',expr:'((a*b)+c)/d',ops:['*','+','/']},
  {name:'div_add_mul',expr:'((a/b)+c)*d',ops:['/','+','*']},
];
const sentinels=[lo,73n,hi];
function oracle(shape,args,mutant='') {
  let v=args[0];
  if(mutant==='eager-zero'&&shape.ops.some((op,i)=>op==='/'&&args[i+1]===0n))return [2,null,'zero'];
  for(const [i,op] of shape.ops.entries()){
    const b=args[i+1];
    if(op==='/'&&b===0n)return mutant==='catch-all'?[0,73n,'overflow']:[2,null,'zero'];
    v=op==='+'?v+b:op==='*'?v*b:v/b;
    if((v<lo||v>hi)&&mutant!=='unchecked-prefix')return [0,73n,'overflow'];
  }
  return v<lo||v>hi?[0,73n,'overflow']:[0,v,'normal'];
}
const dynamic=shape=>'pub fnc main(a:int,b:int,c:int,d:int):int{try{return '+shape.expr+';}catch(err){if err is type ArithmeticOverflowError{return 73;}else{throw err;}}finally{}}\n';
const closed=(shape,args)=>'pub fnc main():int{try{return '+shape.expr.replace(/[abcd]/g,k=>'('+args['abcd'.indexOf(k)].toString()+')')+';}catch(err){if err is type ArithmeticOverflowError{return 73;}else{throw err;}}finally{}}\n';
const vectors=[
 [2n,3n,4n,2n],[hi,1n,2n,0n],[lo,-1n,0n,1n],[1n,0n,hi,0n],
 [lo,1n,-1n,1n],[0n,hi,hi,0n],[hi,-1n,2n,2n],[lo,0n,0n,0n],
 [1n,2n,3n,4n],[1n,1n,1n,1n],[hi,hi,0n,1n],[0n,0n,0n,1n],
];
const digest=createHash('sha256');
let compiled=0,observations=0,slotChecks=0;
const routes={normal:0,overflow:0,zero:0},mutants={'eager-zero':0,'catch-all':0,'unchecked-prefix':0};
function invoke(exe,args,opts={}){
 const r=spawnSync(exe,args,{encoding:'utf8',timeout:120000,maxBuffer:32*1024*1024,...opts});
 assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');return r.stdout;
}
const driver='#include <stdint.h>\n#include <inttypes.h>\n#include <stdio.h>\nextern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);\nint main(void){int64_t a,b,c,d,out;int rc;while((rc=scanf("%" SCNd64 " %" SCNd64 " %" SCNd64 " %" SCNd64 " %" SCNd64,&a,&b,&c,&d,&out))==5){int32_t s=oreslang_scalar_entry(a,b,c,d,&out);printf("%" PRId32 " %" PRId64 "\\n",s,out);}return rc==EOF?0:1;}\n';
const js=backend==='js'?await import(pathToFileURL(compiler).href):null;
async function qualify(src,rows,shape){
 digest.update(src);compiled++;
 const input=join(work,'guest.atto'),artifact=join(work,'guest.wasm');
 writeFileSync(input,src);rmSync(artifact,{force:true});
 const expected=rows.map(([args,prior])=>{const [status,value,route]=oracle(shape,args);routes[route]++;observations++;return [status,status===0?value:prior]});
 if(backend==='js'){
   const emitted=js.compileProgramV2(src);
   assert.equal(js.compileProgramV2(src),emitted);
   const guest=await import('data:text/javascript;base64,'+Buffer.from(emitted).toString('base64'));
   for(const [i,[args]] of rows.entries()){
     let status=0,value=null;
     try{value=guest.main(...(src.includes('main():')?[]:args));}
     catch(e){assert.equal(e.code,'division_by_zero');status=2;}
     assert.equal(status,expected[i][0]);if(status===0)assert.equal(value,expected[i][1]);
   }
 }else if(backend==='rust-wasm'){
   invoke(compiler,['--typed-overflow-recovery-v1',input,'-o',artifact]);
   const bytes=readFileSync(artifact),m=new WebAssembly.Module(bytes);
   assert.deepEqual(WebAssembly.Module.imports(m),[]);
   const {exports:e}=new WebAssembly.Instance(m);
   const p=Number(e.__heap_base.value),mem=new DataView(e.memory.buffer);
   assert.equal(p%8,0);assert.ok(p+8<=mem.byteLength);
   for(const [i,[args,prior]] of rows.entries()){
     mem.setBigInt64(p,prior,true);
     const status=e.oreslang_scalar_entry(...(src.includes('main():')?[0n,0n,0n,0n]:args),p);
     assert.deepEqual([status,mem.getBigInt64(p,true)],expected[i]);slotChecks++;
   }
   assert.equal(e.memory.buffer,mem.buffer);
 }else{
   const object=join(work,'guest.o'),ir=join(work,'guest.ll'),c=join(work,'driver.c'),exe=join(work,'guest');
   if(backend==='llvm'){
     writeFileSync(ir,invoke(compiler,['--typed-overflow-recovery-v1',input]));
     invoke('clang',['-Wno-override-module','-O2','-c',ir,'-o',object]);
   }else{
     const r=spawnSync(compiler,['emit-object',input],{timeout:120000,maxBuffer:32*1024*1024});
     assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stderr.toString());assert.equal(r.stderr.length,0);assert.ok(r.stdout.length>0);
     writeFileSync(object,r.stdout);
   }
   assert.equal(invoke('nm',['-u',object]),'');
   writeFileSync(c,driver);
   const stdin=rows.map(([args,prior])=>[...(src.includes('main():')?[0n,0n,0n,0n]:args),prior].join(' ')).join('\n')+'\n';
   const want=expected.map(x=>x.join(' ')).join('\n')+'\n';
   for(const opt of ['-O0','-O2']){
     invoke('clang',['-std=c11',opt,'-Wall','-Wextra','-Werror','-fsanitize=undefined','-fno-sanitize-recover=all',c,object,'-o',exe]);
     assert.equal(invoke(exe,[],{input:stdin}),want);slotChecks+=rows.length;
   }
 }
}
try{
 for(const shape of shapes){
   const all=[];
   for(const a of edge)for(const b of edge)for(const c of edge)for(const d of edge){
     const args=[a,b,c,d],want=oracle(shape,args);
     for(const m of Object.keys(mutants)){const got=oracle(shape,args,m);if(got[0]!==want[0]||got[1]!==want[1])mutants[m]++;}
     for(const prior of sentinels)all.push([args,prior]);
   }
   if(backend!=='llvm')await qualify(dynamic(shape),all,shape);
   for(const args of vectors)await qualify(closed(shape,args),sentinels.map(prior=>[args,prior]),shape);
 }
 for(const [m,n] of Object.entries(mutants))assert.ok(n>0,'undetected oracle mutation '+m);
 for(const [r,n] of Object.entries(routes))assert.ok(n>0,'unobserved route '+r);
 assert.equal(compiled,backend==='llvm'?36:39);
 assert.equal(observations,backend==='llvm'?108:59157);
 console.log(JSON.stringify({scope:'ACTUAL_RESTRICTED_GUEST_ONLY',backend,compiled,observations,slotChecks,routes,mutants,sourceDigest:digest.digest('hex')}));
}finally{rmSync(work,{recursive:true,force:true})}
