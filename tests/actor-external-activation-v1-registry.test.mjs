import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const registry = JSON.parse(fs.readFileSync(new URL('../contracts/actor-external-activation-v1.json', import.meta.url), 'utf8'));
const EXPECTED_BACKENDS = ['java', 'rs', 'llvm', 'forge', 'wasm', 'wasmtime', 'net', 'cranelift', 'js', 'atto'];
const ALLOWED_STATUSES = ['PASSED', 'FAILED', 'EXPECTED_REJECT', 'UNSUPPORTED', 'NOT_EXECUTED'];

test('external activation registry is versioned and remains a proposal', () => {
  assert.equal(registry.contract, 'atto-actor-external-activation');
  assert.equal(registry.version, 1);
  assert.equal(registry.status, 'PROPOSED_NOT_RATIFIED');
  assert.equal(registry.normative_spec, 'https://github.com/atto-lang/atto-spec/pull/574');
  assert.equal(registry.shared_runtime_contract, 'https://github.com/atto-lang/atto-common-source/pull/284');
  assert.equal(registry.formal_reference, 'https://github.com/atto-lang/atto-formal-verification/pull/4');
  assert.equal(registry.compiled_guest_status, 'NOT_EXECUTED');
});

test('the registry separates suspension, wake hints, activation and message delivery', () => {
  assert.match(registry.distinctions.task_suspension, /process remains alive/i);
  assert.match(registry.distinctions.durable_suspension, /external component/i);
  assert.match(registry.distinctions.wake_hint, /never authoritative/i);
  assert.match(registry.distinctions.activation, /does not itself grant/i);
  assert.match(registry.distinctions.queue_delivery, /separate/i);
});

test('backend profiles are exact, unique and canonical', () => {
  assert.deepEqual(registry.backend_profiles, EXPECTED_BACKENDS);
  assert.equal(new Set(registry.backend_profiles).size, EXPECTED_BACKENDS.length);
});

test('AA01-AA16 are ordered, unique and include positive/negative controls', () => {
  assert.equal(registry.cases.length, 16);
  assert.deepEqual(registry.cases.map(c => c.id), Array.from({ length: 16 }, (_, i) => `AA${String(i + 1).padStart(2, '0')}`));
  assert.equal(new Set(registry.cases.map(c => c.id)).size, registry.cases.length);
  for (const c of registry.cases) {
    assert.ok(c.name && c.expected, `${c.id} requires a name and expected result`);
    assert.ok(c.positive_control, `${c.id} requires a positive control`);
    assert.ok(c.negative_control, `${c.id} requires a case-specific negative control`);
    assert.equal(c.result, 'NOT_EXECUTED', `${c.id} global result`);
    assert.deepEqual(Object.keys(c.backend_results ?? {}).sort(), [...EXPECTED_BACKENDS].sort(), `${c.id} backend map keys`);
    for (const backend of EXPECTED_BACKENDS) assert.equal(c.backend_results[backend], 'NOT_EXECUTED', `${backend}/${c.id} must remain unqualified`);
  }
});

test('evidence policy uses fail-closed statuses and denies host-to-guest promotion', () => {
  const p = registry.evidence_policy;
  assert.deepEqual(p.allowed_statuses, ALLOWED_STATUSES);
  assert.equal(p.initial_status, 'NOT_EXECUTED');
  assert.equal(p.zero_step_ci, 'NOT_EXECUTED');
  assert.equal(p.source_integrity_is_guest_evidence, false);
  assert.equal(p.host_model_is_guest_evidence, false);
  assert.equal(p.require_exact_source_commit_and_tree, true);
  assert.equal(p.require_compiler_binary_digest, true);
  assert.equal(p.require_runtime_and_provider_version, true);
  assert.equal(p.require_named_test_and_raw_execution_receipt, true);
  assert.equal(p.require_positive_and_negative_controls, true);
  assert.equal(p.require_real_activation_after_process_absence, true);
  assert.equal(p.require_queue_authority_recheck_after_wakeup, true);
  assert.equal(p.require_stale_epoch_rejection_at_ack_boundary, true);
  assert.equal(p.require_bounded_activation_under_hint_storm, true);
  assert.equal(p.require_all_required_cases_or_explicit_unsupported, true);
  assert.equal(p.require_atomic_inbox_and_activation_wake_commit, true);
  assert.equal(p.require_revision_fenced_wake_claim_and_ack, true);
  assert.equal(p.require_expired_claim_token_rejection, true);
  assert.equal(p.require_active_placement_wake_pull, true);
  assert.equal(p.require_partial_batch_hibernation_rearm, true);
});
