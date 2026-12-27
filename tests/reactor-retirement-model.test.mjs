import test from 'node:test';
import assert from 'node:assert/strict';

// Bounded reference model, not an implementation or guest parity evidence.
// ack means the host has independently established physical quiescence.
const LIMIT = 2;
const initial = { gen: 0, phase: 'idle', pinned: false, notified: [0, 0], released: [0, 0] };
function step(state, event, mutant = '') {
  const s = structuredClone(state);
  if (event.kind === 'submit') {
    if (s.phase !== 'idle' || s.gen === LIMIT) return s;
    s.gen++; s.phase = 'pending'; s.pinned = true;
    return s;
  }
  if ((!s.pinned || event.gen !== s.gen) && mutant !== 'stale') return s;
  if (!s.pinned) return s;
  const i = s.gen - 1;
  if (event.kind === 'cancel' && s.phase === 'pending') {
    s.phase = 'cancelled'; s.notified[i]++;
    if (mutant === 'early') s.pinned = false;
  } else if (event.kind === 'complete' || (event.kind === 'ack' && s.phase === 'cancelled')) {
    if (s.phase === 'pending') s.notified[i]++;
    s.released[i]++; s.pinned = false; s.phase = 'idle';
  }
  return s;
}
function invariant(s) {
  assert.equal(s.pinned, s.phase !== 'idle', 'pin retained through logical cancellation');
  for (let i = 0; i < LIMIT; i++) {
    assert.ok(s.notified[i] <= 1 && s.released[i] <= 1);
    assert.ok(s.released[i] <= s.notified[i]);
    if (i + 1 < s.gen || (i + 1 === s.gen && s.phase === 'idle')) {
      assert.equal(s.notified[i], 1); assert.equal(s.released[i], 1);
    }
  }
}
const events = [{kind: 'submit'}, ...Array.from({length: LIMIT}, (_, i) =>
  ['cancel', 'complete', 'ack'].map(kind => ({kind, gen: i + 1}))).flat()];
function explore(mutant = '') {
  const seen = new Set(); const queue = [initial]; let edges = 0;
  while (queue.length) {
    const s = queue.pop(); const key = JSON.stringify(s);
    if (seen.has(key)) continue;
    seen.add(key); invariant(s);
    for (const e of events) {
      const next = step(s, e, mutant); edges++;
      if (e.kind !== 'submit' && e.gen !== s.gen) assert.deepEqual(next, s, 'stale event changed current slot');
      if (!seen.has(JSON.stringify(next))) queue.push(next);
    }
  }
  return {states: seen.size, edges};
}
test('exhaustive two-generation retirement model', () => {
  const result = explore();
  assert.ok(result.states >= 7); assert.equal(result.edges, result.states * events.length);
  console.log(JSON.stringify(result));
});
test('oracle detects early release and stale-generation delivery', () => {
  assert.throws(() => explore('early'), /pin retained/);
  assert.throws(() => explore('stale'), /stale event changed/);
});
