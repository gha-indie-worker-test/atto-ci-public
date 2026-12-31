// HOST_MODEL_ONLY: finite graph completions, not compiler extraction or guest evidence.
import assert from 'node:assert/strict';
const ids = ['A', 'B', 'C'];
const pairs = ids.flatMap(a => ids.filter(b => b !== a).map(b => [a,b]));
function claim(nodes, known, unknown, from, to, exclude = null) {
  if (!nodes.includes(from) || !nodes.includes(to) || from === to ||
      (exclude !== null && (!nodes.includes(exclude) || exclude === from || exclude === to))) return 'INVALID';
  const seen = new Set([from]), queue = [from];
  for (let i = 0; i < queue.length; i++) {
    for (const [a,b] of known) if (a === queue[i] && b !== exclude && !seen.has(b)) {
      seen.add(b); queue.push(b);
    }
  }
  if (seen.has(to)) return 'REFUTED';
  return queue.some(a => unknown.has(a)) ? 'UNCERTIFIED' : 'PROVED';
}
// Independent oracle: enumerate every completion and calculate transitive closure.
function reachable(edges, from, to) {
  const matrix = ids.map(a => ids.map(b => a === b || edges.some(([x,y]) => x === a && y === b)));
  for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
    matrix[i][j] ||= matrix[i][k] && matrix[k][j];
  return matrix[ids.indexOf(from)][ids.indexOf(to)];
}
let comparisons = 0, completions = 0, ignoredUnknownMutants = 0, globalUnknownMutants = 0;
for (let mask = 0; mask < 64; mask++) for (let u = 0; u < 8; u++) {
  const known = pairs.filter((_,i) => mask & (1 << i));
  const unknown = new Set(ids.filter((_,i) => u & (1 << i)));
  const optional = pairs.filter(([a,b],i) => unknown.has(a) && !(mask & (1 << i)));
  for (const [from,to] of pairs) {
    const actual = claim(ids, known, unknown, from, to);
    let all = true, any = false;
    for (let extra = 0; extra < 2 ** optional.length; extra++) {
      const complete = [...known, ...optional.filter((_,i) => extra & (1 << i))];
      const found = reachable(complete, from, to);
      all &&= found; any ||= found; completions++;
    }
    const expected = all ? 'REFUTED' : any ? 'UNCERTIFIED' : 'PROVED';
    assert.equal(actual, expected);
    if (actual !== claim(ids, known, new Set(), from, to)) ignoredUnknownMutants++;
    if (actual === 'PROVED' && unknown.size) globalUnknownMutants++;
    comparisons++;
  }
}
assert.equal(comparisons, 3072);
assert.ok(ignoredUnknownMutants > 0 && globalUnknownMutants > 0);
const nodes = [...ids, 'Gate'];
const mediated = [['A','Gate'],['Gate','C']];
assert.equal(claim(nodes, mediated, new Set(['Gate']), 'A','C','Gate'), 'PROVED');
assert.equal(claim(nodes, mediated, new Set(['A']), 'A','C','Gate'), 'UNCERTIFIED');
assert.equal(claim(nodes, [...mediated,['A','C']], new Set(['B']), 'A','C','Gate'), 'REFUTED');
assert.equal(claim(nodes, mediated, new Set(), 'A','C','A'), 'INVALID');
console.log(JSON.stringify({scope:'HOST_MODEL_ONLY',comparisons,completions,ignoredUnknownMutants,globalUnknownMutants,projectionControls:4}));

// Independent certificate predicate: a cut is a set containing the source,
// excluding the target and gateway, with no unresolved outgoing source and
// no known edge leaving it in the projected DATA relation. The caller must
// authenticate the graph and completeness facts; this is a host oracle only.
function checkCut(nodes, known, unknown, from, to, exclude, members) {
  if (!nodes.includes(from) || !nodes.includes(to) || from === to ||
      (exclude !== null && (!nodes.includes(exclude) || exclude === from || exclude === to))) return false;
  if (!Array.isArray(members) || members.length > nodes.length ||
      Object.keys(members).length !== members.length) return false;
  for (let i = 0; i < members.length; i++) if (!Object.hasOwn(members,i) ||
      !nodes.includes(members[i]) || members[i] === exclude || unknown.has(members[i])) return false;
  const cut = new Set(members);
  if (cut.size !== members.length || !cut.has(from) || cut.has(to)) return false;
  return known.every(([a,b]) => !cut.has(a) || b === exclude || cut.has(b));
}
let cutQueries = 0, candidates = 0, validCuts = 0, unsafeCuts = 0;
for (let mask = 0; mask < 64; mask++) for (let u = 0; u < 8; u++) {
  const known = pairs.filter((_,i) => mask & (1 << i));
  const unknown = new Set(ids.filter((_,i) => u & (1 << i)));
  for (const [from,to] of pairs) for (const exclude of [null, ...ids.filter(x => x !== from && x !== to)]) {
    const expected = claim(ids, known, unknown, from, to, exclude);
    let found = false;
    for (let bits = 0; bits < 8; bits++) {
      const cut = ids.filter((_,i) => bits & (1 << i));
      const accepted = checkCut(ids,known,unknown,from,to,exclude,cut);
      if (accepted) { found = true; validCuts++; }
      else if (checkCut(ids,known,new Set(),from,to,exclude,cut)) unsafeCuts++;
      candidates++;
    }
    assert.equal(found, expected === 'PROVED');
    cutQueries++;
  }
}
assert.equal(cutQueries, 6144);
assert.equal(candidates, 49152);
assert.ok(validCuts > 0 && unsafeCuts > 0);
assert.ok(checkCut(nodes,mediated,new Set(['Gate']), 'A','C','Gate',['A']));
const badCuts = [[], ['A','A'], ['A','C'], ['A','Gate'], ['A','foreign'], new Array(1)];
for (const bad of badCuts) assert.equal(checkCut(nodes,mediated,new Set(['Gate']), 'A','C','Gate',bad), false);
assert.equal(checkCut(nodes,mediated,new Set(['A']), 'A','C','Gate',['A']), false);
assert.equal(checkCut(nodes,[...mediated,['A','C']],new Set(['Gate']), 'A','C','Gate',['A']), false);
assert.equal(checkCut(nodes,mediated,new Set(), 'A','C','A',['A']), false);
console.log(JSON.stringify({scope:'HOST_MODEL_ONLY',cutQueries,candidates,validCuts,unsafeCuts,negativeControls:9}));
