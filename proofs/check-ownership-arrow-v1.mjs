// Source-free proof receipt validator; no production compiler qualification.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const unsat = ['copy_preserves_source','move_consumes_source','commit_installs_rhs',
  'failed_rhs_preserves_destination','rejected_transfer_unchanged',
  'no_owned_duplicate_after_commit','retire_only_live_owned_destination',
  'bad_authority_never_commits'];
const sat = ['copy_success_reachable','owned_replacement_reachable',
  'failed_rhs_reachable','mutant_eager_write_on_failure','mutant_move_keeps_source',
  'mutant_retire_on_failure'];
const expected = [...unsat.flatMap(n=>[n+' UNSAT','unsat']),
  ...sat.flatMap(n=>[n+' SAT','sat'])];
export function verify(result) {
  if (result.error) throw result.error;
  assert.equal(result.signal,null);
  assert.equal(result.status,0);
  assert.equal(result.stderr.trim(),'');
  assert.deepEqual(result.stdout.trim().split(/\r?\n/),expected);
}
if (process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  const path=process.argv[2] ?? fileURLToPath(new URL('./ownership-arrow-v1.smt2',import.meta.url));
  verify(spawnSync('z3',['-smt2',path],{encoding:'utf8',timeout:30000,maxBuffer:1048576}));
  console.log('14/14 ownership-arrow reference solver outcomes verified');
}
