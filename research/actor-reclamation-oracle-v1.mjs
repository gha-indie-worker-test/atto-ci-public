// Abstract host model only: no compiler, allocator, timing or runtime claims.
import assert from 'node:assert/strict';

const N = 3;
const ALL = (1 << N) - 1;
const bit = i => 1 << i;

// Reference oracle: repeated relational closure, independent of worklist.
function closure(allocated, roots, edges) {
  let live = roots;
  for (;;) {
    let next = live;
    for (let i = 0; i < N; i++) {
      if (live & bit(i)) next |= edges[i];
    }
    next &= allocated;
    if (next === live) return live;
    live = next;
  }
}

// Candidate: precise stop-the-actor traversal, followed by bitmap subtraction.
// The model assumes exclusive authority, a complete root snapshot and valid edges.
function collect(allocated, roots, pins, edges, omitPins = false) {
  let marked = 0;
  const work = [];
  const shade = i => {
    if (!(allocated & bit(i))) throw new Error('invalid object start');
    if (!(marked & bit(i))) { marked |= bit(i); work.push(i); }
  };
  const initial = roots | (omitPins ? 0 : pins);
  for (let i = 0; i < N; i++) if (initial & bit(i)) shade(i);
  while (work.length) {
    const i = work.pop();
    for (let j = 0; j < N; j++) if (edges[i] & bit(j)) shade(j);
  }
  const reclaimed = allocated & ~marked;
  return { marked, reclaimed, remaining: allocated & ~reclaimed };
}

let cases = 0;
let mutationWitnesses = 0;
for (let allocated = 0; allocated <= ALL; allocated++) {
  for (let encoded = 0; encoded < (1 << (N * N)); encoded++) {
    const edges = Array.from({length: N}, (_, i) => (encoded >> (N * i)) & ALL);
    // No dangling references or edges in free slots in this abstract model.
    if (edges.some((e, i) => (e & ~allocated) || (!(allocated & bit(i)) && e))) continue;
    for (let roots = 0; roots <= ALL; roots++) {
      if (roots & ~allocated) continue;
      for (let pins = 0; pins <= ALL; pins++) {
        if (pins & ~allocated) continue;
        const expected = closure(allocated, roots | pins, edges);
        const result = collect(allocated, roots, pins, edges);
        assert.equal(result.marked, expected);
        assert.equal(result.remaining, expected);
        assert.equal(result.reclaimed & expected, 0);
        assert.equal(result.reclaimed | result.remaining, allocated);
        assert.equal(result.reclaimed & result.remaining, 0);
        // Mutation control: forgetting pinned roots must be observable.
        if (collect(allocated, roots, pins, edges, true).remaining !== expected) mutationWitnesses++;
        cases++;
      }
    }
  }
}
assert.ok(cases > 0 && mutationWitnesses > 0);
assert.equal(collect(3, 0, 0, [2, 1, 0]).reclaimed, 3, 'unreachable cycle');
assert.equal(collect(3, 1, 0, [2, 1, 0]).reclaimed, 0, 'reachable cycle');
assert.throws(() => collect(1, 1, 0, [2, 0, 0]), /invalid object start/);
console.log(JSON.stringify({status:'HOST_MODEL_ONLY', slots:N, cases, mutationWitnesses}));
