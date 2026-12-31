// Execute the canonical core source as one compilation unit with a generated
// entry. No library resolver, freestanding link, or allocator claim.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [root,mode,compiler]=process.argv.slice(2);
assert.ok(['js','llvm','wasm'].includes(mode));
const core=readFileSync(join(root,'stdlib/core/fp64_storage.atto'),'utf8');
const dir=mkdtempSync(join(tmpdir(),'fp64-core-'));
const max=9223372036854775807n, limit=max/8n;
const cases=[];
for(const length of [-1n,0n,1n,2n,256n,limit,limit+1n,max]){
  for(const budget of [-1n,0n,7n,8n,16n,2047n,2048n,max-8n,max]){
    const ok=length>=0n&&length*8n<=budget;
    cases.push(['fp64_storage_fits('+length+', '+budget+')',ok]);
    for(const i of [-1n,0n,1n,length-1n,length,4294967296n,max]){
      cases.push(['fp64_index_fits('+length+', '+budget+', '+i+')',ok&&i>=0n&&i<length]);
    }
  }
}
function invoke(bin,args,want=0){
 const p=spawnSync(bin,args,{encoding:'utf8',timeout:30000});
 assert.ifError(p.error);assert.equal(p.signal,null);assert.equal(p.status,want,p.stderr);
}
let count=0;
async function run(lib,items,want){
 const source=lib+'\npub fnc main(): int {\n'+items.map(([expr,value])=>
   'if '+expr+' neq '+value+' then return 7; fi').join('\n')+'\nreturn 42; }';
 const base=join(dir,'case'+count++);
 if(mode==='js'){
   const js=await import(pathToFileURL(resolve(compiler)).href);
   writeFileSync(base+'.mjs',js.compileProgramV2(source));
   assert.equal((await import(pathToFileURL(base+'.mjs').href)).main(),BigInt(want));
   return;
 }
 writeFileSync(base+'.atto',source);
 if(mode==='llvm'){
   invoke(compiler,[base+'.atto','-o',base+'.ll','--emit-llvm']);
   for(const opt of ['-O0','-O2']){
     invoke('clang',[opt,base+'.ll','-o',base]);
     invoke(base,[],want);
   }
 }else{
   invoke(compiler,[base+'.atto','-o',base+'.wasm']);
   const mod=new WebAssembly.Module(readFileSync(base+'.wasm'));
   assert.deepEqual(WebAssembly.Module.imports(mod),[]);
   assert.equal(new WebAssembly.Instance(mod).exports.main(),BigInt(want));
 }
}
try{
 for(let i=0;i<cases.length;i+=32)await run(core,cases.slice(i,i+32),42);
 for(const [from,to,expr] of [
  ['index >= length','index > length','fp64_index_fits(2, 16, 2)'],
  ['length * 8','length * 4','fp64_storage_fits(2, 8)']
 ]){
  const mutant=core.replace(from,to);assert.notEqual(core,mutant);
  await run(mutant,[[expr,false]],7);
 }
 console.log('FP64_CORE_PASS',mode,cases.length,'checks',count,'programs');
}finally{rmSync(dir,{recursive:true,force:true});}
