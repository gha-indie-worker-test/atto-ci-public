import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const registry = JSON.parse(readFileSync(new URL('../contracts/cbc-agent-native-v1.json', import.meta.url), 'utf8'));
test('all twenty initiatives have uniquely identified paired target controls', () => {
  assert.equal(registry.schema_version, 1);
  assert.equal(registry.status, 'PROPOSED');
  assert.equal(registry.cases.length, 40);
  assert.equal(new Set(registry.cases.map(c => c.id)).size, 40);
  for (let n = 1; n <= 20; n++) {
    const id = 'CBC' + String(n).padStart(2, '0');
    const cases = registry.cases.filter(c => c.initiative === id);
    assert.deepEqual(cases.map(c => c.control).sort(), ['negative','positive']);
    for (const c of cases) {
      assert.equal(c.id, id + (c.control === 'positive' ? '-P' : '-N'));
      assert.ok(c.intent.trim().length > 0);
      assert.equal(c.status, 'NOT_EXECUTED');
    }
    assert.notEqual(cases[0].intent, cases[1].intent);
  }
});
test('target registry does not claim guest or proof evidence', () => {
  assert.equal(Object.keys(registry.profiles).length, 11);
  for (const status of Object.values(registry.profiles)) assert.equal(status, 'NOT_EXECUTED');
  for (const field of ['source_blob_sha','compiler_head_sha','compiler_tree_sha','run_url','executed_material_steps','target_profile','artifact_digest','semantic_outcome']) assert.ok(registry.evidence_required.includes(field));
  for (const field of ['obligation_digest','assumptions_digest','arithmetic_theory','checker_version','proof_or_counterexample_digest']) assert.ok(registry.proof_evidence_required.includes(field));
});
