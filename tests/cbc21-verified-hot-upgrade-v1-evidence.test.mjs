import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = p => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const registry = load('../contracts/cbc21-verified-hot-upgrade-v1.json');
const evidence = load('../contracts/cbc21-verified-hot-upgrade-v1-evidence.json');
const ids = new Set(registry.cases.map(c => c.id));
const PROFILES = new Set(['java-jvm', 'java-native-aot', 'rust-native', 'llvm-native', 'dotnet']);
const RUN = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/;

test('evidence references registry cases and uses the evidence vocabulary only', () => {
  assert.equal(evidence.schema_version, 1);
  assert.deepEqual(evidence.status_vocabulary, ['TESTED', 'RUNTIME_ENFORCED', 'UNSUPPORTED', 'NOT_EXECUTED']);
  const seen = new Set();
  for (const e of evidence.entries) {
    assert.ok(ids.has(e.id), `${e.id} not in registry`);
    assert.ok(PROFILES.has(e.profile), `${e.id}: unknown profile ${e.profile}`);
    assert.ok(evidence.status_vocabulary.includes(e.status), `${e.id}: ${e.status}`);
    assert.ok(typeof e.notes === 'string' && e.notes.trim().length > 20, `${e.id}: notes required`);
    const key = `${e.id}/${e.profile}`;
    assert.ok(!seen.has(key), `duplicate ${key}`);
    seen.add(key);
  }
});

test('executed claims carry a non-zero-step run, exact source and named markers', () => {
  for (const e of evidence.entries.filter(x => x.status === 'TESTED' || x.status === 'RUNTIME_ENFORCED')) {
    assert.match(e.run_url, RUN, `${e.id}: run_url`);
    assert.ok(Number.isInteger(e.executed_material_steps) && e.executed_material_steps > 0, `${e.id}: zero-step jobs are not evidence`);
    assert.match(e.source_repo, /^atto-lang\/atto-source\.[a-z]+$/);
    assert.match(e.source_sha, /^[0-9a-f]{8,40}$/);
    assert.ok(Array.isArray(e.markers) && e.markers.length > 0 && e.markers.every(m => m.trim()), `${e.id}: markers`);
  }
});

test('exclusions are reasoned and make no execution claim', () => {
  for (const e of evidence.entries.filter(x => x.status === 'UNSUPPORTED' || x.status === 'NOT_EXECUTED')) {
    assert.equal(e.run_url, undefined, `${e.id}: exclusion must not cite a run as proof`);
    assert.equal(e.markers, undefined);
  }
});

test('partial coverage is stated, never silently promoted', () => {
  // HU08's reverse-migrator branch is not executed.
  const hu08 = evidence.entries.find(e => e.id === 'HU08' && e.profile === 'llvm-native');
  assert.match(hu08.notes, /NOT_EXECUTED/);
  // HU02 and HU03 are compile-time obligations: a runtime refusal alone never counts as TESTED.
  for (const e of evidence.entries.filter(x => x.id === 'HU02' || x.id === 'HU03')) {
    assert.equal(e.status === 'TESTED', e.admission === 'COMPILE_TIME', e.id + '/' + e.profile);
    if (e.status !== 'TESTED') { assert.match(e.notes, /compile-time .*NOT_EXECUTED/); continue; }
    const code = registry.cases.find(c => c.id === e.id).expected;
    assert.equal(e.diagnostic, code, e.id + ': compiler diagnostic');
    if (e.profile === 'llvm-native') assert.ok(e.markers.some(m => m.startsWith('ATTO_UPGRADE_CHECK_REFUSED ') && m.includes(code)));
    if (e.profile === 'rust-native') {
      // No live actor upgrade there: a compile-time refusal must not imply a runtime one.
      assert.equal(e.runtime_evidence.status, 'UNSUPPORTED');
      assert.equal(e.runtime_evidence.run_url, undefined);
      assert.ok(e.runtime_evidence.notes.trim().length > 20, 'exclusion needs a reason');
      continue;
    }
    assert.equal(e.runtime_evidence.status, 'RUNTIME_ENFORCED', 'runtime evidence stays separate');
    assert.notEqual(e.runtime_evidence.run_url, e.run_url);
  }
  for (const a of evidence.assertions_not_tested) assert.ok(!evidence.entries.some(e => e.id === a.obligation));
});

test('the target registry itself remains unpromoted', () => {
  for (const c of registry.cases) assert.equal(c.status, 'NOT_EXECUTED');
});

test('old-heap digests are well formed, unchanged across refusal, and recomputable from the preimage', async () => {
  const { createHash } = await import('node:crypto');
  const HEX = /^[0-9a-f]{64}$/;
  const TAG = Buffer.from('atto-cbc21-heap-digest:v1\0');
  for (const e of evidence.entries) {
    for (const k of ['old_heap_digest_before', 'old_heap_digest_after']) {
      if (e[k] !== undefined) assert.ok(e[k] === 'NOT_RECORDED' || HEX.test(e[k]), `${e.id}: ${k}`);
    }
    if (HEX.test(e.old_heap_digest_before ?? '') || HEX.test(e.old_heap_digest_after ?? '')) {
      // A refusal case may claim the old heap intact only if before equals after.
      assert.equal(e.old_heap_digest_before, e.old_heap_digest_after, `${e.id}: old heap changed`);
      const d = e.heap_digest;
      assert.ok(d && typeof d.preimage_hex === 'string', `${e.id}: digest without preimage`);
      const b = Buffer.from(d.preimage_hex, 'hex');
      assert.ok(b.subarray(0, TAG.length).equals(TAG), `${e.id}: domain tag`);
      let o = TAG.length;
      assert.equal('0x' + b.readBigUInt64LE(o).toString(16), d.state_schema_id); o += 8;
      assert.equal(b.readUInt32LE(o), d.field_count); o += 4;
      const fields = [];
      for (let i = 0; i < d.field_count; i++) { fields.push(b.readBigInt64LE(o).toString()); o += 8; }
      assert.equal(o, b.length, `${e.id}: trailing preimage bytes`);
      assert.deepEqual(fields, d.fields);
      assert.equal(createHash('sha256').update(b).digest('hex'), e.old_heap_digest_before, `${e.id}: digest mismatch`);
    }
  }
});

test('budget refusals key on the relation, and reconstructed preimages are labelled', () => {
  for (const e of evidence.entries.filter(x => x.id === 'HU14' && x.status === 'TESTED')) {
    assert.equal(e.budget_relation, 'budget < staged');
    assert.ok(e.budget_observed.budget < e.budget_observed.staged);
    assert.ok(e.markers.some(m => /migrator_called=0/.test(m)), 'refusal must precede the migrator');
  }
  for (const e of evidence.entries.filter(x => x.heap_digest && x.heap_digest.preimage_source !== undefined)) {
    assert.match(e.heap_digest.preimage_source, /^(RECONSTRUCTED|PRINTED_BY_GATE): /, `${e.id}: preimage provenance must be explicit`);
  }
});
