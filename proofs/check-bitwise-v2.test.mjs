import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyProcess, verifyTranscript } from './check-bitwise-v2.mjs';

// Independent fixed receipt: these must not be derived from the verifier.
const receipt = `guard_equivalence UNSAT
unsat
guard_preserves_count UNSAT
unsat
xor_equivalence UNSAT
unsat
arithmetic_sign_fill UNSAT
unsat
logical_zero_fill UNSAT
unsat
left_shift_round_trip_low_bits UNSAT
unsat
zero_shift_identity UNSAT
unsat
invalid_negative_reachable SAT
sat
invalid_positive_reachable SAT
sat
valid_boundary_63_reachable SAT
sat
mutant_mask_invalid_count SAT
sat
mutant_logical_for_arithmetic SAT
sat
mutant_or_for_xor SAT
sat
`;
const processResult = { status: 0, signal: null, stderr: '', stdout: receipt };
test('accepts exact complete receipt', () => verifyProcess(processResult));
for (const [name, output] of [
  ['incorrect counterexample', receipt.replace('\nunsat\n', '\nsat\n')],
  ['unknown', receipt.replace('\nsat\n', '\nunknown\n')],
  ['truncated', receipt.split('\n').slice(0, -3).join('\n')],
  ['extra', receipt + 'sat\n'],
  ['duplicate label', receipt.replace('guard_equivalence', 'guard_preserves_count')],
  ['empty', ''],
  ['missing query', receipt.replace('guard_equivalence UNSAT\nunsat\n', '')],
]) test(`rejects ${name}`, () => assert.throws(() => verifyTranscript(output)));
for (const [name, overrides] of [
  ['nonzero exit', { status: 1 }],
  ['signal', { signal: 'SIGTERM' }],
  ['stderr', { stderr: 'error' }],
  ['spawn error', { error: new Error('missing solver') }],
]) test(`rejects ${name}`, () => assert.throws(() => verifyProcess({ ...processResult, ...overrides })));
