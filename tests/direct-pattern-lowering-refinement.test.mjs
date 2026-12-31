// Host differential reference only. Does not execute an Atto compiler or guest.
import assert from 'node:assert/strict';
import test from 'node:test';

const descriptors = [];
for (const shape of ['discard', 'nested', 'binder']) {
  for (const guard of ['absent', 'false', 'true', 'error']) {
    for (let mask = 0; mask < 32; mask++) {
      const [index, family, tag, nested, loan] = [0, 1, 2, 3, 4].map(i => Boolean(mask & (1 << i)));
      descriptors.push({shape, guard, index, family, tag, nested, loan});
    }
  }
}

// Case-based source oracle, using semantic event sequences.
function sourceArm(a) {
  const ret = (outcome, trace, live = false) => ({outcome, trace, live});
  if (!a.index) return ret('index-error', ['index']);
  if (!a.family) return ret('continue', ['index', 'family']);
  if (!a.tag) return ret('continue', ['index', 'family', 'tag']);
  const prefix = ['index', 'family', 'tag'];
  if (a.shape === 'nested') {
    prefix.push('project', 'nested');
    if (!a.nested) return ret('continue', prefix);
  } else if (a.shape === 'binder') {
    prefix.push('project', 'acquire');
    if (!a.loan) return ret('loan-error', prefix);
  }
  if (a.guard !== 'absent') prefix.push('guard');
  switch (a.guard) {
    case 'false': case 'error':
      if (a.shape === 'binder') prefix.push('release');
      return ret(a.guard === 'error' ? 'guard-error' : 'continue', prefix);
    default: return ret('select', [...prefix, 'select'], a.shape === 'binder');
  }
}

// Candidate MIR interpreter, where a basic block chooses its successor.
function mirArm(a, mutant = '') {
  let pc = 'index', live = false, outcome;
  const trace = [];
  const exit = x => { outcome = x; pc = 'exit'; };
  while (pc !== 'exit') {
    trace.push(pc);
    switch (pc) {
      case 'index': if (a.index) pc = 'family'; else exit(mutant === 'swallow-index' ? 'continue' : 'index-error'); break;
      case 'family': if (a.family || mutant === 'omit-family') pc = 'tag'; else exit('continue'); break;
      case 'tag': if (!a.tag) exit('continue'); else pc = a.shape === 'discard' && mutant !== 'project-discard' ? (a.guard === 'absent' ? 'select' : 'guard') : 'project'; break;
      case 'project': pc = a.shape === 'nested' ? 'nested' : a.shape === 'binder' ? 'acquire' : a.guard === 'absent' ? 'select' : 'guard'; break;
      case 'nested': if (a.nested || mutant === 'bypass-nested') pc = a.guard === 'absent' ? 'select' : 'guard'; else exit('continue'); break;
      case 'acquire': if (!a.loan) { if (mutant === 'release-failed') pc = 'release'; else exit('loan-error'); } else { live = true; pc = a.guard === 'absent' ? 'select' : 'guard'; } break;
      case 'guard': if (a.guard === 'true') pc = 'select'; else if (live && mutant !== 'omit-rollback') pc = 'release'; else exit(a.guard === 'error' ? 'guard-error' : 'continue'); break;
      case 'release': live = false; exit(a.guard === 'error' ? 'guard-error' : 'continue'); break;
      case 'select': exit('select'); break;
      default: throw new Error(`unexpected block ${pc}`);
    }
  }
  return {outcome, trace, live};
}

// Independent sequencing: source maps then cuts the observable prefix;
// lowered code iterates lazily. Subject evaluation is represented by one event.
function sourceMatch(arms) {
  const rs = arms.map(sourceArm);
  const stop = rs.findIndex(r => r.outcome !== 'continue');
  const reached = stop < 0 ? rs : rs.slice(0, stop + 1);
  return {selected: stop >= 0 && rs[stop].outcome === 'select' ? stop : -1,
    outcome: stop < 0 ? 'exhausted' : rs[stop].outcome,
    trace: ['subject', ...reached.flatMap((r,i) => r.trace.map(t => `${i}:${t}`))],
    live: stop >= 0 && rs[stop].live};
}
function mirMatch(arms) {
  const trace = ['subject'];
  for (let i = 0; i < arms.length; i++) {
    const r = mirArm(arms[i]);
    trace.push(...r.trace.map(t => `${i}:${t}`));
    if (r.outcome !== 'continue') return {selected: r.outcome === 'select' ? i : -1,
      outcome: r.outcome, trace, live: r.live};
  }
  return {selected: -1, outcome: 'exhausted', trace, live: false};
}

test('all 384 single-arm combinations, exact ordered trace and binder state', () => {
  for (const a of descriptors) assert.deepEqual(mirArm(a), sourceArm(a), JSON.stringify(a));
});
test('all 147456 ordered two-arm combinations and empty match', () => {
  assert.deepEqual(mirMatch([]), sourceMatch([]));
  for (const a of descriptors) for (const b of descriptors) assert.deepEqual(mirMatch([a,b]), sourceMatch([a,b]));
});
test('six concrete weakened CFG variants are each detected', () => {
  for (const mutant of ['omit-family', 'project-discard', 'omit-rollback', 'swallow-index', 'bypass-nested', 'release-failed']) {
    const witness = descriptors.find(a => JSON.stringify(mirArm(a,mutant)) !== JSON.stringify(sourceArm(a)));
    assert.ok(witness, `mutant survived: ${mutant}`);
  }
});
