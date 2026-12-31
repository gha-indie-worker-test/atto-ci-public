// Test-only mutations of emitted scalar sequence code in an isolated temp directory.
// No production emitter edits; only deterministic, fixed-slot semantic mutations.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const [backend,compilerArg,fixtureArg,cc='cc']=process.argv.slice(2);
assert.ok(['js','llvm','forge'].includes(backend)&&compilerArg&&fixtureArg);
const compiler=resolve(compilerArg),root=resolve(fixtureArg);
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
assert.equal(manifest.cases.length,12);
const dir=mkdtempSync(join(tmpdir(),'atto-index-artifact-mutation-'));
const inputs=[...Array.from({length:41},(_,i)=>BigInt(i-20)),-9223372036854775808n,-4294967296n,-2147483649n,-256n,255n,256n,2147483648n,4294967296n,9223372036854775807n];
const ids=['array-write-frame','tuple-dynamic-read'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const once=(s,a,b)=>{assert.equal(s.split(a).length,2,'mutation anchor '+a);return s.replace(a,b);};
const run=(cmd,args)=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout:60000,maxBuffer:1024*1024});assert.ifError(r.error);assert.equal(r.signal,null,cmd);return r;};
const ok=(cmd,args)=>{const r=run(cmd,args);assert.equal(r.status,0,cmd+': '+r.stderr);return r;};
function expected(id,i){
 if(id===ids[0]&&i>=0n&&i<3n){const a=[11,22,33];a[Number(i)]=42;return {status:0,stdout:[a[0],42,a[2]].join('\n')+'\n'};}
 if(id===ids[1]&&i>=0n&&i<2n)return {status:0,stdout:[11,42][Number(i)]+'\n'};
 return {status:10,stdout:''};
}
const variants=[
 {name:'narrow_first',id:ids[1],witness:4294967296n,
  js:s=>once(s,'const i0=index;','const i0=BigInt.asIntN(32,index);'),
  llvm:s=>once(s,'  %lo0 = icmp sge i64 %selected, 0\n  %hi0 = icmp slt i64 %selected, 2\n  %ok0 = and i1 %lo0, %hi0\n  br i1 %ok0, label %dispatch0, label %index_denied\ndispatch0:\n  switch i64 %selected, label %index_denied [','  %test_narrow = trunc i64 %selected to i32\n  %test_wide = sext i32 %test_narrow to i64\n  %lo0 = icmp sge i64 %test_wide, 0\n  %hi0 = icmp slt i64 %test_wide, 2\n  %ok0 = and i1 %lo0, %hi0\n  br i1 %ok0, label %dispatch0, label %index_denied\ndispatch0:\n  switch i64 %test_wide, label %index_denied [')},
 {name:'wrong_write_slot',id:ids[0],witness:1n,
  js:s=>once(s,'case 1n:c1=42n;break;','case 1n:c0=42n;break;'),
  llvm:s=>once(s,'op0_cell1:\n  store i64 42, ptr %cell1, align 8','op0_cell1:\n  store i64 42, ptr %cell0, align 8')},
 {name:'wrong_read_slot',id:ids[1],witness:1n,
  js:s=>once(s,'case 1n:print(c1);break;','case 1n:print(c0);break;'),
  llvm:s=>once(s,'%value0_1 = load i64, ptr %cell1, align 8','%value0_1 = load i64, ptr %cell0, align 8')},
 {name:'premature_output',id:ids[1],witness:-1n,
  js:s=>once(s,'const i0=index;','print(c0);\nconst i0=index;'),
  llvm:s=>once(s,'  %lo0 = icmp sge i64 %selected, 0','  %test_value = load i64, ptr %cell0, align 8\n  %test_print = call i32 (ptr, ...) @printf(ptr @.fmt, i64 %test_value)\n  %lo0 = icmp sge i64 %selected, 0')},
 {name:'wrong_denial_status',id:ids[1],witness:-1n,
  js:s=>once(s,'if(i0<0n || i0>=2n)return 10;','if(i0<0n || i0>=2n)return 11;'),
  llvm:s=>once(s,'index_denied:\n  ret i32 10','index_denied:\n  ret i32 11')},
 {name:'wrong_success_status',id:ids[1],witness:0n,
  js:s=>once(s,'return 0;}','return 10;}'),
  llvm:s=>once(s,'next0:\n  ret i32 0','next0:\n  ret i32 10')},
 // The dispatch default independently rejects all invalid slots. Removing only
 // this redundant guard can survive the oracle; it is not counted as a kill.
 {name:'redundant_guard_control',id:ids[1],control:true,
  js:s=>once(s,'if(i0<0n || i0>=2n)return 10;',''),
  llvm:s=>once(s,'  br i1 %ok0, label %dispatch0, label %index_denied','  br label %dispatch0')}
];

