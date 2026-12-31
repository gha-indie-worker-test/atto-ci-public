// Sequentially consistent bounded CAS model; not a weak-memory or progress proof.
const start = {word: 'L11', owner: '', reader: '', recycler: '', claims: 0, completed: 0};
const actions = ['owner', 'reader', 'recycler'];
function step(s, actor, fault = '') {
  const n = {...s};
  if (actor === 'complete') {
    if (s.word === 'D') { n.word = 'E'; n.completed++; }
    return n;
  }
  if (s[actor] === 'done') return n;
  if (!s[actor]) { n[actor] = s.word; return n; }
  const snap = s[actor];
  if (snap !== s.word && fault !== 'blind_cas') { n[actor] = ''; return n; }
  if (actor === 'recycler') {
    if (snap === 'E' || (fault === 'early_reuse' && snap === 'D')) {
      n.word = 'N'; n[actor] = 'done';
    } else n[actor] = '';
    return n;
  }
  const idx = actor === 'owner' ? 1 : 2;
  if (snap[0] !== 'L' || snap[idx] !== '1') { n[actor] = 'done'; return n; }
  const next = snap.slice(0,idx) + '0' + snap.slice(idx+1);
  n[actor] = 'done';
  if (next === 'L00') {
    n.claims++;
    n.word = fault === 'publish_before_destructor' ? 'E' : 'D';
  } else n.word = next;
  return n;
}
function valid(s) {
  if (s.claims > 1 || s.completed > s.claims) return false;
  if (s.word === 'D') return s.claims === 1 && s.completed === 0 && s.owner === 'done' && s.reader === 'done';
  if (s.word === 'E' || s.word === 'N') return s.claims === 1 && s.completed === 1 && s.owner === 'done' && s.reader === 'done';
  return s.claims === 0 && s.completed === 0 && s.word[0] === 'L' &&
    (s.word[1] === '0') === (s.owner === 'done') && (s.word[2] === '0') === (s.reader === 'done');
}
function explore(fault = '') {
  const queue = [start], seen = new Set([JSON.stringify(start)]);
  let edges = 0, recycled = false;
  for (let i = 0; i < queue.length; i++) for (const actor of [...actions, 'complete']) {
    const n = step(queue[i], actor, fault); edges++;
    if (!valid(n)) return {violation: true, actor, before: queue[i], after: n};
    recycled ||= n.word === 'N';
    const key = JSON.stringify(n);
    if (!seen.has(key)) { seen.add(key); queue.push(n); }
  }
  return {violation: false, states: queue.length, edges, recycled};
}
const normal = explore();
if (normal.violation || !normal.recycled) throw Error('safe model failed');
const faults = ['blind_cas', 'early_reuse', 'publish_before_destructor'].map(fault => ({fault, ...explore(fault)}));
if (faults.some(f => !f.violation)) throw Error('mutation survived');
console.log(JSON.stringify({normal, faults}, null, 2));
