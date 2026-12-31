// Actual compiler output only. The independent vector oracle never interprets
// Wasm; its predicted result is compared with both real host runtimes.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [compiler,jsPath,wasmPath]=process.argv.slice(2);
assert(compiler&&jsPath&&wasmPath);
const backends=await Promise.all([jsPath,wasmPath].map(async p=>(await import(pathToFileURL(resolve(p)).href)).createGrowingArrayGuestRunner()));
const dir=mkdtempSync(join(tmpdir(),'atto-array-corpus-'));
const budgets=[8,23,24,55,56,119,120,247,248],indices=[-1n,0n,1n,4294967296n];
let state=0x5eedn;
function value(){state=BigInt.asUintN(64,state*6364136223846793005n+1n);return BigInt.asIntN(64,state);}
function make(history){
 let ops=[];
 const count=1+history%16;
 for(let i=0;i<count;i++){
  ops.push(['add',value()]);
  if(i===0||i===3||i===7||i===15)ops.push(['size']);
  if(i===2||i===5){let k=(history+i)%(i+1);ops.push(['set',k,-9223372036854775808n],['get',k]);}
 }
 ops.push(['set',null,42n],['get',null],['size']);
 return ops;
}
function text(ops){
 const code=ops.map(([op,a,b])=>{
  if(op==='add')return 'v.add('+a+');';
  if(op==='size')return 'stdio.println(v.size);';
  const i=a===null?'chosen':String(a);
  if(op==='set')return 'v.set('+i+','+b+');';
  return 'stdio.println(v.get('+i+'));';
 }).join(' ');
 return 'fnc index():int{return 0;} pub fnc main():void{let mut Array<int> v = new Array<int>(); val int chosen=index(); '+code+' return;}';
}
function oracle(ops,budget,index){
 let values=[],cap=1,used=8,lines=[];
 for(const [op,a,b] of ops){
  if(op==='add'){
   if(values.length===cap){
    if(cap===16||used+16*cap>budget)return {status:12,lines};
    used+=16*cap;cap*=2;
   }
   values.push(a);
  }else if(op==='size')lines.push(String(values.length));
  else{
   const k=a===null?index:BigInt(a);
   if(k<0n||k>=BigInt(values.length))return {status:10,lines};
   if(op==='set')values[Number(k)]=b;
   else lines.push(values[Number(k)].toString());
  }
 }
 return {status:0,lines};
}
let modules=0,invocations=0,success=0,indexErrors=0,budgetErrors=0,lines=0;
try{
 for(let history=0;history<32;history++){
  const ops=make(history),input=join(dir,'case-'+history+'.atto'),out=join(dir,'case-'+history+'.wasm');
  writeFileSync(input,text(ops));
  const r=spawnSync(resolve(compiler),['--growing-array-host-backed-v1',input,'-o',out],{encoding:'utf8',timeout:30000});
  assert.equal(r.status,0,r.stderr);assert.equal(r.signal,null);
  const bytes=readFileSync(out);assert(WebAssembly.validate(bytes));
  const module=new WebAssembly.Module(bytes);modules++;
  for(const budget of budgets)for(const index of indices){
   const expected=oracle(ops,budget,index);
   for(let repeat=0;repeat<2;repeat++)for(const runner of backends){
    assert.deepEqual(runner.run(module,budget,index),expected,'history '+history+' budget '+budget+' index '+index);
    assert.deepEqual(runner.snapshot(),[0n,0n]);assert.equal(runner.backingBytes(),65536);
    invocations++;lines+=expected.lines.length;
    if(expected.status===0)success++;else if(expected.status===10)indexErrors++;else budgetErrors++;
   }
  }
 }
 assert.equal(modules,32);assert.equal(invocations,4608);
 assert(success>0&&indexErrors>0&&budgetErrors>0&&lines>0);
 console.log(JSON.stringify({modules,invocations,success,indexErrors,budgetErrors,lines,backends:2}));
}finally{rmSync(dir,{recursive:true,force:true});}
