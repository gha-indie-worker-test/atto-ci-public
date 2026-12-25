import test from 'node:test';
import assert from 'node:assert/strict';
import {saveProjectAtomically} from '../create/project-save.js';

function permutations(xs) {
  if (!xs.length) return [[]];
  return xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>i!==j)).map(rest=>[x,...rest]));
}

// Implementation-linked bounded differential: the queue adapter serializes callbacks,
// while an independent reference transition predicts the result of each request.
test('bounded save histories preserve the last committed revision across contention and write failures', async () => {
  let histories=0, attempts=0, commits=0, stale=0, quota=0, recoveries=0;
  for (const initial of [null,'old']) {
    for (const n of [2,3,4]) {
      for (const order of permutations(Array.from({length:n},(_,i)=>i))) {
        for (let failureMask=0;failureMask<(1<<n);failureMask++) {
          const key='project';
          let value=initial, writes=0, active=false, tail=Promise.resolve();
          const trace=[];
          const storage={getItem(k){assert.equal(k,key);assert.ok(active);return value;},setItem(k,next){
            assert.equal(k,key);assert.ok(active);
            const i=Number(next.slice(4));
            if (next.startsWith('tab-') && (failureMask & (1<<i))) throw new Error('quota');
            value=next;writes++;
          }};
          const locks={request(k,options,callback){
            assert.equal(k,key);assert.equal(options.mode,'exclusive');
            const task=tail.then(async()=>{assert.equal(active,false);active=true;try{return await callback();}finally{active=false;}});
            tail=task.catch(()=>{});return task;
          }};
          const pending=order.map(i=>saveProjectAtomically(storage,locks,key,initial,'tab-'+i)
            .then(v=>({kind:'commit',value:v}),e=>({kind:e.message==='quota'?'quota':'stale'})));
          // Independent specification: a failed write does not change the expected revision;
          // the first non-failing writer commits, and later requests with the old revision fail.
          let expected=initial, expectedWrites=0;
          for (const i of order) {
            if (expected!==initial) {trace.push({kind:'stale'});stale++;}
            else if ((failureMask & (1<<i))!==0) {trace.push({kind:'quota'});quota++;}
            else {expected='tab-'+i;expectedWrites++;commits++;trace.push({kind:'commit',value:expected});}
          }
          assert.deepEqual(await Promise.all(pending),trace);
          assert.equal(value,expected);assert.equal(writes,expectedWrites);
          assert.equal(await saveProjectAtomically(storage,locks,key,expected,'recovered'),'recovered');
          assert.equal(value,'recovered');assert.equal(writes,expectedWrites+1);assert.equal(active,false);
          histories++;attempts+=n;recoveries++;
        }
      }
    }
  }
  assert.equal(histories,880);assert.equal(attempts,3392);assert.equal(commits+stale+quota,attempts);assert.equal(recoveries,histories);
  console.log(`PROJECT_SAVE_BOUNDED_PASS histories=${histories} attempts=${attempts} commits=${commits} stale=${stale} quota=${quota} recovery=${recoveries}`);
});
