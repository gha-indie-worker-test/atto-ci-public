import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const path = fileURLToPath(new URL('../proofs/ownership-arrow-cleanup-ledger.mjs', import.meta.url));
const expected = {
  states:15, edges:30, rejects:75,
  coverage:['cancel-after-0','cancel-after-14','cancel-after-2','cancel-after-6','commit',
    'failure-after-0','failure-after-14','failure-after-2','failure-after-6','terminal-reentry'],
};
const witnesses = {
  early_retire:{error:'no early publication or retirement',path:['begin']},
  partial_publish:{error:'disjoint ownership',path:['begin','field']},
  lost_old:{error:'resource conservation',path:['begin','field','field','field','commit']},
  lost_partial:{error:'resource conservation',path:['begin','field','fail']},
  repeat_cleanup:{error:'duplicate retirement',path:['cancel','cleanup']},
};
function verify(p) {
  if(p.error) throw p.error;
  assert.equal(p.status,0);
  assert.equal(p.signal,null);
  assert.equal(p.stderr.trim(),'');
  const actual=JSON.parse(p.stdout);
  assert.deepEqual(actual.baseline,expected);
  assert.deepEqual(actual.mutants,witnesses);
  assert.match(actual.scope,/reference model not compiler proof/);
}
const receipt=spawnSync(process.execPath,[path],{encoding:'utf8',timeout:30000,maxBuffer:1048576});
test('executes the exact bounded cleanup model and verifies its receipt',()=>verify(receipt));
for(const [name,alter] of [
  ['omitted failure boundary',x=>x.baseline.coverage.pop()],
  ['missing mutant',x=>delete x.mutants.lost_partial],
  ['empty counterexample',x=>x.mutants.repeat_cleanup.path=[]],
  ['incorrect state count',x=>x.baseline.states++],
]) test(`rejects ${name}`,()=>{
  const x=JSON.parse(receipt.stdout);alter(x);
  assert.throws(()=>verify({...receipt,stdout:JSON.stringify(x)}));
});
test('rejects failed execution even with a valid receipt',()=>assert.throws(()=>verify({...receipt,status:1})));
