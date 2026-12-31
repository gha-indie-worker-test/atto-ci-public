import test from 'node:test';
import assert from 'node:assert/strict';

// Bounded abstract transition system: two actor generations, two task slots,
// two incarnations per slot. Notifications have no authority to execute guest
// code; only a separate carrier-resume transition can do so.
function explore(mutant = '') {
  const empty = () => ({ epoch: 0, phase: 'empty', loan: false, pin: false });
  const initial = { actor: 0, phase: 'live', slots: [empty(), empty()] };
  const key = JSON.stringify;
  const states = [initial], seen = new Set([key(initial)]);
  let edges = 0, stale = 0, staleRejected = 0, staleSlot = 0;
  for (const s of states) {
    const emit = (label, mutate, validate = () => true) => {
      const q = structuredClone(s);
      mutate(q); edges++;
      const safe = validate(q) && q.slots.every(t =>
        (!t.loan || t.phase === 'running') &&
        (t.phase !== 'empty' || (!t.loan && !t.pin))) &&
        (!['reclaimed', 'done'].includes(q.phase) ||
          q.slots.every(t => t.phase === 'empty' && !t.loan && !t.pin));
      if (!safe) throw Error(label);
      const k = key(q);
      if (!seen.has(k)) { seen.add(k); states.push(q); }
    };
    if (s.phase === 'live') emit('stop', q => { q.phase = 'stopping'; });
    if (s.phase === 'stopping' && (mutant === 'early-reclaim' || s.slots.every(t => t.phase === 'empty')))
      emit('reclaim', q => { q.phase = 'reclaimed'; });
    if (s.phase === 'reclaimed') emit('done', q => { q.phase = 'done'; });
    if (s.phase === 'done' && s.actor === 0) emit('restart', q => {
      q.actor++; q.phase = 'live'; q.slots = [empty(), empty()];
    });
    for (let i = 0; i < 2; i++) {
      const t = s.slots[i], live = s.phase === 'live';
      const step = (label, fn, validate) => emit(label, q => fn(q.slots[i]), validate);
      if (live && t.phase === 'empty' && t.epoch < 2) step('admit', x => {
        x.epoch++; x.phase = 'running';
      });
      if (live && t.phase === 'running' && !t.loan) step('borrow', x => { x.loan = true; });
      if (t.loan) step('release-loan', x => { x.loan = false; });
      if (live && t.phase === 'running' && !t.pin) step('pin', x => { x.pin = true; });
      if (t.pin) step('physical-exit', x => { x.pin = false; });
      if (live && t.phase === 'running' && (!t.loan || mutant === 'suspend-loan'))
        step('suspend', x => { x.phase = 'waiting'; });
      if (t.phase !== 'empty' && !t.loan && !t.pin &&
          (s.phase === 'stopping' || t.phase === 'running'))
        step('retire', x => { x.phase = 'empty'; });
      if (live && t.phase === 'ready') step('resume', x => { x.phase = 'running'; });
      // Enumerate possible delayed notifications even after slot reuse or restart.
      for (let actor = 0; actor <= 1; actor++) for (let epoch = 1; epoch <= 2; epoch++) {
        const current = actor === s.actor && epoch === t.epoch;
        if (!current) { stale++; if (actor === s.actor) staleSlot++; }
        const accepted = live && t.phase === 'waiting' && actor === s.actor &&
          (epoch === t.epoch || mutant === 'ignore-task-epoch');
        if (!accepted) { if (!current) staleRejected++; continue; }
        step('notify', x => { x.phase = mutant === 'inline-resume' ? 'running' : 'ready'; },
          q => current && q.slots[i].phase === 'ready');
      }
    }
  }
  return { states: seen.size, edges, stale, staleRejected, staleSlot };
}

test('actor and task incarnation fences hold over every reachable state', () => {
  const r = explore();
  assert.ok(r.states > 1000);
  assert.ok(r.staleSlot > 0);
  assert.equal(r.staleRejected, r.stale);
  console.log('TASK_INCARNATION_MODEL', JSON.stringify(r));
});
for (const [mutant, violation] of [
  ['early-reclaim', 'reclaim'], ['suspend-loan', 'suspend'],
  ['ignore-task-epoch', 'notify'], ['inline-resume', 'notify']
]) test(`negative control: ${mutant}`, () => assert.throws(() => explore(mutant), { message: violation }));
