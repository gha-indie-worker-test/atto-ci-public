import test from 'node:test';
import assert from 'node:assert/strict';

// Bounded SC model: two fixed two-field reservations; four contextual cells.
// No process-heap fallback. Reservation identity and object identity are separate.
function explore(mutant = '') {
  const slot = () => ({ storage: 0, object: 0, phase: 'free', mask: 0 });
  const initial = { used: 0, slots: [slot(), slot()] };
  const states = [initial], seen = new Set([JSON.stringify(initial)]);
  let edges = 0, staleChecks = 0;
  for (const s of states) {
    function emit(label, change, condition = () => true) {
      const q = structuredClone(s);
      change(q); edges++;
      assert.ok(condition(q), label);
      assert.equal(q.used, q.slots.filter(x => x.phase !== 'free').length * 2, 'accounting');
      assert.ok(q.used >= 0 && q.used <= 4, 'contextual capacity');
      for (const x of q.slots) {
        assert.ok(x.phase !== 'live' || x.mask === 3, 'partial publication');
        assert.ok(x.phase !== 'free' && x.phase !== 'reserved' || x.mask === 0, 'unwiped fields');
      }
      const k = JSON.stringify(q);
      if (!seen.has(k)) { seen.add(k); states.push(q); }
    }
    for (let i = 0; i < 2; i++) {
      const x = s.slots[i];
      const step = (name, fn, valid) => emit(name, q => fn(q.slots[i], q), valid);
      if (x.phase === 'free' && x.storage < 2 && s.used + 2 <= 4)
        step('reserve', (t,q) => { t.storage++; t.object = 0; t.phase = 'reserved'; q.used += 2; });
      if (x.phase === 'reserved' && x.object < 2)
        step('begin', t => { t.object++; t.phase = 'initializing'; });
      if (x.phase === 'initializing') {
        for (let bit = 1; bit <= 2; bit *= 2) if (!(x.mask & bit)) step('initialize', t => { t.mask |= bit; });
        if (x.mask === 3 || mutant === 'partial-publish') step('publish', t => { t.phase = 'live'; });
        step('rollback', (t,q) => { t.phase = 'reserved'; t.mask = 0; if (mutant === 'refund-rollback') q.used -= 2; });
      }
      if (x.phase === 'live') step('destroy', t => { t.phase = 'reserved'; t.mask = 0; });
      if (x.phase === 'reserved') step('free', (t,q) => { t.phase = 'free'; q.used -= 2; });
      for (let storage = 1; storage <= 2; storage++) for (let object = 1; object <= 2; object++) {
        const current = storage === x.storage && object === x.object;
        if (!current) staleChecks++;
        if (x.phase === 'live' && (current || mutant === 'ignore-object-epoch' && storage === x.storage))
          step('object authority', () => {}, () => current);
      }
    }
  }
  return {states: seen.size, edges, staleChecks};
}

test('contextual placement conserves reservation and publishes only fully initialized values', () => {
  const r = explore();
  assert.ok(r.states > 100);
  assert.ok(r.staleChecks > 0);
  console.log('CONTEXTUAL_PLACEMENT_MODEL', JSON.stringify(r));
});
for (const [mutant, message] of [
  ['partial-publish', 'partial publication'], ['refund-rollback', 'accounting'], ['ignore-object-epoch', 'object authority']
]) test('negative control: ' + mutant, () => assert.throws(() => explore(mutant), { message: new RegExp(message) }));
