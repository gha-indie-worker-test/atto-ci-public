// Actual native compiler output. Independent vector and growth-charge oracle.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const [llvm,forge,clif,headers]=process.argv.slice(2).map(resolveArg=>resolve(resolveArg));
assert(llvm&&forge&&clif&&headers);
const dir=mkdtempSync(join(tmpdir(),'atto-native-array-corpus-'));
const budgets=[8,23,24,55,56,119,120,247,248],indices=[-1n,0n,1n,4294967296n];
let rng=0x5eedn;
function val(){rng=BigInt.asUintN(64,rng*6364136223846793005n+1n);return BigInt.asIntN(64,rng);}
function make(h){
 let ops=[],n=1+h%16;
 for(let i=0;i<n;i++){
  ops.push(['add',val()]);
  if(i===0||i===3||i===7||i===15)ops.push(['size']);
  if(i===2||i===5){let k=(h+i)%(i+1);ops.push(['set',k,-9223372036854775808n],['get',k]);}
 }
 ops.push(['set',null,42n],['get',null],['size']);return ops;
}
function source(ops){
 const code=ops.map(([op,a,b])=>{
  if(op==='add')return 'v.add('+a+');';
  if(op==='size')return 'stdio.println(v.size);';
  const i=a===null?'chosen':String(a);
  return op==='set'?'v.set('+i+','+b+');':'stdio.println(v.get('+i+'));';
 }).join(' ');
 return 'fnc index():int{return 0;} pub fnc main():void{let mut Array<int> v = new Array<int>(); val int chosen=index(); '+code+' return;}';
}
function oracle(ops,budget,index){
 const values=[],lines=[];let cap=1,used=8;
 for(const [op,a,b] of ops){
  if(op==='add'){
   if(values.length===cap){if(cap===16||used+16*cap>budget)return {status:12,lines};used+=16*cap;cap*=2;}
   values.push(a);
  }else if(op==='size')lines.push(String(values.length));
  else{
   const k=a===null?index:BigInt(a);
   if(k<0n||k>=BigInt(values.length))return {status:10,lines};
   if(op==='set')values[Number(k)]=b;else lines.push(values[Number(k)].toString());
  }
 }return {status:0,lines};
}
function run(cmd,args,input=null,encoding='utf8'){
 const r=spawnSync(cmd,args,{input,encoding,timeout:30000,maxBuffer:4*1024*1024});
 assert.ifError(r.error);assert.equal(r.signal,null,cmd);assert.equal(r.status,0,String(r.stderr));return r.stdout;
}
const driver=resolve('verification/native-host-backed-array-v1/driver.cpp'),driverObj=join(dir,'driver.o');
const stats=Object.fromEntries(['llvm','forge','cranelift'].map(b=>[b,{programs:0,runs:0,success:0,indexErrors:0,budgetErrors:0,lines:0}]));
try{
 run('g++',['-std=c++20','-O2','-Wall','-Wextra','-Werror','-pthread','-I'+headers,'-c',driver,'-o',driverObj]);
 for(let h=0;h<32;h++){
  const ops=make(h),input=join(dir,'case-'+h+'.atto'),ir=join(dir,'case-'+h+'.ll'),asm=join(dir,'case-'+h+'.s');
  writeFileSync(input,source(ops));run(llvm,[input,'-o',ir,'--growing-array-host-backed-v1']);
  writeFileSync(asm,run(forge,['emit-growing-array-host-backed-v1','x86_64',input]));
  let requests=[],expected=[],counts={runs:0,success:0,indexErrors:0,budgetErrors:0,lines:0};
  for(const b of budgets)for(const i of indices)for(let rep=0;rep<2;rep++){
   const e=oracle(ops,b,i);requests.push(i+' '+b);expected.push([e.status,...e.lines].join(' '));
   counts.runs++;counts.lines+=e.lines.length;
   if(e.status===0)counts.success++;else if(e.status===10)counts.indexErrors++;else counts.budgetErrors++;
  }
  for(const [b,cmd] of [['llvm',llvm],['forge',forge],['cranelift',clif]]){
   const obj=join(dir,b+'-'+h+'.o'),bin=join(dir,b+'-'+h);
   if(b==='llvm')run('clang',['-O2','-x','ir','-c',ir,'-o',obj]);
   else if(b==='forge')run('gcc',['-c',asm,'-o',obj]);
   else writeFileSync(obj,run(cmd,['emit-growing-array-host-backed-v1',input],null,null));
   assert.equal(readFileSync(obj).subarray(0,4).toString('hex'),'7f454c46');
   run('g++',[driverObj,obj,'-pthread','-Wl,--wrap=printf','-o',bin]);
   assert.equal(run(bin,[],requests.join('\n')+'\n'),expected.join('\n')+'\n',b+' history '+h);
   let s=stats[b];s.programs++;for(const k of Object.keys(counts))s[k]+=counts[k];
  }
 }
 for(const [b,s] of Object.entries(stats)){
  assert.equal(s.programs,32);assert.equal(s.runs,2304);assert(s.success>0&&s.indexErrors>0&&s.budgetErrors>0);
  assert.deepEqual(s,stats.llvm);console.log(JSON.stringify({backend:b,...s}));
 }
 console.log('NATIVE_ARRAY_CORPUS_PASS programs=96 invocations=6912');
}finally{rmSync(dir,{recursive:true,force:true});}
