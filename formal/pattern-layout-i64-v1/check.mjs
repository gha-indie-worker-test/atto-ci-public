import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=new URL('./',import.meta.url);
const hash=b=>createHash('sha256').update(b).digest('hex');
const expected={"layout":["aos_bounds","soa_bounds","aosoa_bounds","aos_distinct","soa_distinct","aosoa_distinct","aosoa_write_preserves_other_cell","aosoa_write_read_same","padding_not_logical","byte_address_fits_i64","mutant_wrong_block_stride","mutant_padding_admission","mutant_unpadded_allocation"],"arith":["add_fault_equivalence","sub_fault_equivalence","neg_fault_equivalence","add_success_exact","sub_success_exact","neg_success_exact","mutant_wrapping_add","mutant_wrapping_sub","mutant_wrapping_neg"],"interval":["add_interval_contains","sub_interval_contains","add_endpoint_safety","sub_endpoint_safety","lt_true_refinement","lt_true_empty_impossible","lt_false_refinement","lt_false_empty_impossible","mutant_sub_same_endpoints","mutant_add_lower_only","mutant_sub_upper_only","mutant_false_strict"],"incremental-invalidation":["old_edge_propagation","new_edge_propagation","seed_inclusion","rank_zero_requires_seed","nonseed_has_real_marked_predecessor","nonseed_rank_strictly_decreases","two_node_cycle_not_self_supporting","mutant_ignore_removed_edge","mutant_ignore_added_edge","mutant_omit_seed","mutant_equal_rank_cycle"],"interval-join":["join_contains_left","join_contains_right","join_least_interval","join_in_i64","widen_contains_old","widen_contains_new","widen_bounds_valid","mutant_intersection_join","mutant_old_only_widen"]};
expected["checked-mul-constant"]=["mul_zero_never_faults","mul_neg_one_fault_equivalence","mul_two_fault_equivalence","mul_neg_two_fault_equivalence","mutant_mul_neg_one_wrap","mutant_mul_two_wrap","mutant_mul_neg_two_reuse_positive_bounds","mutant_mul_neg_two_inclusive_wrong_lower"];
expected["guarded-i32"]=["upper_safe","lower_reversed_safe","endpoint_negation_safe","reversed_upper_safe","compound_and_safe","compound_false_or_safe","alternative_hull_safe","rhs_and_safe","rhs_or_safe","reversed_endpoint_exclusion_safe","rhs_and_result","rhs_or_result","mutant_inclusive_upper","mutant_wrong_direction","mutant_interior_exclusion","mutant_unsafe_or","mutant_unsafe_false_and","mutant_unsafe_rhs_and","mutant_unsafe_rhs_or","mutant_min_negation","mutant_eager_rhs"];
expected["mixed-layout"]=["align8_monotone_padding","nested_leaf_bounds","nested_leaf_alignment","nested_distinct_leaves_disjoint","nested_compositional_leaf_bounds","nested_array_alignment","nested_rows_disjoint","nested_array_full_access_fits","soa_columns_disjoint","soa_padding_budget","soa_full_access_fits","soa_quota_boundary_accept","soa_quota_boundary_reject","mutant_unaligned_inner","mutant_unpadded_row_stride","mutant_packed_quota"];
expected["aggregate-publication"]=["exclusive_loan_no_tear","reader_before_writer_old","writer_before_reader_new","mutant_individual_scalar_atomicity","mutant_reader_releases_after_first","mutant_writer_releases_after_first","publication_after_full_initialization","mutant_publish_after_first_field"];
expected["multi-reader-publication"]=["first_reader_no_tear","second_reader_no_tear","overlapping_readers_same_generation","sequential_readers_monotonic","middle_generation_observed","witness_overlapping_readers_allowed","mutant_second_writer_not_excluded","mutant_reader_releases_before_second_load","mutant_readers_not_serialized_against_writes"];
expected["atomic-reuse-handoff"]=["publication_excludes_old","ack_excludes_next_generation","complete_handoff_exact_snapshot","complete_handoff_no_tear","witness_complete_atomic_handoff","mutant_relaxed_publication","mutant_relaxed_reader","mutant_wrong_publication_reads_from","mutant_reuse_without_ack_acquire","mutant_reuse_wrong_ack_reads_from"];
const fixtures={'array-of-structs':'148dfbda13884320dfb963a666e65863bfe0974e','struct-of-arrays':'7ca19a0c42eaca4fec5643e16697939efc0f66ed','array-of-struct-of-arrays':'fba5fd698c8b380b1fef82a1407fc81373941adb'};
for(const [id,sha] of Object.entries(fixtures)){
  const b=readFileSync(new URL('../../fixtures/design-pattern-guests-v1/'+id+'.atto',root));
  assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),sha,id);
}
const results=[];
const run=(args)=>spawnSync('z3',args,{encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
function check(p){assert.equal(p.error,undefined);assert.equal(p.signal,null);assert.equal(p.status,0,p.stderr);assert.equal(p.stderr,'');return p.stdout.trim();}
const version=check(run(['--version']));
for(const [name,labels] of Object.entries(expected)){
 const path=fileURLToPath(new URL(name+'.smt2',root));const b=readFileSync(path);
 const actual=check(run(['-smt2',path])).split(/\r?\n/);
 const oracle=labels.flatMap(x=>[x,(x.startsWith('mutant_')||x==='witness_overlapping_readers_allowed'||x==='witness_complete_atomic_handoff')?'sat':'unsat']);
 assert.deepEqual(actual,oracle,name+' exact solver result');
 results.push({model:name,sha256:hash(b),obligations:labels.map((label,i)=>({label,result:actual[i*2+1]}))});
}
console.log(JSON.stringify({schema:'atto.patterns.layout-i64-model-proof.v1',scope:'symbolic model only; no compiler refinement or GC certification',solver:version,fixture_blobs:fixtures,results},null,2));
