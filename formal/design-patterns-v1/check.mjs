// Independent reference-model proof gate. No machine-code refinement claim.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const pins={
  "function-composition": "0e1a4c10c4335b222a250e8029b8fab59de1a792",
  "event-sourcing": "3e85b4ee04ee899d2baacc6ddcc7004474b6b49a",
  "cqrs": "5a4e7abf7e95b450c6bf382ee7aa282c6fb89d57",
  "producer-consumer": "dead3e5565f7d3aa7a6d3596fd1c73044acd1814",
  "fold": "1216277056cd0e22cefae8df402d5e6b85d584f9",
  "unfold": "529c185f6e5453b73c8e1929f528ad3809d995a9",
  "retry": "941dad446e824232969bc7048581502b973454ab",
  "backpressure": "259fe469df9c935ca61f831df812f847741b6547"
};
const expected=[
  [
    "composition_exact",
    "unsat"
  ],
  [
    "composition_safe_domain",
    "unsat"
  ],
  [
    "composition_domain_reachable",
    "sat"
  ],
  [
    "mutant_reverse_composition",
    "sat"
  ],
  [
    "event_replay_exact",
    "unsat"
  ],
  [
    "event_replay_sum",
    "unsat"
  ],
  [
    "mutant_final_only_overflow_guard",
    "sat"
  ],
  [
    "cqrs_exact",
    "unsat"
  ],
  [
    "cqrs_projection_safe",
    "unsat"
  ],
  [
    "mutant_stale_projection",
    "sat"
  ],
  [
    "producer_consumer_exact",
    "unsat"
  ],
  [
    "mutant_consumer_identity",
    "sat"
  ],
  [
    "fold_initial_invariant",
    "unsat"
  ],
  [
    "fold_invariant_preserved",
    "unsat"
  ],
  [
    "fold_invariant_reachable",
    "sat"
  ],
  [
    "fold_terminal_value",
    "unsat"
  ],
  [
    "fold_rank_decreases",
    "unsat"
  ],
  [
    "mutant_fold_skip_add",
    "sat"
  ],
  [
    "unfold_exact",
    "unsat"
  ],
  [
    "unfold_recurrence",
    "unsat"
  ],
  [
    "unfold_base",
    "unsat"
  ],
  [
    "unfold_bounded_arithmetic",
    "unsat"
  ],
  [
    "retry_exact",
    "unsat"
  ],
  [
    "retry_exhausted",
    "unsat"
  ],
  [
    "retry_rank_decreases",
    "unsat"
  ],
  [
    "mutant_retry_ignores_exhaustion",
    "sat"
  ],
  [
    "backpressure_exact",
    "unsat"
  ],
  [
    "backpressure_full_denied",
    "unsat"
  ],
  [
    "backpressure_admission_preserves_bound",
    "unsat"
  ],
  [
    "mutant_backpressure_leq",
    "sat"
  ]
];
export function verifyTranscript(stdout){
  assert.deepEqual(stdout.trim().split(/\r?\n/),expected.flat(),'missing, wrong, extra or reordered solver outcome');
}
export function verifyProcess(result){
  if(result.error)throw result.error;
  assert.equal(result.status,0);
  assert.equal(result.signal,null);
  assert.equal(result.stderr.trim(),'');
  verifyTranscript(result.stdout);
}
export function verifySourcePins(){
  const manifest=JSON.parse(readFileSync(new URL('../../fixtures/design-pattern-guests-v1/manifest.json',import.meta.url)));
  for(const [id,pin] of Object.entries(pins)){
    const c=manifest.cases.find(x=>x.id===id);
    assert.equal(c.blob,pin);assert.equal(c.expected.value,'42');assert.equal(c.expected.stdout,'');
    const bytes=readFileSync(new URL('../../fixtures/design-pattern-guests-v1/'+id+'.atto',import.meta.url));
    const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
    assert.equal(actual,pin,'source model review required after source change');
  }
}
export function run(){
  verifySourcePins();
  const path=fileURLToPath(new URL('./patterns.smt2',import.meta.url));
  const solver=spawnSync('z3',['-smt2',path],{encoding:'utf8',timeout:90000,maxBuffer:1024*1024});
  verifyProcess(solver);
  console.log(solver.stdout.trim());
  console.log(JSON.stringify({schema:'atto.patterns.reference-proof.v1',scope:'HAND_TRANSLATED_MODEL_ONLY',source_pins:pins,obligations:expected.length,unsat:expected.filter(x=>x[1]==='unsat').length,sat:expected.filter(x=>x[1]==='sat').length,proof_sha256:createHash('sha256').update(readFileSync(path)).digest('hex'),backend_qualification:'NOT_PROVEN'}));
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])run();
