import assert from 'node:assert/strict';
// Serialized host accounting reference, not an authorization broker or I/O runtime.
// A ticket is an abstract host-owned record. Retirement is a trusted event.
const initial = () => ({ phase: ['open', 'open'], records: [0, 0, 0, 0], charged: [0, 0], host: 0 });
// 0 unused, 1 pending, 2 cancelled-but-outstanding, 3 settled (terminal).
const owner = [0, 0, 1, 1];
const actions = [0, 1].map(i => ({op: 'close', i})).concat(
  owner.flatMap((i, ticket) => ['reserve', 'cancel', 'retire'].map(op => ({op, i, ticket}))));
function transition(s, a) {
  const n = structuredClone(s);
  const {op, i, ticket} = a;
  if (op === 'close') {
    if (s.phase[i] !== 'open') return null;
    n.phase[i] = 'closed';
    for (let j = 0; j < owner.length; ++j)
      if (owner[j] === i && n.records[j] === 1) n.records[j] = 2;
    return n;
  }
  const r = s.records[ticket];
  if (op === 'reserve') {
    if (s.phase[i] !== 'open' || r !== 0 || s.charged[i] >= 2 || s.host >= 3) return null;
    n.records[ticket] = 1;
    ++n.charged[i]; ++n.host;
  } else if (op === 'cancel') {
    if (r !== 1) return null;
    n.records[ticket] = 2;
  } else if (op === 'retire') {
    if (r !== 1 && r !== 2) return null;
    n.records[ticket] = 3;
    --n.charged[i]; --n.host;
  } else throw Error('unknown event');
  return n;
}
function invariant(s) {
  const live = s.records.map(r => Number(r === 1 || r === 2));
  for (const i of [0, 1]) {
    assert.equal(s.charged[i], live.reduce((acc, n, j) => acc + (owner[j] === i ? n : 0), 0));
    assert(s.charged[i] >= 0 && s.charged[i] <= 2);
    if (s.phase[i] === 'closed') assert(!s.records.some((r,j) => owner[j] === i && r === 1));
  }
  assert.equal(s.host, live.reduce((a,b) => a+b, 0));
  assert(s.host >= 0 && s.host <= 3);
}
const queue = [initial()], seen = new Set([JSON.stringify(queue[0])]);
let edges = 0, accepted = 0, retirements = 0;
for (const s of queue) {
  invariant(s);
  for (const a of actions) {
    const before = JSON.stringify(s), n = transition(s,a);
    ++edges; assert.equal(JSON.stringify(s),before);
    if (n === null) continue;
    ++accepted; invariant(n);
    assert.equal(n.charged[1-a.i],s.charged[1-a.i]);
    for (let j=0;j<owner.length;++j) if (s.records[j]===3) assert.equal(n.records[j],3);
    if (a.op === 'cancel' || a.op === 'close') assert.equal(n.host,s.host);
    if (a.op === 'retire') { ++retirements; assert.equal(n.host,s.host-1); }
    const key=JSON.stringify(n);
    if (!seen.has(key)) { seen.add(key); queue.push(n); }
  }
}
console.log(JSON.stringify({states:seen.size,edges,accepted,rejected:edges-accepted,retirements}));