const forgeMutations={
 narrow_first:s=>once(s,'  movq -8(%rbp), %rax\n  cmpq $0, %rax','  movslq -8(%rbp), %rax\n  cmpq $0, %rax'),
 wrong_write_slot:s=>once(s,'.Lseq_0_1:\n  movabsq $42, %rax\n  movq %rax, -24(%rbp)','.Lseq_0_1:\n  movabsq $42, %rax\n  movq %rax, -16(%rbp)'),
 wrong_read_slot:s=>once(s,'.Lseq_0_1:\n  movq -24(%rbp), %rsi','.Lseq_0_1:\n  movq -16(%rbp), %rsi'),
 premature_output:s=>once(s,'  movq -8(%rbp), %rax\n  cmpq $0, %rax','  movq -16(%rbp), %rsi\n  leaq .Lseq_fmt(%rip), %rdi\n  xorl %eax, %eax\n  call printf@PLT\n  movq -8(%rbp), %rax\n  cmpq $0, %rax'),
 wrong_denial_status:s=>once(s,'.Lseq_denied:\n  movl $10, %eax','.Lseq_denied:\n  movl $11, %eax'),
 wrong_success_status:s=>once(s,'.Lseq_next_0:\n  xorl %eax, %eax','.Lseq_next_0:\n  movl $10, %eax'),
 redundant_guard_control:s=>once(s,'  cmpq $0, %rax\n  jl .Lseq_denied\n  cmpq $2, %rax\n  jge .Lseq_denied\n','')
};

const driver=join(dir,'driver.c');
writeFileSync(driver,'#include <stdint.h>\n#include <stdlib.h>\n#include <errno.h>\nextern int atto_sequence_run(int64_t);\nint main(int argc,char**argv){if(argc!=2)return 99;char*end=0;errno=0;long long v=strtoll(argv[1],&end,10);if(errno||end==argv[1]||*end)return 99;return atto_sequence_run((int64_t)v);}\n');
let executions=0,killed=0,controls=0,baselines=0;
async function evaluate(id,name,code,opt){
 const prefix=join(dir,id+'-'+name+opt);
 let execute,artifact;
 if(backend==='js'){
  artifact=prefix+'.mjs';writeFileSync(artifact,code);
  const guest=await import(pathToFileURL(artifact).href);
  assert.deepEqual(Object.keys(guest).sort(),['main','sequence_run']);
  execute=i=>{let stdout='';const status=guest.sequence_run(i,v=>{assert.equal(typeof v,'bigint');stdout+=String(v)+'\n';});assert.ok(Number.isInteger(status));return {status,stdout};};
 }else if(backend==='forge'){
  const asm=prefix+'.s',obj=prefix+'.o';artifact=prefix+'.elf';
  writeFileSync(asm,code);
  ok(cc,['-c',asm,'-o',obj]);
  ok('objcopy',['--redefine-sym','main=atto_fixture_closed_main',obj]);
  ok(cc,[driver,obj,'-o',artifact]);
  assert.equal(readFileSync(artifact).subarray(0,4).toString('hex'),'7f454c46');
  execute=i=>{const r=run(artifact,[String(i)]);assert.equal(r.stderr,'');assert.ok(Number.isInteger(r.status));return {status:r.status,stdout:r.stdout};};
 }else{
  const ir=prefix+'.ll',obj=prefix+'.o';artifact=prefix+'.elf';
  writeFileSync(ir,code);
  ok('clang',['-x','ir',opt,'-c',ir,'-o',obj]);
  ok('objcopy',['--redefine-sym','main=atto_fixture_closed_main',obj]);
  ok('clang',[opt,driver,obj,'-o',artifact]);
  assert.equal(readFileSync(artifact).subarray(0,4).toString('hex'),'7f454c46');
  execute=i=>{const r=run(artifact,[String(i)]);assert.equal(r.stderr,'');assert.ok(Number.isInteger(r.status));return {status:r.status,stdout:r.stdout};};
 }
 const differences=[];
 for(const i of inputs){
  const actual=execute(i),want=expected(id,i);executions++;
  if(actual.status!==want.status||actual.stdout!==want.stdout)differences.push({input:String(i),actual,want});
 }
 console.log(JSON.stringify({backend,id,name,opt,artifact_sha256:sha(readFileSync(artifact)),executions:inputs.length,mismatches:differences.length,first:differences[0]??null}));
 return differences;
}
try{
 for(const id of ids){
  const c=manifest.cases.find(x=>x.id===id);assert.ok(c);assert.equal(c.path,id+'.atto');
  const file=join(root,c.path),bytes=readFileSync(file);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),c.blob);
  let code;
  if(backend==='js'){
   const {compileBoundedSequenceV1}=await import(pathToFileURL(compiler).href);
   code=compileBoundedSequenceV1(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{allowStdio:true});
  }else if(backend==='forge'){code=ok(compiler,['emit-sequence-asm','x86_64',file]).stdout;}else{const ir=join(dir,id+'.ll');ok(compiler,[file,'-o',ir,'--emit-llvm']);code=readFileSync(ir,'utf8');}
  for(const opt of backend==='llvm'?['-O0','-O2']:['']){
   assert.deepEqual(await evaluate(id,'baseline',code,opt),[]);baselines++;
   for(const v of variants.filter(x=>x.id===id)){
    const mutant=(backend==='forge'?forgeMutations[v.name]:v[backend])(code);assert.notEqual(mutant,code);
    const d=await evaluate(id,v.name,mutant,opt);
    if(v.control){assert.deepEqual(d,[]);controls++;}
    else{assert.ok(d.some(x=>x.input===String(v.witness)),v.name+' expected witness absent');killed++;}
   }
  }
 }
 const factor=backend==='llvm'?2:1;
 assert.deepEqual([baselines,killed,controls,executions],[2*factor,6*factor,factor,450*factor]);
 console.log('SEQUENCE_ARTIFACT_MUTATION_PASS '+JSON.stringify({backend,baselines,killed,controls,executions}));
}finally{rmSync(dir,{recursive:true,force:true});}
