import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
const [backend,compilerArg,rootArg]=process.argv.slice(2);
assert.ok(['rust','cranelift'].includes(backend));
const compiler=resolve(compilerArg),root=resolve(rootArg);
const hash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const manifest=readFileSync(join(root,'manifest.json'));
assert.equal(hash(manifest),'505430c606f28d3033ce6b21d4e68d781509242e');
const cases=JSON.parse(manifest).fixtures;
assert.equal(cases.length,14);
const work=mkdtempSync(join(tmpdir(),'inline-factory-'));
const invoke=(args)=>spawnSync(compiler,args,{encoding:null,timeout:30000,maxBuffer:4*1024*1024});
function wasm(b,expected){
 assert.ok(WebAssembly.validate(b));
 const mod=new WebAssembly.Module(b);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
 let i=8;while(i<b.length){const id=b[i++];let len=0,shift=0,v;do{assert.ok(i<b.length&&shift<=28);v=b[i++];len+=(v&127)*2**shift;shift+=7;}while(v&128);assert.ok(len<=b.length-i);assert.notEqual(id,5,'guest memory section');i+=len;}
 // Run the guest in a separate process: synchronous Wasm cannot be interrupted
 // by a timer in this process. Timeout, signal and failed assertions are failures.
 const guestPath=join(work,'guest.wasm');writeFileSync(guestPath,b);
 const worker=`import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';const [path,expect]=process.argv.slice(1);const expected=JSON.parse(expect);const g=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path)),{}).exports;if(expected.outcome==='trap'){assert.throws(()=>g.main(),WebAssembly.RuntimeError);assert.notEqual(g.panic_code.value,0);}else{for(let i=0;i<2;i++){assert.equal(g.main(),BigInt(expected.value));assert.equal(g.panic_code.value,0);}}`;
 const result=spawnSync(process.execPath,['--input-type=module','-e',worker,guestPath,JSON.stringify(expected)],{timeout:30000,maxBuffer:1024*1024,killSignal:'SIGKILL'});
 assert.ifError(result.error);assert.equal(result.signal,null);assert.equal(result.status,0,result.stderr?.toString());
}
function check(path,expected){
 const r=invoke(backend==='rust'?[path]:['emit-object',path]);
 assert.ifError(r.error);assert.equal(r.signal,null);
 if(expected.compile==='reject'){assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.ok(r.stderr.length);return;}
 assert.equal(r.status,0,r.stderr.toString());assert.ok(r.stdout.length);
 if(backend==='rust'){wasm(r.stdout,expected);return;}
 const obj=join(work,'guest.o');writeFileSync(obj,r.stdout);
 assert.equal(execFileSync('nm',['-u',obj],{timeout:30000,maxBuffer:1024*1024}).length,0);
 const driver=join(work,'driver.cpp'),exe=join(work,'guest');
 writeFileSync(driver,`#include <cstdint>
extern "C" std::int32_t oreslang_scalar_entry(std::int64_t,std::int64_t,std::int64_t,std::int64_t,std::int64_t*);
int main(){std::int64_t out=-1;int status=oreslang_scalar_entry(0,0,0,0,&out);return ${expected.outcome==='trap'?'status==1?0:1':`status==0&&out==${expected.value}?0:1`};}
`);
 execFileSync('g++',['-O2',driver,obj,'-o',exe],{timeout:30000,maxBuffer:1024*1024});execFileSync(exe,[],{timeout:30000,maxBuffer:1024*1024});
}
try{
 let values=0,traps=0,denials=0,generated=0;
 for(const c of cases){assert.match(c.id,/^[a-z][a-z0-9-]*$/);const path=join(root,c.id+'.atto');assert.equal(hash(readFileSync(path)),c.git_blob);check(path,c.expected);if(c.expected.outcome==='value')values++;else if(c.expected.outcome==='trap')traps++;else denials++;console.log('INLINE_FACTORY_CASE_PASS '+backend+' '+c.id);}
 assert.equal(values,4);assert.equal(traps,2);assert.equal(denials,8);
 // Exercise every bounded Cranelift frame shape with all capture fields
 // read and independent factory values. Oracle is independent integer sum.
 for(let n=1;n<=7;n++)for(let k=1;k<=8;k++){
   const names=Array.from({length:n},(_,j)=>'p'+j);
   const factory='fnc make_sum('+names.map(p=>'int '+p).join(',')+'):fnc(int)->int{return |x|:int -> x+'+names.join('+')+';}';
   let code=factory+' pub fnc main():int{',value=0;
   const calls=[];
   for(let i=0;i<k;i++){const args=names.map((_,j)=>i*10+j+1);code+='val f'+i+'=make_sum('+args.join(',')+');';calls.push('f'+i+'('+i+')');value+=i+args.reduce((a,b)=>a+b,0);}
   code+='return '+calls.join('+')+';}';
   const path=join(work,'generated.atto');writeFileSync(path,code);check(path,{compile:'accept',outcome:'value',value});generated++;
 }
 assert.equal(generated,56);
 // Distinguish capture ordering and activation identity, including all
 // pure permutations of the monotonically ordered capture/activation vectors.
 function* permutations(xs) {
   if(xs.length===0){yield [];return;}
   for(let j=0;j<xs.length;j++)
     for(const tail of permutations(xs.filter((_,i)=>i!==j)))yield [xs[j],...tail];
 }
 const signature=(xs,weights=xs.map((_,j)=>BigInt(j+1)))=>xs.reduce((a,b,j)=>a+BigInt(b)*weights[j],0n);
 const activationWeight=i=>8n**BigInt(i);
 function checkPermutations(xs,weights){
   const expected=signature(xs,weights);let count=0;
   for(const perm of permutations(xs)){
     if(perm.every((x,j)=>x===xs[j]))continue;
     // Strict rearrangement inequality: sorted pairing uniquely maximizes score.
     assert.ok(signature(perm,weights)<expected);
     count++;
   }
   return count;
 }
 let weighted=0,swapControls=0,capturePermutations=0,activationPermutations=0,flatSwaps=0,oldBlind=0,maxValue=0n;
 for(let n=1;n<=7;n++)for(let k=1;k<=8;k++){
   const names=Array.from({length:n},(_,j)=>'p'+j);
   const factory='fnc make_weighted('+names.map(p=>'int '+p).join(',')+'):fnc(int)->int{return |x|:int -> x+'+names.map((p,j)=>p+'*'+(j+1)).join('+')+';}';
   let code=factory+' pub fnc main():int{',value=0n;
   const calls=[],environments=[],flat=[],weights=[],oldWeights=[];
   for(let i=0;i<k;i++){
     const args=names.map((_,j)=>i*10+j+1);
     code+='val f'+i+'=make_weighted('+args.join(',')+');';
     calls.push('f'+i+'('+i+')*'+activationWeight(i));
     const expected=signature(args);
     environments.push(expected);
     value+=activationWeight(i)*(BigInt(i)+expected);
     for(let j=0;j<n;j++){flat.push(args[j]);weights.push(activationWeight(i)*BigInt(j+1));oldWeights.push(BigInt(i+1)*BigInt(j+1));}
     capturePermutations+=checkPermutations(args);
     for(let j=0;j<n;j++)for(let l=j+1;l<n;l++){
       const swapped=args.slice();[swapped[j],swapped[l]]=[swapped[l],swapped[j]];
       assert.notEqual(signature(swapped),expected);
       swapControls++;
     }
   }
   activationPermutations+=checkPermutations(environments,environments.map((_,i)=>activationWeight(i)));
   // All flattened coefficients are strictly increasing, so every nonidentity
   // permutation of the distinct capture values lowers the score (rearrangement).
   // Exercise every single-pair mutation, including across activations.
   assert.ok(flat.every((x,i)=>i===0||x>flat[i-1]));
   assert.ok(weights.every((w,i)=>i===0||w>weights[i-1]));
   const expectedFlat=signature(flat,weights),oldFlat=signature(flat,oldWeights);
   for(let a=0;a<flat.length;a++)for(let b=a+1;b<flat.length;b++){
     const changed=flat.slice();[changed[a],changed[b]]=[changed[b],changed[a]];
     assert.ok(signature(changed,weights)<expectedFlat);
     if(signature(changed,oldWeights)===oldFlat)oldBlind++;
     flatSwaps++;
   }
   if(value>maxValue)maxValue=value;
   code+='return '+calls.join('+')+';}';
   assert.ok(value<=BigInt(Number.MAX_SAFE_INTEGER));
   const path=join(work,'weighted.atto');writeFileSync(path,code);
   check(path,{compile:'accept',outcome:'value',value:Number(value)});weighted++;
 }
 assert.equal(weighted,56);assert.equal(swapControls,2016);
 assert.equal(capturePermutations,212616);
 assert.equal(activationPermutations,323575);
 assert.equal(flatSwaps,13776);assert.equal(oldBlind,438);
 assert.ok(maxValue<=BigInt(Number.MAX_SAFE_INTEGER));
 console.log('INLINE_FACTORY_WEIGHTED_PASS backend='+backend+' generated='+weighted+' oracle_swap_controls='+swapControls+' capture_permutations='+capturePermutations+' activation_permutations='+activationPermutations+' flattened_swaps='+flatSwaps+' old_weight_blind_swaps='+oldBlind);
 console.log('INLINE_FACTORY_SHARED_PASS backend='+backend+' values='+values+' traps='+traps+' denials='+denials+' generated='+generated);
}finally{rmSync(work,{recursive:true,force:true});}
