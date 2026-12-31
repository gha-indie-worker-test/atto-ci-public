import test from 'node:test';
import assert from 'node:assert/strict';

// One provisional actor, one final identity, a mutable input slot, and
// one linear registration permit. The environment can replace the input
// once. History flags are ghost state, never admission conditions.
const initial = {
  phase:'building', id:null, port:null, revision:0, proof:null,
  owner:'builder', settlements:0, published:false, escaped:false
};
const events = ['user','order','valid','invalid','validate','replace',
  'publish','cancel','fail','recover','close','escape'];
function step(s, event, mutant) {
  const building = s.phase === 'building';
  if (event === 'recover' && s.owner === 'cleanup')
    return {...s, owner:null, settlements:s.settlements+1};
  if (event === 'close' && s.owner === 'actor')
    return {...s, phase:'closed', owner:null, settlements:s.settlements+1};
  if (!building) return;
  switch (event) {
    case 'user':
    case 'order':
      if (s.id === null && (event === 'user' || mutant === 'brand'))
        return {...s, id:event};
      break;
    case 'valid':
    case 'invalid':
      if (s.port === null) return {...s, port:event === 'valid' ? 8080 : 0};
      break;
    case 'validate':
      if (s.port !== null && s.port > 0 && s.port <= 65535)
        return {...s, proof:s.revision};
      break;
    case 'replace':
      if (s.revision === 0 && s.port !== null)
        return {...s, revision:1, port:s.port === 0 ? 8080 : 0};
      break;
    case 'publish':
      if ((s.id !== null || mutant === 'init') && s.proof !== null &&
          (s.proof === s.revision || mutant === 'stale'))
        return {...s, phase:'live', published:true, owner:'actor'};
      break;
    case 'cancel':
    case 'fail':
      return {...s, phase:'aborted', owner:mutant === 'leak' ? null : 'cleanup'};
    case 'escape':
      if (mutant === 'escape') return {...s, escaped:true};
  }
}

function invariant(s) {
  const valid = s.id === 'user' && s.port === 8080 && s.proof === s.revision;
  return !s.escaped && (s.id === null || s.id === 'user') &&
    (!s.published || valid) && s.published === ['live','closed'].includes(s.phase) &&
    s.settlements + Number(s.owner !== null) === 1 &&
    ({building:s.owner === 'builder', live:s.owner === 'actor',
      aborted:s.owner === 'cleanup' || s.owner === null, closed:s.owner === null})[s.phase];
}

function explore(mutant) {
  const seen = new Set();
  const queue = [[initial, []]];
  for (const [s, trace] of queue) {
    const key = JSON.stringify(s);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!invariant(s)) return {counterexample:trace};
    for (const event of events) {
      const next = step(s,event,mutant);
      if (next) queue.push([next, [...trace,event]]);
    }
  }
  return {states:seen.size};
}

test('reachable publication and disposition states', () => {
  const result = explore();
  assert.deepEqual(result, {states:52});
});
test('successful and aborted paths are reachable, settlement cannot repeat', () => {
  const run = (...events) => events.reduce((s,e) => step(s,e), initial);
  const live = run('user','invalid','replace','validate','publish');
  assert.equal(live.phase,'live');
  assert.equal(step(live,'publish'),undefined);
  assert.equal(step(live,'user'),undefined);
  assert.equal(step(step(live,'close'),'close'),undefined);
  for (const reason of ['cancel','fail']) {
    const aborted = run('user','valid','validate',reason);
    assert.equal(step(aborted,'publish'),undefined);
    assert.equal(step(step(aborted,'recover'),'recover'),undefined);
  }
});
test('weakened guards yield concrete shortest witnesses', () => {
  for (const mutant of ['brand','init','stale','leak','escape']) {
    const {counterexample} = explore(mutant);
    assert.ok(counterexample?.length, mutant);
    if (mutant === 'stale') assert.deepEqual(counterexample,
      ['user','valid','validate','replace','publish']);
  }
});
