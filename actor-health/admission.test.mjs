// Bounded reference schedules only. Each transition is atomic.
// Run with node --test actor-health/admission.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import policy from './v1.json' with {type: 'json'};

function permits(state, health, restricted) {
  if (state !== 'Running') return false;
  const rule = policy.running[health];
  return rule === 'allow' || (rule === 'restricted' && restricted);
}

test('closed lifecycle and health matrix', () => {
  const states = 'Created Initializing Running Draining Faulted Quarantined Terminating Terminated'.split(' ');
  const health = ['Unknown','Healthy','Degraded','Unhealthy'];
  assert.deepEqual(Object.keys(policy.edges).sort(), [...states].sort());
  assert.deepEqual(Object.keys(policy.running).sort(), [...health].sort());
  // Independent expected edges in the fixed order above.
  const masks = [66,84,88,80,32,64,128,0];
  for (const [i, state] of states.entries()) {
    const edges = policy.edges[state];
    assert.equal(new Set(edges).size, edges.length);
    assert.ok(edges.every(x => states.includes(x)));
    for (const [j, to] of states.entries())
      assert.equal(edges.includes(to), Boolean(masks[i] & (1 << j)), state + ' -> ' + to);
    for (const h of health) for (const grant of [false,true])
      assert.equal(permits(state,h,grant), state === 'Running' &&
        (h === 'Healthy' || (h === 'Degraded' && grant)));
  }
});

function* orders(rest) {
  if (!rest.length) yield [];
  for (const event of rest)
    for (const tail of orders(rest.filter(x => x !== event))) yield [event,...tail];
}

function execute(order, full) {
  // A sender prepared a private copy for generation 1 and holds a credit.
  // The old I/O loan keeps old storage alive across replacement.
  let generation = 1, parent = 1, state = 'Running', health = 'Healthy';
  let credit = 1, admitted = 0, refunded = 0, cancelled = 0;
  let loan = 1, released = 0, callbacks = 0, notices = 0, peer = 0;
  const actions = {
    send() {
      credit--;
      if (generation !== 1 || !permits(state,health,false) || full) refunded++;
      else admitted++;
    },
    panic() {
      assert.ok(policy.edges[state].includes('Faulted'));
      state = 'Faulted';
      health = 'Unhealthy';
      cancelled += admitted; // trusted cancellation of queued work
      if (parent === 1) notices++; // old route only
    },
    replaceParent() { parent++; },
    replaceChild() {
      assert.equal(state, 'Faulted');
      generation++; // independent storage, old loan remains outstanding
      state = 'Running';
      health = 'Healthy';
    },
    complete() {
      if (!loan) return;
      loan--;
      released++;
      if (generation === 1 && state === 'Running') callbacks++;
    },
    peer() { peer++; }
  };
  for (const event of order) {
    actions[event]();
    if (event === 'complete') actions.complete();
    assert.equal(credit + admitted + refunded, 1);
    assert.equal(loan + released, 1);
  }
  actions.complete();
  return [admitted, refunded, cancelled, notices, callbacks, released, peer];
}

test('prepared send, panic, supervision, replacement and late I/O', () => {
  let count = 0;
  for (const order of orders(['send','panic','replaceParent','replaceChild','complete','peer'])) {
    const before = event => order.indexOf(event) < order.indexOf('panic');
    if (before('replaceChild')) continue;
    for (const full of [false,true]) {
      const accepted = Number(!full && before('send'));
      assert.deepEqual(execute(order, full), [accepted, 1-accepted, accepted,
        Number(!before('replaceParent')), Number(before('complete')), 1, 1],
        JSON.stringify({order,full}));
      count++;
    }
  }
  assert.equal(count,720);
});
