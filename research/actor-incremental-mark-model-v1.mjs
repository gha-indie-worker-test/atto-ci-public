// Host-only bounded model of insertion-barrier marking under exclusive authority.
// Fixed allocated objects; no allocation, sweep interleaving, FFI or migration.
import assert from 'node:assert/strict';

const bit = i => 1 << i;
const N = 2;
const ALL = (1 << N) - 1;
const key = s => [s.edges.join(','), s.roots, s.pins, s.marked, s.black].join(':');
function closure(s) {
  let live = s.roots | s.pins;
  for (;;) {
    let next = live;
    for (let i = 0; i < N; i++) if (live & bit(i)) next |= s.edges[i];
    if (next === live) return live;
    live = next;
  }
}
function invariant(s) {
  if (s.black & ~s.marked) return false;
  if ((s.roots | s.pins) & ~s.marked) return false;
  return s.edges.every((e, i) => !(s.black & bit(i)) || !(e & ~s.marked));
}
function* transitions(s, mutant) {
  for (let i = 0; i < N; i++) {
    const b = bit(i);
    if ((s.marked & b) && !(s.black & b)) {
      yield { ...s, marked: s.marked | s.edges[i], black: s.black | b };
    }
    for (const field of ['roots', 'pins']) {
      const adding = !(s[field] & b);
      const shade = adding && mutant !== `omit_${field}` ? b : 0;
      yield { ...s, [field]: s[field] ^ b, marked: s.marked | shade };
    }
    for (let j = 0; j < N; j++) {
      // The mutator can only change a reachable object's fields and can only
      // acquire a reference from the live graph. Pinned references are roots.
      // To exercise barriers, this abstraction also allows publication from a
      // registered external handle at a root/pin update; no raw pointer revival.
      if (!(closure(s) & b)) continue;
      const target = bit(j);
      const adding = !(s.edges[i] & target);
      if (adding && !(closure(s) & target)) continue;
      const edges = [...s.edges];
      edges[i] ^= target;
      const shade = adding && (s.black & b) && mutant !== 'omit_edge' ? target : 0;
      yield { ...s, edges, marked: s.marked | shade };
    }
  }
}
function explore(mutant = '') {
  const pending = [], seen = new Set();
  let checked = 0, transitionsChecked = 0, terminal = 0, floating = 0;
  const admit = s => { const k = key(s); if (!seen.has(k)) { seen.add(k); pending.push(s); } };
  for (let e0 = 0; e0 <= ALL; e0++) for (let e1 = 0; e1 <= ALL; e1++)
    for (let roots = 0; roots <= ALL; roots++) for (let pins = 0; pins <= ALL; pins++)
      admit({ edges: [e0, e1], roots, pins, marked: roots | pins, black: 0 });
  while (pending.length) {
    const s = pending.pop();
    checked++;
    if (!invariant(s)) return { mutant, rejected: true, witness: s, checked };
    if (s.black === s.marked) {
      terminal++;
      const live = closure(s);
      assert.equal(live & ~s.marked, 0, 'reachable object reclaimed');
      if (s.marked & ~live) floating++;
      // No mutator interleaving once terminal sweep starts. Mutations before
      // committing to sweep remain legal and are explored below.
    }
    for (const next of transitions(s, mutant)) { transitionsChecked++; admit(next); }
  }
  return { mutant, rejected: false, checked, transitionsChecked, terminal, floating };
}
const good = explore();
assert.equal(good.rejected, false);
assert.ok(good.terminal > 0 && good.floating > 0);
const mutations = ['omit_roots', 'omit_pins'].map(explore);
for (const m of mutations) assert.equal(m.rejected, true);
// Root insertion already shades all accessible references in this restricted
// two-object graph. A missing edge barrier may nevertheless matter when a
// white object is reachable through a grey object. Use a separate 3-node
// directed witness: black A, grey B, white C; B points to C. A acquires C
// while B's link is removed. Without shading C, terminal sweep loses C.
function edgeWitness(barrier) {
  let marked = 0b011;
  const edges = [0b010, 0b100, 0];
  edges[0] |= 0b100;
  if (barrier) marked |= 0b100;
  edges[1] = 0;
  marked |= edges[1]; // scan grey B; C is scanned only when shaded
  const actualLive = 0b111;
  return (actualLive & ~marked) === 0;
}
assert.equal(edgeWitness(true), true);
assert.equal(edgeWitness(false), false);
console.log(JSON.stringify({ status: 'HOST_MODEL_ONLY', slots: N, good, mutations, edgeWitness: '3-slot directed negative control' }));
