import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const path = new URL('../contracts/event-sourced-actors-v1.json', import.meta.url);
const registry = JSON.parse(fs.readFileSync(path, 'utf8'));
const EXPECTED_BACKENDS = ['java', 'rs', 'llvm', 'forge', 'wasm', 'wasmtime', 'net', 'cranelift', 'js', 'atto'];
const ALLOWED_STATUSES = ['PASSED', 'FAILED', 'EXPECTED_REJECT', 'UNSUPPORTED', 'NOT_EXECUTED'];

test('event-sourced actor registry is versioned and explicitly proposed', () => {
  assert.equal(registry.contract, 'atto-event-sourced-actors');
  assert.equal(registry.version, 1);
  assert.equal(registry.status, 'PROPOSED_NOT_RATIFIED');
  assert.equal(registry.normative_spec, 'https://github.com/atto-lang/atto-spec/pull/578');
  assert.equal(registry.host_reference_status, 'NOT_EXECUTED');
  assert.equal(registry.compiled_guest_status, 'NOT_EXECUTED');
});

test('registry distinguishes snapshots, state changefeeds and domain events', () => {
  assert.match(registry.distinction.snapshot_persistence, /not an event journal/i);
  assert.match(registry.distinction.state_changefeed, /not necessarily a domain-event history/i);
  assert.match(registry.distinction.event_sourcing, /ordered domain events/i);
  assert.equal(registry.evidence_policy.snapshot_changefeed_is_not_event_sourcing, true);
  assert.equal(registry.evidence_policy.event_sourcing_requires_append_only_domain_events, true);
});

test('backend profile list is exact, unique and canonical', () => {
  assert.deepEqual(registry.backend_profiles, EXPECTED_BACKENDS);
  assert.equal(new Set(registry.backend_profiles).size, EXPECTED_BACKENDS.length);
});

test('all required ES01-ES24 cases are unique, ordered and fully specified', () => {
  assert.equal(registry.cases.length, 24);
  assert.deepEqual(
    registry.cases.map(c => c.id),
    Array.from({ length: 24 }, (_, i) => `ES${String(i + 1).padStart(2, '0')}`)
  );
  assert.equal(new Set(registry.cases.map(c => c.id)).size, registry.cases.length);
  for (const c of registry.cases) {
    assert.ok(c.name && c.expected, `${c.id} requires name and expected result`);
    assert.ok(c.positive_control, `${c.id} requires a positive control`);
    assert.ok(c.negative_control, `${c.id} requires a negative control`);
    assert.notEqual(
      c.negative_control,
      'Mutate or forge the relevant identity, version, sequence, epoch, cursor or effect boundary and assert fail-closed behavior.',
      `${c.id} must state a case-specific negative control`
    );
    assert.equal(c.result, 'NOT_EXECUTED', `${c.id} global result`);
  }
});

test('backend result maps have exact keys and valid, non-promoted initial values', () => {
  const allowed = new Set(ALLOWED_STATUSES);
  for (const c of registry.cases) {
    assert.deepEqual(Object.keys(c.backend_results).sort(), [...EXPECTED_BACKENDS].sort(), c.id);
    for (const backend of EXPECTED_BACKENDS) {
      const status = c.backend_results[backend];
      assert.ok(allowed.has(status), `${backend}/${c.id} has unknown status ${status}`);
      assert.equal(status, 'NOT_EXECUTED', `${backend}/${c.id} is not initially qualified`);
    }
  }
});

test('evidence policy prevents unsupported promotion and conflation', () => {
  const policy = registry.evidence_policy;
  assert.deepEqual(policy.allowed_statuses, ALLOWED_STATUSES);
  assert.equal(policy.initial_status, 'NOT_EXECUTED');
  assert.equal(policy.zero_step_ci, 'NOT_EXECUTED');
  assert.equal(policy.host_model_is_guest_evidence, false);
  assert.equal(policy.source_integrity_is_guest_evidence, false);
  assert.equal(policy.require_exact_source_commit_and_tree, true);
  assert.equal(policy.require_compiler_binary_digest, true);
  assert.equal(policy.require_runtime_and_provider_version, true);
  assert.equal(policy.require_named_test_and_raw_execution_receipt, true);
  assert.equal(policy.require_positive_and_negative_controls, true);
  assert.equal(policy.require_per_stream_digest_chain, true);
  assert.equal(policy.rollback_detection_requires_independent_head_anchor, true);
  assert.equal(policy.failover_retry_requires_current_owner_receipt_resolution, true);
  assert.equal(policy.stale_activation_cannot_read_receipts_by_old_epoch, true);
});
