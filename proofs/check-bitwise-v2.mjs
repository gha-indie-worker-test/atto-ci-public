// Exact outcome checker for the source-free bitwise-v2 SMT-LIB proof.
// Invoke with node proofs/check-bitwise-v2.mjs; requires Z3 CLI on PATH.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';

const expected = [
  ['guard_equivalence', 'unsat'],
  ['guard_preserves_count', 'unsat'],
  ['xor_equivalence', 'unsat'],
  ['arithmetic_sign_fill', 'unsat'],
  ['logical_zero_fill', 'unsat'],
  ['left_shift_round_trip_low_bits', 'unsat'],
  ['zero_shift_identity', 'unsat'],
  ['invalid_negative_reachable', 'sat'],
  ['invalid_positive_reachable', 'sat'],
  ['valid_boundary_63_reachable', 'sat'],
  ['mutant_mask_invalid_count', 'sat'],
  ['mutant_logical_for_arithmetic', 'sat'],
  ['mutant_or_for_xor', 'sat'],
];
const expectedLines = expected.flatMap(([name, result]) => [`${name} ${result.toUpperCase()}`, result]);
export function verifyTranscript(stdout) {
  assert.deepEqual(stdout.trim().split(/\r?\n/), expectedLines, 'missing, wrong, duplicate, reordered, or unexpected proof output');
}
export function verifyProcess(result) {
  if (result.error) throw result.error;
  assert.equal(result.signal, null, 'solver terminated by signal');
  assert.equal(result.status, 0, 'solver failed');
  assert.equal(result.stderr.trim(), '', 'unexpected solver diagnostics');
  verifyTranscript(result.stdout);
}
export function run() {
  const proof = fileURLToPath(new URL('./bitwise-v2.smt2', import.meta.url));
  verifyProcess(spawnSync('z3', ['-smt2', proof], { encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 }));
  console.log('13/13 bitwise-v2 reference proof outcomes verified; no backend qualification');
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) run();
