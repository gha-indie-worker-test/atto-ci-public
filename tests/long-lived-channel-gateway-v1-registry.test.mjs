import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const contract=JSON.parse(fs.readFileSync(new URL('../contracts/long-lived-channel-gateway-v1.json',import.meta.url),'utf8'));
const BACKENDS=['java','llvm','forge','wasm','wasmtime','net','cranelift','rs','js','atto'];
const STATUSES=['PASSED','FAILED','EXPECTED_REJECT','UNSUPPORTED','NOT_EXECUTED'];

test('gateway contract is versioned and remains a proposal',()=>{
 assert.equal(contract.contract,'atto-long-lived-channel-gateway');
 assert.equal(contract.version,1);
 assert.equal(contract.status,'PROPOSED_NOT_RATIFIED');
 assert.equal(contract.normative_spec,'https://github.com/atto-lang/atto-spec/pull/586');
 assert.equal(contract.shared_contract,'https://github.com/atto-lang/atto-common-source/pull/287');
 assert.equal(contract.evidence_policy.initial_status,'NOT_EXECUTED');
 assert.equal(contract.evidence_policy.zero_step_ci,'NOT_EXECUTED');
});
test('the architecture separates listener, session, channel and worker lifetimes',()=>{
 assert.match(contract.distinctions.listener_service,/continuously running/i);
 assert.match(contract.distinctions.connection_session,/one physical connection owner/i);
 assert.match(contract.distinctions.channel_actor,/many sessions/i);
 assert.match(contract.distinctions.worker_invocation,/ephemeral bounded computation/i);
 assert.match(contract.distinctions.queue_acceptance,/not worker completion/i);
 assert.match(contract.distinctions.reply_delivery,/connection epoch/i);
});
test('backend list is canonical and unique',()=>{
 assert.deepEqual(contract.backend_profiles,BACKENDS);
 assert.equal(new Set(contract.backend_profiles).size,BACKENDS.length);
});
test('GW01-GW27 cases are ordered, complete, and fail closed',()=>{
 assert.equal(contract.cases.length,27);
 assert.deepEqual(contract.cases.map(c=>c.id),Array.from({length:27},(_,i)=>'GW'+String(i+1).padStart(2,'0')));
 assert.equal(new Set(contract.cases.map(c=>c.id)).size,27);
 for(const c of contract.cases){
  assert.ok(c.name&&c.expected&&c.positive_control&&c.negative_control,c.id+' complete scenario');
  assert.equal(c.result,'NOT_EXECUTED',c.id+' global status');
  assert.deepEqual(Object.keys(c.backend_results).sort(),[...BACKENDS].sort(),c.id+' backend map');
  for(const b of BACKENDS) assert.equal(c.backend_results[b],'NOT_EXECUTED',b+'/'+c.id);
 }
});
test('evidence policy blocks host-to-guest and zero-step promotion',()=>{
 const p=contract.evidence_policy;
 assert.deepEqual(p.statuses,STATUSES);
 assert.equal(p.host_socket_tests_are_guest_evidence,false);
 assert.equal(p.source_integrity_is_guest_evidence,false);
 assert.equal(p.model_is_provider_execution_evidence,false);
 assert.deepEqual(contract.queue_dispatch_modes,['provider_managed_event_source_or_push','atto_resident_pull_dispatcher']);
 assert.equal(contract.queue_dispatch_minimums.provider_managed_event_source_or_push,0);
 assert.equal(contract.queue_dispatch_minimums.atto_resident_pull_dispatcher,1);
 assert.equal(p.require_resident_puller_has_live_minimum_capacity,true);
 assert.equal(p.require_source_queue_ack_after_durable_worker_handoff,true);
 assert.equal(p.require_bounded_visibility_or_ack_deadline_renewal,true);
 assert.equal(p.require_no_unintended_dual_consumption,true);
 for(const k of ['require_exact_source_commit_tree_and_fixture_blobs','require_compiler_binary_digest','require_runtime_and_provider_version','require_real_transport_accept_and_full_duplex','require_real_worker_dispatch_and_result_correlation','require_actual_reconnect_after_disconnect','require_slow_consumer_backpressure','require_tenant_isolation_positive_and_negative','require_provider_limit_specific_tests','require_explicit_unsupported_profile_for_no_listener'])
  assert.equal(p[k],true,k);
});
