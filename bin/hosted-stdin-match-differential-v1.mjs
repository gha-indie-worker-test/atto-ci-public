// Executes independent actual compiler artifacts. Does not treat a host
// oracle or parser-only result as a compiled-guest execution receipt.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [jsPath,jsRunnerPath,rustCompiler,wasmRunnerPath]=process.argv.slice(2);
assert.equal(process.argv.length,6);
const {compileHostedStdinMatchV1:compile}=await import(pathToFileURL(resolve(jsPath)));
const {runHostedStdinMatchV1:runJs}=await import(pathToFileURL(resolve(jsRunnerPath)));
const {runHostedStdinMatchWasmV1:runWasm}=await import(pathToFileURL(resolve(wasmRunnerPath)));
const fixture=readFileSync(new URL('../fixtures/stdio-channel/hosted-stdin-match-v1/main.atto',import.meta.url),'utf8');
const corpus=JSON.parse(readFileSync(new URL('../fixtures/stdio-channel/hosted-stdin-match-v1/corpus.json',import.meta.url),'utf8'));
const dir=mkdtempSync(join(tmpdir(),'atto-stdin-differential-'));let seq=0;
async function build(source,expected=0){
 const input=join(dir,seq+'.atto'),output=join(dir,seq+++'.wasm');
 writeFileSync(input,source);const args=process.env.FULL_ATTOC==='1'?['--hosted-stdin-match-v1',input,'-o',output]:[input,output];
 const rust=spawnSync(resolve(rustCompiler),args,{timeout:10000});
 assert.ifError(rust.error);assert.equal(rust.status,expected,source+'\n'+rust.stderr.toString());
 if(expected!==0){assert.throws(()=>compile(source));return;}
 const esm=await import('data:text/javascript;base64,'+Buffer.from(compile(source)).toString('base64'));
 const wasm=new WebAssembly.Module(readFileSync(output));
 return {esm,wasm};
}
const stream=hex=>({async *[Symbol.asyncIterator](){const bytes=Buffer.from(hex,'hex');if(bytes.length)yield bytes;}});
try{
 const {esm,wasm}=await build(fixture);
 for(const c of corpus.cases){
   const expected={exitCode:c.exit,outcome:c.outcome,retirement:{ok:true}};
   assert.deepEqual(await runJs(esm.instantiate(),stream(c.hex),corpus.recordLimit,corpus.chunkLimit),expected,c.id);
   assert.deepEqual(await runWasm(wasm,stream(c.hex),corpus.recordLimit,corpus.chunkLimit),expected,c.id);
 }
 let branches=0;
 for(let v=0;v<=255;v++){
   const values=[v,(v+1)%256,(v+127)%256];
   let arm=0;const source=fixture.replace(/-> (?:7|11|14)\b/g,()=> '-> '+values[arm++]);assert.equal(arm,3);
   const x=await build(source);
   for(let tag=0;tag<3;tag++){
     const j=x.esm.instantiate(),w=new WebAssembly.Instance(x.wasm).exports;
     assert.equal(j.begin(),1);assert.equal(w.begin(),1);
     assert.equal(j.resume(tag),values[tag]);assert.equal(w.resume(tag),values[tag]);branches+=2;
   }
 }
 for(const literal of ['0_0_7','0007','2_5_5']){
   const x=await build(fixture.replace('-> 7,','-> '+literal+',')),j=x.esm.instantiate(),w=new WebAssembly.Instance(x.wasm).exports;
   const value=Number(literal.replaceAll('_',''));assert.equal(j.begin(),1);assert.equal(w.begin(),1);assert.equal(j.resume(0),value);assert.equal(w.resume(0),value);
 }
 for(const literal of ['256','2_5_6','-1','1.5','7_','7__0','0b111'])await build(fixture.replace('-> 7,','-> '+literal+','),1);
 console.log(JSON.stringify({compiledPairs:260,branchExecutions:branches+6,brokerExecutions:corpus.cases.length*2,negativePairs:7}));
}finally{rmSync(dir,{recursive:true,force:true});}
