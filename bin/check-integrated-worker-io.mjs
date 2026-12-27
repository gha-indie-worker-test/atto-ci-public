// Bounded model of a single serial actor with one recycled watch slot.
// Run with node bin/check-integrated-worker-io.mjs. No backend is qualified.
import assert from 'node:assert/strict';

function* orders(xs) {
  if (!xs.length) yield [];
  for (const x of xs)
    for (const tail of orders(xs.filter(y => y !== x))) yield [x, ...tail];
}

// A failed admission may leave a kernel event in a worker's local batch.
// The retry gets generation 2. Dispatch can run between any two transitions.
function simulate(order, fault = '') {
  let released = false, timer = true, watch = true, winner, mail = 0;
  const queue = [], delivered = [];
  for (const event of order) {
    if (event === 'release') released = true;
    else if (event === 'mail') queue.push(event);
    else if (event === 'stale' && fault !== 'ignore-generation') continue;
    else if (!winner || fault === 'double-claim') {
      winner = event;
      watch = false;
      if (fault !== 'leak-timer') timer = false;
      if (released || fault !== 'lose-early') queue.push(event);
    }
    if (released || fault === 'early-dispatch') {
      while (queue.length) {
        assert.ok(released, 'actor still executing');
        const next = queue.shift();
        if (next === 'mail') mail++;
        else delivered.push(next);
      }
    }
  }
  assert.equal(mail, 1);
  assert.deepEqual(delivered, [order.find(x => ['ready','timeout','cancel'].includes(x))]);
  assert.ok(!timer && !watch, 'live registration');
  return delivered[0];
}

const schedules = [...orders(['release','mail','ready','timeout','cancel','stale'])];
const counts = {ready:0, timeout:0, cancel:0};
for (const order of schedules) counts[simulate(order)]++;
assert.deepEqual(counts, {ready:240, timeout:240, cancel:240});
const faults = ['ignore-generation','double-claim','leak-timer','lose-early','early-dispatch'];
for (const fault of faults) {
  assert.throws(() => {
    for (const order of schedules) simulate(order, fault);
  }, assert.AssertionError, fault);
}
console.log(JSON.stringify({schedules:schedules.length, counts, rejectedFaults:faults.length}));
