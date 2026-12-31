import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const contract = JSON.parse(fs.readFileSync(new URL('../contracts/runtime-deadlock-obligations-v1.json', import.meta.url), 'utf8'));
const cooperative = JSON.parse(fs.readFileSync(new URL('../contracts/cooperative-deadlock-v1.json', import.meta.url), 'utf8'));
const EXPECTED_BACKENDS = ['java', 'llvm', 'forge', 'cranelift', 'net', 'wasm', 'rs', 'js'];
const EXPECTED_IDS = Array.from({ length: 29 }, (_, i) => `R${i + 1}`);
const ALLOWED_KINDS = new Set(['runtime', 'compile', 'compile_and_runtime', 'tooling', 'model']);

test('runtime deadlock obligations contract is target-only and anchored to the spec', () => {
  assert.equal(contract.schema, 'atto.conformance.runtime-deadlock-obligations.v1');
  assert.equal(contract.version, 2);
  assert.equal(contract.status, 'TARGET_GUEST_NOT_EXECUTED');
  assert.match(contract.authority, /atto-spec\/blob\/main\/language\/runtime-deadlock-obligations-v1\.md$/);
  assert.equal(contract.extends, 'contracts/cooperative-deadlock-v1.json');
  assert.equal(cooperative.status, 'TARGET_GUEST_NOT_EXECUTED');
  assert.equal(contract.evidence_policy.host_only_model_promotes_backend, false);
  assert.equal(contract.evidence_policy.zero_step_ci_run_is_not_executed, true);
  assert.deepEqual(contract.evidence_policy.runtime_detection_probes_require_two_carriers, ['R1', 'R2', 'R14', 'R15', 'R26', 'R29']);
});

test('backend list is exact and unique', () => {
  assert.deepEqual(contract.backends, EXPECTED_BACKENDS);
  assert.equal(new Set(contract.backends).size, EXPECTED_BACKENDS.length);
});

test('all 29 obligations are ordered, unique, non-empty and NOT_EXECUTED on every backend', () => {
  assert.deepEqual(contract.obligations.map((o) => o.id), EXPECTED_IDS);
  assert.equal(new Set(contract.obligations.map((o) => o.id)).size, EXPECTED_IDS.length);
  for (const o of contract.obligations) {
    assert.ok(o.title.length > 0, `${o.id} title`);
    assert.ok(ALLOWED_KINDS.has(o.kind), `${o.id} kind ${o.kind}`);
    assert.ok(Array.isArray(o.positive) && o.positive.length >= 1, `${o.id} positive probes`);
    assert.ok(Array.isArray(o.negative) && o.negative.length >= 1, `${o.id} negative probes`);
    assert.deepEqual(Object.keys(o.backend_results).sort(), [...EXPECTED_BACKENDS].sort(), o.id);
    for (const backend of EXPECTED_BACKENDS) {
      assert.equal(o.backend_results[backend], 'NOT_EXECUTED', `${backend}/${o.id} must start NOT_EXECUTED`);
    }
  }
});

test('all 29 obligations are present, including the six carrier, lifecycle, wakeup, resource, livelock and teardown closure obligations', () => {
  const ids = new Set(contract.obligations.map((o) => o.id));
  for (const id of ['R3', 'R4', 'R9', 'R10', 'R15', 'R16', 'R17', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24', 'R25', 'R26', 'R27', 'R28', 'R29']) {
    assert.ok(ids.has(id), id);
  }
});
