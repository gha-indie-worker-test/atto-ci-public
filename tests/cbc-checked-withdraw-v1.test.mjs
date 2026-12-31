import test from 'node:test';
import assert from 'node:assert/strict';

// Source-free oracle, not a compiler, guest, or independent proof checker.
const max64 = (1n << 63n) - 1n;
function withdraw(b, a, max = max64) {
  if (typeof b !== 'bigint' || typeof a !== 'bigint') return { status: 'REJECT_TYPE' };
  if (b < 0n || a < 0n || b > max || a > max) return { status: 'REJECT_RANGE' };
  if (a > b) return { status: 'REJECT_PRE' };
  return { status: 'OK', value: b - a };
}

test('exhaustive signed i8 abstraction: 65,536 pairs', () => {
  const counts = { OK: 0, REJECT_RANGE: 0, REJECT_PRE: 0 };
  for (let b = -128n; b <= 127n; b++) {
    for (let a = -128n; a <= 127n; a++) {
      const outcome = withdraw(b, a, 127n);
      counts[outcome.status]++;
      const valid = b >= 0n && a >= 0n && a <= b;
      assert.equal(outcome.status === 'OK', valid);
      if (valid) {
        assert.ok(outcome.value >= 0n && outcome.value <= 127n);
        assert.equal(outcome.value + a, b);
      } else assert.equal('value' in outcome, false);
    }
  }
  assert.deepEqual(counts, { OK: 8256, REJECT_RANGE: 49152, REJECT_PRE: 8128 });
});

test('signed i64 edges and type admission', () => {
  assert.deepEqual(withdraw(max64, 0n), { status: 'OK', value: max64 });
  assert.deepEqual(withdraw(max64, max64), { status: 'OK', value: 0n });
  assert.deepEqual(withdraw(0n, 0n), { status: 'OK', value: 0n });
  assert.deepEqual(withdraw(0n, 1n), { status: 'REJECT_PRE' });
  for (const x of [-1n, -(1n << 63n), max64 + 1n]) {
    assert.deepEqual(withdraw(x, 0n), { status: 'REJECT_RANGE' });
    assert.deepEqual(withdraw(0n, x), { status: 'REJECT_RANGE' });
  }
  assert.deepEqual(withdraw(10, 1n), { status: 'REJECT_TYPE' });
  assert.deepEqual(withdraw(10n, '1'), { status: 'REJECT_TYPE' });
});

test('defective implementations fail unchanged postcondition', () => {
  const satisfies = (b, a, r) => r >= 0n && r <= max64 && r + a === b;
  assert.equal(satisfies(10n, 3n, 13n), false); // add instead of subtract
  assert.equal(satisfies(10n, 3n, 0n), false); // constant zero
  assert.equal(satisfies(10n, 3n, -7n), false); // reverse operands
  assert.equal(satisfies(10n, 3n, 7n), true);
});
