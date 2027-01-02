// Stratified actual NativeAOT execution, not full matrix or allocation evidence.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,statSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [corpus,compiler,host,...extra]=process.argv.slice(2);
assert.ok(corpus&&compiler&&host&&!extra.length);
const {nestedCases,sourceFor}=await import(pathToFileURL(resolve(corpus)));
const rows=nestedCases();
assert.equal(rows.length,1452);
const min=-(1n<<63n),max=(1n<<63n)-1n;
function firstOverflow(row){
 let x=BigInt(row.x),c=BigInt(row.capture);
 for(let d=1;d<=row.depth;d++){
  x=row.op==='add'?x+c:row.op==='sub'?x-c:x*c;
  if(x<min||x>max)return d;
 }
 return 0;
}
const selected=[];
for(const op of ['add','sub','mul'])for(let depth=1;depth<=4;depth++){
 const group=rows.filter(r=>r.op===op&&r.depth===depth);
 const sign=depth%2?1n:-1n;
 const values=group.filter(r=>r.expected.outcome==='value'&&BigInt(r.expected.value)*sign>0n);
 assert.ok(values.length);
 const best=values.reduce((a,b)=>BigInt(b.expected.value)*sign>BigInt(a.expected.value)*sign?b:a);
 const traps=group.filter(r=>r.expected.outcome==='trap');
 assert.ok(traps.length);
 const trap=traps.reduce((a,b)=>firstOverflow(b)>firstOverflow(a)?b:a);
 selected.push(best,trap);
}
assert.equal(selected.length,24);
assert.equal(new Set(selected.map(r=>r.id)).size,24);
const work=mkdtempSync(join(tmpdir(),'atto-net-closure-'));
function run(cmd,args,timeout){
 const p=spawnSync(cmd,args,{encoding:'utf8',timeout,maxBuffer:16*1024*1024});
 assert.ifError(p.error);assert.equal(p.signal,null);assert.equal(p.status,0,p.stderr);
 return p;
}
let values=0,traps=0,cases=0;
try{
 for(const row of selected)for(const form of ['direct-angle','direct-bullet']){
  const id=row.id+'-'+form,source=join(work,id+'.atto'),dll=join(work,id+'.dll');
  try{
   writeFileSync(source,sourceFor(row,form));
   run('dotnet',[resolve(compiler),source,dll],30000);
   assert.ok(statSync(dll).size>0);
   const result=run('bash',[resolve(host),dll,'overflow'],600000);
   assert.match(result.stderr,/NATIVEAOT_LINKED_GUEST_PASS source_cil_sha256=[0-9a-f]{64} executable_sha256=[0-9a-f]{64}/);
   assert.equal(result.stdout,(row.expected.outcome==='trap'?'E_OVERFLOW':row.expected.value)+'\n');
   console.log('NATIVEAOT_SHARED_CASE_PASS '+id+' '+row.expected.outcome);
   cases++;if(row.expected.outcome==='trap')traps++;else values++;
  }catch(e){throw Error('shared case '+id,{cause:e});}
 }
 assert.deepEqual({cases,values,traps},{cases:48,values:24,traps:24});
 console.log('NATIVEAOT_SHARED_STRATA_PASS cases=48 values=24 traps=24');
}finally{rmSync(work,{recursive:true,force:true});}
