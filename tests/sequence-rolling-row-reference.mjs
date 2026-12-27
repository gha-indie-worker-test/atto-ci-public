import assert from 'node:assert/strict';
// Independent length-vector search, not the suffix DP recurrence.
function oracle(subject, pattern) {
  const rests = pattern.filter(x => x === '*').length;
  const fixed = pattern.length - rests;
  if (fixed > subject.length) return false;
  const lengths = Array(rests).fill(0);
  function check(slot, left) {
    if (slot < rests) {
      for (let n = 0; n <= left; n++) {
        lengths[slot] = n;
        if (check(slot + 1, left - n)) return true;
      }
      return false;
    }
    if (left !== 0) return false;
    let j = 0, r = 0;
    for (const atom of pattern) {
      if (atom === '*') j += lengths[r++];
      else if (subject[j++] !== atom) return false;
    }
    return j === subject.length;
  }
  return check(0, subject.length - fixed);
}
// Two disjoint buffers. Fill right to left, including terminal column;
// swap after each complete row. No witness or guard execution is modeled.
function rolling(subject, pattern, mutant = '') {
  const n = subject.length;
  let next = new Uint8Array(n + 1), current = new Uint8Array(n + 1);
  next[n] = 1;
  if (mutant === 'prefix') next.fill(1);
  let cells = n + 1;
  for (let i = pattern.length - 1; i >= 0; i--) {
    const atom = pattern[i];
    for (let k = 0; k <= n; k++) {
      const j = mutant === 'forward' ? k : n - k;
      if (mutant === 'stale-end' && j === n) continue;
      current[j] = atom === '*'
        ? Number(Boolean(next[j] || (j < n && (mutant === 'wrong-row' ? next[j+1] : current[j+1]))))
        : Number(j < n && (mutant === 'ignore-predicate' || subject[j] === atom) && Boolean(next[j+1]));
      cells++;
    }
    [next,current] = [current,next];
  }
  if (!mutant) assert.equal(cells, (pattern.length + 1) * (n + 1));
  return Boolean(next[0]);
}
function* words(alphabet, max, prefix = []) {
  yield prefix;
  if (prefix.length < max) for (const symbol of alphabet)
    yield* words(alphabet, max, [...prefix,symbol]);
}
const patterns = [...words([0,1,'*'],5)].filter(p=>!p.some((x,i)=>x==='*'&&p[i+1]==='*'));
const mutants = ['prefix','forward','stale-end','wrong-row','ignore-predicate'];
const differences = Object.fromEntries(mutants.map(m=>[m,0]));
let count=0, accepted=0;
for (const subject of words([0,1],5)) for (const pattern of patterns) {
  const expected=oracle(subject,pattern);
  assert.equal(rolling(subject,pattern),expected,JSON.stringify({subject,pattern}));
  count++; accepted+=Number(expected);
  for (const m of mutants) differences[m]+=Number(rolling(subject,pattern,m)!==expected);
}
assert.ok(Object.values(differences).every(n=>n>0));
console.log(JSON.stringify({count,accepted,differences}));
