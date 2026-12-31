import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const model=readFileSync(new URL('./dual-u64-ledger-induction-v1.smt2',import.meta.url),'utf8');
const expected=[...Array(10).fill('unsat'),...Array(6).fill('sat')];
function decode(r){
 assert.ok(!r.error&&!r.signal&&r.status===0&&r.stderr==='','solver failed');
 assert.ok(typeof r.stdout==='string'&&r.stdout.endsWith('\n'));
 const rows=r.stdout.slice(0,-1).split('\n');
 assert.equal(rows.length,expected.length);
 assert.ok(rows.every(x=>x==='sat'||x==='unsat'),'unknown/malformed');
 return rows;
}
const solve=s=>decode(spawnSync('z3',['-in','-smt2'],{input:s,encoding:'utf8',timeout:60000,maxBuffer:65536}));
assert.deepEqual(solve(model),expected);
const mutants=[
 ['ignore-charge','(bvule x (bvsub cap used)) (bvule y (bvsub backing held))))','(bvule y (bvsub backing held))))',2],
 ['ignore-backing','(bvule x (bvsub cap used)) (bvule y (bvsub backing held))))','(bvule x (bvsub cap used))))',2],
 ['wrap-both','(bvule x (bvsub cap used)) (bvule y (bvsub backing held))))','(bvule (bvadd used x) cap) (bvule (bvadd held y) backing)))',2],
 ['wrap-backing','(bvule x (bvsub cap used)) (bvule y (bvsub backing held))))','(bvule x (bvsub cap used)) (bvule (bvadd held y) backing)))',2],
 ['zero-charge','(distinct x zero) (bvule x y)\n      (bvule x','(bvule x y)\n      (bvule x',3],
 ['wrong-backing-refund','(ite refund-ok (bvsub held p) held)','(ite refund-ok (bvsub held c) held)',5],
 ['foreign-refund','(distinct c zero) local (= ticket gen)','(distinct c zero) (= ticket gen)',4],
 ['stale-refund','(distinct c zero) local (= ticket gen)','(distinct c zero) local',4],
 ['no-generation-advance','(ite refund-ok (bvadd gen one) gen)','gen',6],
 ['reuse-exhausted','(define-fun reserve-ok () Bool\n (and (= op #b00) (= c zero) (distinct gen max64) (distinct x zero)','(define-fun reserve-ok () Bool\n (and (= op #b00) (= c zero) (distinct x zero)',7]
];
for(const [name,old,replacement,i] of mutants){
 assert.equal(model.split(old).length,2,'unique mutation '+name);
 assert.equal(expected[i],'unsat');
 assert.equal(solve(model.replace(old,replacement))[i],'sat','mutant survived '+name);
 console.log('DUAL_MUTATION_COUNTEREXAMPLE',name,i+1);
}
const good={status:0,signal:null,stderr:'',stdout:expected.join('\n')+'\n'};
for(const patch of [{status:1},{signal:'SIGTERM'},{error:Error('timeout')},{stderr:'warning'},{stdout:good.stdout.replace('unsat','unknown')},{stdout:good.stdout+'sat\n'},{stdout:good.stdout.trimEnd()}])assert.throws(()=>decode({...good,...patch}));
console.log('DUAL_U64_INDUCTION_PASS model_only=true obligations=10 witnesses=6 mutants=10 transcript_controls=7');
