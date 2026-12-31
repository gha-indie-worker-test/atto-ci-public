import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const bytes=readFileSync(new URL('./scalar-wire-bit-patterns-v1.smt2',import.meta.url));
assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'e4eefa486afdf07feae761dc87a78aef5bbd6b61');
const model=bytes.toString('utf8');
const expected=[...Array(10).fill('unsat'),'sat','sat'];
const mutants=[
 ['preserve_nan_payload','(ite (is_nan v) #x7ff8000000000000 v)','v',2],
 ['erase_non_nan_sign','(ite (is_nan v) #x7ff8000000000000 v)','(bvand (ite (is_nan v) #x7ff8000000000000 v) #x7fffffffffffffff)',1],
 ['normalize_infinity','(distinct ((_ extract 51 0) v) #x0000000000000)','true',9],
 ['reverse_wire_order','(concat ((_ extract 7 0) v) ((_ extract 15 8) v)\n          ((_ extract 23 16) v) ((_ extract 31 24) v)\n          ((_ extract 39 32) v) ((_ extract 47 40) v)\n          ((_ extract 55 48) v) ((_ extract 63 56) v))','v',7]
];
const dir=mkdtempSync(join(tmpdir(),'atto-wire-proof-'));
let count=0;
try{
 function solve(source){
  const path=join(dir,'model.smt2');writeFileSync(path,source);
  const p=spawnSync(process.env.Z3||'z3',[path],{encoding:'utf8',timeout:30000,maxBuffer:65536});
  assert.ifError(p.error);assert.equal(p.status,0,p.stderr);assert.equal(p.stderr.trim(),'');
  const result=p.stdout.trim().split(/\r?\n/);assert.equal(result.length,expected.length);
  assert.ok(result.every(x=>x==='sat'||x==='unsat'));count+=result.length;return result;
 }
 assert.deepEqual(solve(model),expected);
 for(const [name,old,replacement,i] of mutants){
  assert.equal(model.split(old).length,2,name);assert.equal(expected[i],'unsat');
  assert.equal(solve(model.replace(old,replacement))[i],'sat',name);
  console.log('MUTATION_DETECTED '+name+' query='+(i+1));
 }
 assert.equal(count,60);
 console.log('SCALAR_WIRE_ABSTRACT_PASS queries=60 mutants=4');
}finally{rmSync(dir,{recursive:true,force:true});}
