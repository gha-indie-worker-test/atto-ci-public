// Explicit host-only proof gate; no compiler or guest certification.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const seven = Array(7).fill('unsat');
const proofs = [
  ['bounded-positive-quotient-step-invariants-v1.smt2', '17412af95ac98a353793aeb52a9fde03dfe4d859', seven],
  ['bounded-positive-quotient-loop-bounds-v1.smt2', '3c7234891e867e72c9da9deca0b03a5d3c66f6c7', seven],
  ['bounded-positive-quotient-composition-v1.smt2', 'cc03659f1006e8fd5856312682dfdda9077c629d', ['sat','unsat','unsat','unsat','sat','unsat','unsat']],
  ['bounded-positive-quotient-quic-varint-v1.smt2', 'c936ce08df7081252321358626d2ca14d507e13e', [1,2,4,8].flatMap(w => ['sat', ...Array(w+1).fill('unsat')])],
];
let checked = 0;
for (const [file, expectedBlob, expected] of proofs) {
  const path = fileURLToPath(new URL(file, import.meta.url));
  const bytes = readFileSync(path);
  const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  assert.equal(blob, expectedBlob, `${file}: proof bytes drifted`);
  // Feed the verified bytes, not a second read of a mutable path.
  const result = spawnSync('z3', ['-in'], {
    input: bytes, encoding: 'utf8', timeout: 45000, maxBuffer: 65536,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, `${file}: solver signal`);
  assert.equal(result.status, 0, `${file}: solver exit`);
  assert.equal(result.stderr, '', `${file}: solver diagnostic`);
  assert.equal(result.stdout.replaceAll('\r\n','\n'), expected.join('\n')+'\n', `${file}: wrong solver transcript`);
  checked += expected.length;
  console.log(`${file}: ${expected.length} expected solver results`);
}
assert.equal(checked, 44);
console.log('PASS: 38 UNSAT obligations and 6 SAT controls; mathematical model only');
