// Bounded scalar fixture-only compiler mutation qualification. Test copies,
// never a production compiler feature. Each variant emits real verified CLIF.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const [compilerArg,fixtureArg]=process.argv.slice(2);
assert.ok(compilerArg&&fixtureArg);
const compiler=resolve(compilerArg),root=resolve(fixtureArg);
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const original=readFileSync(join(compiler,'src/sequence_native.rs'));
assert.equal(blob(original),'e83027ba17fc61f9794eb1e0e10b2c0da7fd2e88');
const dir=mkdtempSync(join(tmpdir(),'atto-clif-sequence-'));
const scratch=join(dir,'scratch');
const run=(cmd,args,opts={})=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout:60000,maxBuffer:1024*1024,...opts});assert.ifError(r.error);assert.equal(r.signal,null,cmd);return r;};
const ok=(cmd,args,opts)=>{const r=run(cmd,args,opts);assert.equal(r.status,0,cmd+': '+r.stderr);return r;};
const once=(s,a,b)=>{assert.equal(s.split(a).length,2,'unexpected anchor '+a);return s.replace(a,b);};
const ids=['array-write-frame','tuple-dynamic-read'];
const inputs=[...Array.from({length:41},(_,i)=>BigInt(i-20)),-9223372036854775808n,-4294967296n,-2147483649n,-256n,255n,256n,2147483648n,4294967296n,9223372036854775807n];
function expected(id,i){
 if(id===ids[0]&&i>=0n&&i<3n){const a=[11,22,33];a[Number(i)]=42;return {status:0,stdout:[a[0],42,a[2]].join('\n')+'\n'};}
 if(id===ids[1]&&i>=0n&&i<2n)return {status:0,stdout:[11,42][Number(i)]+'\n'};
 return {status:10,stdout:''};
}
function testCopy(s){
 // The switch exists only in the isolated scratch compiler. Its values are
 // selected by this harness, never accepted by the production CLI.
 s=once(s,' let p=sequence_native::parse(source)?;',' let p=sequence_native::parse(source)?;\n let variant=std::env::var("ATTO_SEQUENCE_TEST_VARIANT").unwrap_or_default();');
 s=once(s,'   let lo=b.ins().icmp_imm_s(IntCC::SignedLessThan,raw,0);','   let raw=if variant=="narrow_first" {let x=b.ins().ireduce(types::I32,raw);b.ins().sextend(types::I64,x)}else{raw};\n   if variant=="premature_output" {let addr=b.ins().stack_addr(ptr,cells[0],0);let value=b.ins().load(types::I64,cranelift_codegen::ir::MemFlagsData::new(),addr,0);b.ins().call(printer,&[value]);}\n   let lo=b.ins().icmp_imm_s(IntCC::SignedLessThan,raw,0);');
 s=once(s,'let bad=b.ins().bor(lo,hi);','let bad=if variant=="disjoint_guard_control"{b.ins().bxor(lo,hi)}else{b.ins().bor(lo,hi)};');
 s=once(s,'if let Some(v)=write{let value=b.ins().iconst(types::I64,v);b.ins().stack_store(ptr,value,*slot,0);}', 'if let Some(v)=write{let value=b.ins().iconst(types::I64,v);let target=if variant=="wrong_write_slot"&&i==1{cells[0]}else{*slot};b.ins().stack_store(ptr,value,target,0);}');
 s=once(s,'else{let addr=b.ins().stack_addr(ptr,*slot,0);','else{let target=if variant=="wrong_read_slot"&&i==1{cells[0]}else{*slot};let addr=b.ins().stack_addr(ptr,target,0);');
 s=once(s,'let ok=b.ins().iconst(types::I32,0);','let ok=b.ins().iconst(types::I32,if variant=="wrong_success_status"{10}else{0});');
 s=once(s,'let err=b.ins().iconst(types::I32,10);','let err=b.ins().iconst(types::I32,if variant=="wrong_denial_status"{11}else{10});');
 return s;
}
const driver=join(dir,'driver.c');
writeFileSync(driver,'#include <stdint.h>\n#include <stdio.h>\n#include <stdlib.h>\n#include <errno.h>\nvoid atto_sequence_print_i64(int64_t v){printf("%lld\\n",(long long)v);}\nextern int atto_sequence_run(int64_t);\nint main(int argc,char**argv){if(argc!=2)return 99;char*end=0;errno=0;long long v=strtoll(argv[1],&end,10);if(errno||end==argv[1]||*end)return 99;return atto_sequence_run((int64_t)v);}\n');
const variants=[[ids[0],'wrong_write_slot',1n],[ids[1],'narrow_first',4294967296n],[ids[1],'wrong_read_slot',1n],[ids[1],'premature_output',-1n],[ids[1],'wrong_denial_status',-1n],[ids[1],'wrong_success_status',0n],[ids[1],'disjoint_guard_control',null]];
let executions=0,killed=0,controls=0,baselines=0;
function evaluate(bin,file,id,name,variant){
 const obj=join(dir,id+'-'+name+'.o'),exe=join(dir,id+'-'+name);
 const r=ok(bin,['emit-sequence-object',file],{encoding:null,env:{...process.env,ATTO_SEQUENCE_TEST_VARIANT:variant}});
 assert.equal(r.stdout.subarray(0,4).toString('hex'),'7f454c46');writeFileSync(obj,r.stdout);
 ok('cc',[driver,obj,'-o',exe]);assert.equal(readFileSync(exe).subarray(0,4).toString('hex'),'7f454c46');
 const differences=[];
 for(const i of inputs){const r=run(exe,[String(i)]);assert.equal(r.stderr,'');assert.ok(Number.isInteger(r.status));const actual={status:r.status,stdout:r.stdout},want=expected(id,i);if(actual.status!==want.status||actual.stdout!==want.stdout)differences.push({input:String(i),actual,want});executions++;}
 console.log(JSON.stringify({id,name,object_sha256:sha(readFileSync(obj)),elf_sha256:sha(readFileSync(exe)),executions:inputs.length,mismatches:differences.length,first:differences[0]??null}));
 return differences;
}
try{
 // Original compiler is built from its untouched, verified checkout.
 ok('cargo',['build','--locked','--release','--bin','orescranelift'],{cwd:compiler,timeout:1200000});
 const originalBin=join(compiler,'target/release/orescranelift');
 cpSync(compiler,scratch,{recursive:true,filter:src=>!['.git','target'].includes(src.split('/').at(-1))});
 const patched=testCopy(original.toString('utf8'));
 writeFileSync(join(scratch,'src/sequence_native.rs'),patched);
 console.log(JSON.stringify({original_blob:blob(original),scratch_blob:blob(Buffer.from(patched))}));
 ok('cargo',['build','--locked','--release','--bin','orescranelift'],{cwd:scratch,timeout:1200000});
 const testBin=join(scratch,'target/release/orescranelift');
 for(const id of ids){
  const c=manifest.cases.find(x=>x.id===id);assert.ok(c);assert.equal(c.path,id+'.atto');
  const file=join(root,c.path);assert.equal(blob(readFileSync(file)),c.blob);
  assert.deepEqual(evaluate(originalBin,file,id,'original',''),[]);baselines++;
  assert.deepEqual(evaluate(testBin,file,id,'scratch-baseline',''),[]);baselines++;
  for(const [,variant,witness] of variants.filter(v=>v[0]===id)){
   const d=evaluate(testBin,file,id,variant,variant);
   if(witness===null){assert.deepEqual(d,[]);controls++;}
   else{assert.ok(d.some(x=>x.input===String(witness)),variant+' expected witness absent');killed++;}
  }
 }
 assert.deepEqual([baselines,killed,controls,executions],[4,6,1,550]);
 assert.equal(blob(readFileSync(join(compiler,'src/sequence_native.rs'))),blob(original));
 console.log('SEQUENCE_CRANELIFT_EMITTER_MUTATION_PASS baselines=4 killed=6 controls=1 executions=550');
}finally{rmSync(dir,{recursive:true,force:true});}
