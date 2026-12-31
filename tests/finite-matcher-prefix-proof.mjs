// Reference-only proof for every admitted finite matcher length.
// No claim of compiler refinement: this checks the abstract exact-width lowering.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const smt=['(set-logic QF_BV)','(declare-const x (_ BitVec 64))','(declare-const kind-ok Bool)'];
for(let i=0;i<65;i++)smt.push('(declare-const a'+i+' (_ BitVec 64))');
const expect=[];
const query=(formula,result)=>{smt.push('(push 1)','(assert '+formula+')','(check-sat)','(pop 1)');expect.push(result);};
let chain='false';
for(let n=1;n<=64;n++){
  const term='(= x a'+(n-1)+')';
  chain='(ite '+term+' true '+chain+')';
  const disj='(or false '+Array.from({length:n},(_,i)=>'(= x a'+i+')').join(' ')+')';
  smt.push('(define-fun p'+n+' () Bool (and kind-ok '+disj+'))');
  smt.push('(define-fun q'+n+' () Bool (ite kind-ok '+chain+' false))');
  query('(distinct p'+n+' q'+n+')','unsat');
  query('(and (not kind-ok) q'+n+')','unsat');
}
// Pairwise disjointness is a sufficient condition for no overlap with a singleton.
const miss='(and '+Array.from({length:64},(_,i)=>'(distinct a64 a'+i+')').join(' ')+')';
query('(and kind-ok (= x a64) '+miss+' p64)','unsat');
query('(and kind-ok (= x a64) (= a64 a63) (not p64))','unsat');
// Negative controls: omit final alternative; truncate to 32 bits; ignore type.
query('(and kind-ok p64 (not p63))','sat');
query('(and kind-ok (not p64) (= ((_ extract 31 0) x) ((_ extract 31 0) a63)))','sat');
query('(and (not kind-ok) (= x a63) (not p64))','sat');
const run=spawnSync('z3',['-in'],{input:smt.join('\n')+'\n',encoding:'utf8',timeout:90000,maxBuffer:1024*1024});
assert.ifError(run.error);assert.equal(run.status,0,run.stderr);
assert.equal(run.stderr.trim(),'');
assert.deepEqual(run.stdout.trim().split(/\r?\n/),expect);
console.log('FINITE_MATCHER_PREFIX_PROOF safety='+expect.filter(x=>x==='unsat').length+' controls='+expect.filter(x=>x==='sat').length);
