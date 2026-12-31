import test from 'node:test';
import assert from 'node:assert/strict';
import {verifySourcePins,verifyProcess,verifyTranscript} from './check.mjs';
const valid="composition_exact\nunsat\ncomposition_safe_domain\nunsat\ncomposition_domain_reachable\nsat\nmutant_reverse_composition\nsat\nevent_replay_exact\nunsat\nevent_replay_sum\nunsat\nmutant_final_only_overflow_guard\nsat\ncqrs_exact\nunsat\ncqrs_projection_safe\nunsat\nmutant_stale_projection\nsat\nproducer_consumer_exact\nunsat\nmutant_consumer_identity\nsat\nfold_initial_invariant\nunsat\nfold_invariant_preserved\nunsat\nfold_invariant_reachable\nsat\nfold_terminal_value\nunsat\nfold_rank_decreases\nunsat\nmutant_fold_skip_add\nsat\nunfold_exact\nunsat\nunfold_recurrence\nunsat\nunfold_base\nunsat\nunfold_bounded_arithmetic\nunsat\nretry_exact\nunsat\nretry_exhausted\nunsat\nretry_rank_decreases\nunsat\nmutant_retry_ignores_exhaustion\nsat\nbackpressure_exact\nunsat\nbackpressure_full_denied\nunsat\nbackpressure_admission_preserves_bound\nunsat\nmutant_backpressure_leq\nsat\n";
test('source models are bound to exact fixture bytes',verifySourcePins);
test('complete ordered proof outcomes accepted',()=>verifyTranscript(valid));
for(const [id,mutant] of [
 ['unknown',valid.replace('unsat','unknown')],
 ['missing',valid.split('\n').slice(2).join('\n')],
 ['extra',valid+'extra\nsat\n'],
 ['wrong',valid.replace('unsat','sat')],
 ['reordered',valid.split('\n').reverse().join('\n')]
])test('denies '+id+' solver transcript',()=>assert.throws(()=>verifyTranscript(mutant)));
test('solver process error, signal and diagnostic reject',()=>{
 for(const x of [{status:1,signal:null,stderr:''},{status:0,signal:'SIGTERM',stderr:''},{status:0,signal:null,stderr:'error'},{status:0,signal:null,stderr:'',error:new Error('missing')}])
  assert.throws(()=>verifyProcess({...x,stdout:valid}));
});
