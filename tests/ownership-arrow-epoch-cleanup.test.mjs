import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const model=fileURLToPath(new URL('../proofs/ownership-arrow-epoch-cleanup.mjs',import.meta.url));
const receipt=spawnSync(process.execPath,[model],{encoding:'utf8',timeout:30000,maxBuffer:1048576});
const conservation='resource conservation/exactly-once retirement';
const expected={
  baseline:{states:12,edges:63,rejects:9,coverage:['callback-after-close','cancel-wins','close-active','commit-wins','duplicate-terminal-callback','old-ticket-after-reuse']},
  mutants:{
    early_publication:{error:'early destination publication',trace:[{kind:'begin'}]},
    stale_ticket:{error:'stale or duplicate completion changed state',trace:[{kind:'begin'},{kind:'commit',ticket:2}]},
    lost_old:{error:conservation,trace:[{kind:'begin'},{kind:'commit',ticket:1}]},
    lost_cancel:{error:conservation,trace:[{kind:'begin'},{kind:'cancel',ticket:1}]},
    double_cancel:{error:conservation,trace:[{kind:'begin'},{kind:'cancel',ticket:1}]},
  },
  scope:'two nonwrapping generations; serialized abstract linearization events, nonthrowing cleanup; not a concurrent implementation, memory-model or compiler proof',
};
function verify(p){
  if(p.error) throw p.error;
  assert.equal(p.status,0);
  assert.equal(p.signal,null);
  assert.equal(p.stderr.trim(),'');
  assert.deepEqual(JSON.parse(p.stdout),expected);
}
test('executes bounded generation cleanup and validates complete receipt',()=>verify(receipt));
for(const [name,mutate] of [
  ['missing coverage',r=>r.baseline.coverage.pop()],
  ['incorrect transition count',r=>r.baseline.edges--],
  ['missing mutation',r=>delete r.mutants.stale_ticket],
  ['wrong stale ticket',r=>r.mutants.stale_ticket.trace[1].ticket=1],
  ['empty counterexample',r=>r.mutants.double_cancel.trace=[]],
  ['false compiler qualification',r=>r.scope='compiler proven'],
  ['unexpected field',r=>r.parity=true],
]) test('rejects '+name,()=>{
  const r=JSON.parse(receipt.stdout);mutate(r);
  assert.throws(()=>verify({...receipt,stdout:JSON.stringify(r)}));
});
for(const [name,override] of [
  ['nonzero exit',{status:1}],['signal',{signal:'SIGTERM'}],
  ['stderr',{stderr:'error'}],['missing output',{stdout:''}],
  ['process error',{error:new Error('timeout')}],
]) test('rejects '+name,()=>assert.throws(()=>verify({...receipt,...override})));
