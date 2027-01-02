// Finite reference model only: no runtime refinement, guest or liveness claim.
// States: idle, running, cancelled-but-physically-live. Capacity is physical.
import assert from 'node:assert/strict';
const explore = (lanes, cap, mutation = '') => {
  const initial = Array(lanes).fill(0), pending = [initial], seen = new Set();
  let transitions = 0, cancelEdges = 0, exitEdges = 0, blockedAtCapacity = 0;
  while (pending.length) {
    const s = pending.pop(), key = s.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    const physical = s.filter(v => v !== 0).length;
    assert.ok(physical <= cap, 'physical capacity exceeded');
    for (let i = 0; i < lanes; i++) {
      const count = mutation === 'logical-credit' ? s.filter(v => v === 1).length : physical;
      if (s[i] === 0 && count >= cap) blockedAtCapacity++;
      const next = s[i] === 0 ? (count < cap ? [[1, 'admit']] : []) :
        s[i] === 1 ? [[mutation === 'early-refund' ? 0 : 2, 'cancel'], [0, 'exit']] : [[0, 'exit']];
      for (const [v, op] of next) {
        const t = s.slice(); t[i] = v;
        const after = t.filter(x => x !== 0).length;
        if (op === 'cancel') { cancelEdges++; assert.equal(after, physical, 'cancellation refunded physical credit'); }
        if (op === 'exit') { exitEdges++; assert.equal(after, physical - 1, 'physical exit did not refund exactly one credit'); }
        if (op === 'admit') assert.equal(after, physical + 1, 'admission did not consume one credit');
        transitions++; pending.push(t);
      }
    }
  }
  return {states: seen.size, transitions, cancelEdges, exitEdges, blockedAtCapacity};
};
const choose = (n, k) => { let x = 1; for (let i = 1; i <= k; i++) x = x * (n-i+1)/i; return x; };
let states = 0, transitions = 0, configurations = 0;
for (let n = 1; n <= 6; n++) for (let cap = 0; cap <= n; cap++) {
  const r = explore(n, cap);
  const expected = Array.from({length: cap+1}, (_, k) => choose(n,k)*2**k).reduce((a,b)=>a+b,0);
  assert.equal(r.states, expected, 'independent combinatorial state count');
  if (cap > 0) assert.ok(r.cancelEdges > 0 && r.exitEdges > 0);
  if (cap < n) assert.ok(r.blockedAtCapacity > 0);
  states += r.states; transitions += r.transitions; configurations++;
}
assert.deepEqual(explore(3,2), {states:19, transitions:60, cancelEdges:15, exitEdges:30, blockedAtCapacity:12});
assert.throws(()=>explore(3,2,'logical-credit'), /physical capacity exceeded/);
assert.throws(()=>explore(3,2,'early-refund'), /cancellation refunded physical credit/);
console.log(JSON.stringify({configurations, states, transitions, mutationsDetected:2, scope:'finite reference model only'}));
