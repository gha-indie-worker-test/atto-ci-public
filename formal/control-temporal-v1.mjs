// Explicit finite-state model checker, not production runtime evidence.
// Two supervisor lanes, one reserved/coalesced CONTROL and DATA slot each.
// Weak progress assumption: the worker eventually takes another step.
import assert from 'node:assert/strict';
const mode = process.argv[2] ?? 'correct';
const initial = {c:0,d:0,rr:0,asleep:false,wake:false,age:[0,0,0,0]};
const bit = (mask,i) => (mask & (1 << i)) !== 0;
const key = s => JSON.stringify(s);
function step(s, action) {
  const n = {...s, age:[...s.age]};
  let served = -1;
  if (action < 4) {
    const lane = action < 2 ? 'c' : 'd', i = action % 2;
    n[lane] |= 1 << i; // reserved CONTROL, coalesced duplicates
    if (mode !== 'lost-wakeup') n.wake = true;
  } else if (n.asleep) {
    if (n.wake) { n.asleep = false; n.wake = false; }
  } else {
    const ready = n.c | n.d;
    if (!ready) { n.asleep = true; n.wake = false; }
    else {
      const first = mode === 'fixed-priority' ? 0 : n.rr;
      const i = bit(ready,first) ? first : 1-first;
      const ctrl = bit(n.c,i) && !(mode === 'data-first' && bit(n.d,i));
      assert.ok(ctrl || !bit(n.c,i), 'CONTROL_PRIORITY');
      const lane = ctrl ? 'c' : 'd';
      n[lane] &= ~(1 << i);
      served = (ctrl ? 0 : 2) + i;
      n.rr = 1-i; n.wake = false;
    }
  }
  assert.ok(!n.asleep || !(n.c | n.d) || n.wake, 'LOST_WAKEUP');
  // Track waiting only in worker steps, not unbounded environment stutters.
  // A DATA progress obligation is conditional on no own CONTROL pending
  // for the entire measured interval. Other lane traffic can be adversarial.
  for (let j=0;j<4;j++) {
    const i=j%2, lane=j<2?'c':'d';
    const eligible = bit(s[lane],i) && bit(n[lane],i) &&
      (j<2 || (!bit(s.c,i) && !bit(n.c,i)));
    if (served===j || !eligible) n.age[j]=0;
    else if (action===4) n.age[j]++;
    assert.ok(n.age[j]<3, j<2?'CONTROL_STARVATION':'DATA_STARVATION');
  }
  return n;
}
const seen=new Map([[key(initial),{s:initial,trace:[]}]]);
const queue=[initial]; let transitions=0;
try {
  for (const s of queue) {
    const trace=seen.get(key(s)).trace;
    for(let action=0;action<5;action++) {
      let n;
      try {n=step(s,action);}
      catch(e) {console.error('COUNTEREXAMPLE '+e.message+' trace='+JSON.stringify([...trace,action]));throw e;}
      transitions++;
      if(!seen.has(key(n))) {seen.set(key(n),{s:n,trace:[...trace,action]});queue.push(n);}
    }
  }
  assert.equal(mode,'correct','MUTANT_SURVIVED');
  console.log('CONTROL_TEMPORAL_PASS states='+seen.size+' transitions='+transitions+' max_wait_worker_steps=3');
} catch(e) { process.exitCode=1; }
