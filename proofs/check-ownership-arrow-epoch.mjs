import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const manifest = {
  "ownership-arrow-epoch-induction.smt2": [
    [
      "initial_shape_and_ledger",
      "shape_inductive",
      "ledger_inductive",
      "stale_or_duplicate_noop",
      "cancel_preserves_destination",
      "close_absorbs",
      "new_generation_strictly_increases",
      "close_retires_every_created_identity"
    ],
    [
      "large_generation_reachable_shape",
      "commit_reachable",
      "cancel_reachable",
      "mutant_stale_callback",
      "mutant_lost_retirement",
      "mutant_double_retirement",
      "mutant_reused_epoch"
    ]
  ],
  "ownership-arrow-epoch-u64.smt2": [
    [
      "shape_inductive",
      "epoch_monotone",
      "issued_ticket_fresh",
      "exhaustion_noop",
      "stale_finish_noop",
      "closed_absorbs",
      "finish_consumes_ticket"
    ],
    [
      "last_ticket_reachable",
      "finish_at_max_reachable",
      "exhaustion_reachable",
      "mutant_wrap_aba",
      "mutant_stale_accept",
      "mutant_duplicate_finish"
    ]
  ]
};
export function verifyReceipt(result,expected) {
  if (result.error) throw result.error;
  assert.equal(result.status,0);
  assert.equal(result.signal,null);
  assert.equal(result.stderr,'');
  assert.equal(result.stdout,expected);
}
export function expectedReceipt(name) {
  const [unsat,sat]=manifest[name];
  return [...unsat.flatMap(x=>[x+' UNSAT','unsat']),...sat.flatMap(x=>[x+' SAT','sat'])].join('\n')+'\n';
}
if (process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  let count=0;
  for (const [name,groups] of Object.entries(manifest)) {
    const path=fileURLToPath(new URL(name,import.meta.url));
    verifyReceipt(spawnSync('z3',['-smt2',path],{encoding:'utf8',timeout:30000,maxBuffer:1048576}),expectedReceipt(name));
    count+=groups[0].length+groups[1].length;
  }
  console.log('ABSTRACT_OWNERSHIP_EPOCH_SOLVER_OUTCOMES='+count);
}
