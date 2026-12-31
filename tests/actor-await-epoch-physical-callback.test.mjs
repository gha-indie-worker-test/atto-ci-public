import test from 'node:test';
import assert from 'node:assert/strict';

// Finite sequentially-consistent model: one actor task, two successive awaits,
// one producer callback per await, and a separate physical callback exit.
// No claim of implementation refinement or unbounded liveness.
function explore(mutant = '') {
  const initial = { actor: 'live', task: 'running', epoch: 0, callbacks: [0, 0], wakes: [0, 0] };
  const states = [initial], seen = new Set([JSON.stringify(initial)]);
  let transitions = 0, staleAttempts = 0;
  for (const s of states) {
    function emit(label, change, valid = () => true) {
      const q = structuredClone(s);
      change(q); transitions++;
      assert.ok(valid(q), label);
      assert.ok(q.wakes.every(n => n <= 1), 'duplicate wake');
      assert.ok(q.actor !== 'reclaimed' || (q.task === 'retired' && q.callbacks.every(x => x !== 1)), 'early reclamation');
      assert.ok(q.task !== 'retired' || q.callbacks.every(x => x !== 1), 'root retired with physical callback');
      const key = JSON.stringify(q);
      if (!seen.has(key)) { seen.add(key); states.push(q); }
    }
    if (s.actor === 'live') emit('STOP', q => { q.actor = 'stopping'; });
    if (s.actor === 'live' && s.task === 'running' && s.epoch < 2)
      emit('await', q => { q.epoch++; q.task = 'waiting'; q.callbacks[q.epoch - 1] = 1; });
    if (s.actor === 'live' && s.task === 'ready') emit('resume', q => { q.task = 'running'; });
    if (s.actor === 'live' && s.task === 'waiting') emit('cancel await', q => { q.task = 'running'; });
    if (s.actor === 'stopping' && s.task !== 'retired' && (mutant === 'early-root' || s.callbacks.every(x => x !== 1)))
      emit('root retirement', q => { q.task = 'retired'; });
    if (s.actor === 'stopping' && s.task === 'retired') emit('reclaim', q => { q.actor = 'reclaimed'; });
    for (let i = 0; i < 2; i++) {
      // 0 = never issued, 1 = physically active, 2 = exited. A delayed copied
      // receipt can be presented after exit, but may not authorize a wake.
      if (s.callbacks[i] === 0) continue;
      if (s.callbacks[i] === 1) emit('callback exit', q => { q.callbacks[i] = 2; });
      const current = i + 1 === s.epoch;
      if (!current) staleAttempts++;
      const allowed = s.actor === 'live' && s.task === 'waiting' &&
        (current || mutant === 'ignore-await-epoch') && s.callbacks[i] === 1 && s.wakes[i] === 0;
      if (allowed) emit('notification authority', q => {
        q.wakes[i]++; q.task = mutant === 'inline-resume' ? 'running' : 'ready';
      }, q => current && q.task === 'ready');
    }
  }
  return { states: seen.size, transitions, staleAttempts };
}

test('bounded await epochs fence stale producer notifications and root retirement', () => {
  const r = explore();
  assert.ok(r.states > 20);
  assert.ok(r.staleAttempts > 0);
  console.log('AWAIT_EPOCH_MODEL', JSON.stringify(r));
});
for (const [mutant, violation] of [
  ['ignore-await-epoch', 'notification authority'],
  ['inline-resume', 'notification authority'],
  ['early-root', 'root retired with physical callback']
]) test(`negative control: ${mutant}`, () => assert.throws(() => explore(mutant), { message: violation }));
