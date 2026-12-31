import test from 'node:test';
import assert from 'node:assert/strict';

test('all majorities intersect for one to nine fixed voters', () => {
  for (let n = 1; n <= 9; n++) {
    const sets = [];
    for (let mask = 0; mask < 2 ** n; mask++) {
      const votes = mask.toString(2).replaceAll('0', '').length;
      if (votes > n - votes) sets.push(mask);
    }
    assert.ok(sets.includes(2 ** n - 1));
    for (const a of sets) for (const b of sets) assert.ok(a & b);
  }
});

test('explore preparation, abort, commit, lost replies and recovery', () => {
  const pending = [[0,'active','unknown']];
  const seen = new Set();
  while (pending.length) {
    const [votes, durable, observed] = pending.pop();
    const key = [votes,durable,observed].join('/');
    if (seen.has(key)) continue;
    seen.add(key);
    if (durable === 'commit') assert.equal(votes,7);
    if (observed !== 'unknown') assert.equal(observed,durable);
    if (durable === 'active') {
      for (const id of [1,2,4]) pending.push([votes | id,durable,observed]);
      pending.push([votes,'abort','unknown']);
      if (votes === 7) pending.push([votes,'commit','unknown']);
    } else {
      pending.push([votes,durable,durable], [votes,durable,'unknown']);
    }
  }
  assert.equal(seen.size,26);
});

// Independent finite state exploration. This is not a TLC execution.
function explore({skipFence=false,majorityOnly=false}={}) {
  const stack=[[0,0,'open',0,1,1]];
  const seen=new Set();
  while(stack.length){
    const state=stack.pop();
    const [intents,votes,decision,delivered,epoch,writer]=state;
    if(seen.has(state.join())) continue;
    seen.add(state.join());
    assert.equal(votes & ~intents,0);
    if(decision==='commit')assert.equal(votes,7,'unanimous preparation');
    if(delivered)assert.equal(decision,'commit');
    assert.equal(delivered & ~intents,0);
    if(skipFence || writer===epoch)assert.equal(writer,epoch,'fenced publication');
    if(epoch<3)stack.push([intents,votes,decision,delivered,epoch+1,writer]);
    stack.push([intents,votes,decision,delivered,epoch,epoch]);
    if(decision==='open'){
      stack.push([intents,votes,'abort',delivered,epoch,writer]);
      if(votes===7 || (majorityOnly && [3,5,6].includes(votes)))
        stack.push([intents,votes,'commit',delivered,epoch,writer]);
    }
    for(const bit of [1,2,4]){
      if(decision==='open'){
        stack.push([intents|bit,votes,decision,delivered,epoch,writer]);
        if(intents & bit)stack.push([intents,votes|bit,decision,delivered,epoch,writer]);
      }
      if(decision==='commit')stack.push([intents,votes,decision,delivered|bit,epoch,writer]);
    }
  }
  return seen.size;
}
test('participant recovery and stale publication with negative controls',()=>{
  // 27 intent/vote combinations each for open and abort, 8 committed
  // delivery subsets, 6 possible writer/authority epoch pairs.
  assert.equal(explore(),(27*2+8)*6);
  assert.throws(()=>explore({skipFence:true}),/fenced publication/);
  assert.throws(()=>explore({majorityOnly:true}),/unanimous preparation/);
});
