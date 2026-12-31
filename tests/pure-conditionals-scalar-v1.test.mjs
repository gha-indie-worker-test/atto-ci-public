import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const corpus = JSON.parse(readFileSync(new URL('../conformance/pure-conditionals-scalar-v1.json', import.meta.url)));
const checked = n => BigInt.asIntN(64, n) === n ? Number(n) : 'checked_overflow';
const addMax = x => checked(9223372036854775807n + BigInt(x));
const oracle = {
  elif_tail: x => x <= 0 ? 0 : x <= 10 ? x : x+x+1,
  elif_square: x => x === 0 ? 42 : Math.abs(x) >= 10 ? 7 : 3,
  nested: x => x <= 0 ? 6 : x <= 2 ? 7 : 8,
  join_continuation: x => x*x + x + (x>0 ? 2 : -2)*(x+1) + 3,
  discarded_overflow: x => x === 0 ? 42 : typeof addMax(x) === 'number' ? 7 : 'checked_overflow',
  skipped_predicate: x => x === 1 ? 42 : typeof addMax(x) === 'number' ? Number(addMax(x)>0) : 'checked_overflow',
  local_scope: x => x + (x>0 ? 1 : -1),
  dead_overflow: () => 42,
  ternary: x => Number(x<=0)+1,
  sequence: x => x <= 0 ? 5 : 3,
  unless: x => x <= 0 ? 8 : x <= 2 ? 7 : 9,
  ifnot: x => x === 1 ? 11 : 10
};
test('396 scalar expectations with independent checked arithmetic oracle', () => {
  assert.equal(corpus.status, 'TARGET');
  assert.deepEqual(corpus.inputs, Array.from({length:33}, (_,i)=>i-12));
  assert.deepEqual(corpus.cases.map(c=>c.id), Object.keys(oracle));
  for (const c of corpus.cases) {
    assert.match(c.source, /^pub fnc main\(int x\): int/);
    assert.deepEqual(c.expected, corpus.inputs.map(oracle[c.id]), c.id);
  }
});
