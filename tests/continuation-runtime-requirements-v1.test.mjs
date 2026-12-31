import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// SOURCE-FREE oracle; passing here does not prove backend execution. It proves
// the conformance matrix is a faithful machine-readable projection of the
// requirements register: every markdown row has exactly one JSON entry, IDs
// are unique, the P0/P1/P2 tally holds, alias rows resolve to normative
// homes, and the backend enumeration matches its cited source.

const md = readFileSync(new URL('../proposals/continuation-runtime-requirements-v1.md', import.meta.url), 'utf8');
const matrix = JSON.parse(readFileSync(new URL('../conformance/continuation-runtime-requirements-v1.json', import.meta.url), 'utf8'));
const backendSource = JSON.parse(readFileSync(new URL('../conformance/lazy-runtime-error-source-references-v1.json', import.meta.url), 'utf8'));

const ID = /^(CONT|FV|HUNGRY|ASYNC)-\d{3}$/;
const PRIORITY = /^P[012]$/;
const BLOCKS = new Set(['CONT', 'FV', 'HUNGRY', 'ASYNC']);

// Parse the register's requirement tables: | ID | Requirement | Priority [| Notes] |
function parseRegister() {
  const rows = [];
  for (const line of md.split('\n')) {
    if (!line.startsWith('| ')) continue;
    const parts = line.split('|').slice(1, -1).map((s) => s.trim());
    if (parts.length < 3) continue;
    const [id, requirement, priority] = parts;
    if (!ID.test(id)) continue;
    assert.ok(PRIORITY.test(priority), `register row ${id}: bad priority column "${priority}"`);
    rows.push({ id, requirement, priority });
  }
  return rows;
}

test('register and matrix agree row-for-row', () => {
  const rows = parseRegister();
  assert.equal(rows.length, 98, 'register must carry 98 requirement rows');
  assert.equal(matrix.requirements.length, rows.length, 'matrix row count must equal register row count');
  const seen = new Set();
  rows.forEach((row, i) => {
    const entry = matrix.requirements[i];
    assert.ok(!seen.has(row.id), `duplicate register ID ${row.id}`);
    seen.add(row.id);
    assert.equal(entry.id, row.id, `row ${i}: ID mismatch`);
    assert.equal(entry.requirement, row.requirement, `${row.id}: requirement text drift`);
    assert.equal(entry.priority, row.priority, `${row.id}: priority drift`);
    assert.equal(entry.block, row.id.split('-')[0], `${row.id}: block mismatch`);
    assert.equal(entry.status, 'NOT_EXECUTED', `${row.id}: status must be NOT_EXECUTED until qualified`);
  });
  // No JSON row may exist without a markdown row.
  assert.deepEqual(new Set(matrix.requirements.map((r) => r.id)), seen);
});

test('priority tally is P0=53 P1=41 P2=4', () => {
  const tally = { P0: 0, P1: 0, P2: 0, total: 0 };
  for (const r of matrix.requirements) {
    tally[r.priority]++;
    tally.total++;
  }
  assert.deepEqual(tally, { P0: 53, P1: 41, P2: 4, total: 98 });
  assert.deepEqual(matrix.tally, { P0: 53, P1: 41, P2: 4, total: 98 }, 'matrix tally field drift');
});

// The register's consolidation notes: one normative home per alias block.
const EXPECTED_ALIASES = {
  'ASYNC-012': ['CONT-012'],
  'ASYNC-013': ['CONT-013'],
  'ASYNC-014': ['HUNGRY'],
  'ASYNC-022': ['CONT-015', 'FV-015'],
  'ASYNC-023': ['CONT-017', 'CONT-023'],
  'ASYNC-024': ['CONT-018', 'CONT-019', 'CONT-020'],
};

test('alias rows resolve to normative homes', () => {
  const byId = new Map(matrix.requirements.map((r) => [r.id, r]));
  for (const [alias, homes] of Object.entries(EXPECTED_ALIASES)) {
    const entry = byId.get(alias);
    assert.ok(entry, `missing alias row ${alias}`);
    assert.ok(entry.normative_home, `${alias}: missing normative_home`);
    assert.deepEqual(entry.normative_home, homes, `${alias}: normative home drift`);
    for (const home of homes) {
      if (home === 'HUNGRY') {
        assert.ok(
          matrix.requirements.some((r) => r.block === 'HUNGRY'),
          'HUNGRY block must exist for ASYNC-014'
        );
      } else {
        assert.ok(byId.has(home), `${alias}: normative home ${home} missing from matrix`);
        assert.equal(byId.get(home).normative_home, null, `${home}: should be a home, not an alias`);
      }
    }
  }
  // Every non-alias row carries no normative_home.
  for (const r of matrix.requirements) {
    if (!(r.id in EXPECTED_ALIASES)) {
      assert.equal(r.normative_home, null, `${r.id}: unexpected normative_home`);
    }
  }
});

test('backend enumeration matches its cited source', () => {
  assert.equal(matrix.backend_enumeration_source, 'conformance/lazy-runtime-error-source-references-v1.json');
  assert.deepEqual(
    matrix.backends.map((b) => b.repository),
    backendSource.backends.map((b) => b.repository),
    'backend list must match the lazy-runtime enumeration'
  );
  assert.equal(matrix.backends.length, 11, 'register prices maintenance against 11 backends');
});

test('delegation policy is consistent', () => {
  const { delegation_policy } = matrix;
  assert.deepEqual(delegation_policy.enum, ['host-native', 'own', 'unspecified']);
  assert.deepEqual(delegation_policy.host_native_permitted, ['atto-source.java', 'atto-source.net', 'atto-source.js']);
  for (const b of matrix.backends) {
    assert.ok(delegation_policy.enum.includes(b.delegation), `${b.repository}: bad delegation value`);
    assert.equal(
      b.delegation,
      delegation_policy.host_native_permitted.includes(b.repository) ? 'host-native' : 'unspecified',
      `${b.repository}: delegation must be host-native only for JVM/.NET/JS and unspecified elsewhere`
    );
    assert.equal(b.recorded_choice, 'NOT_RECORDED', `${b.repository}: no delegation selection recorded yet`);
    assert.equal(b.status, 'NOT_EXECUTED', `${b.repository}: backend status must be NOT_EXECUTED`);
  }
});

test('matrix metadata', () => {
  assert.equal(matrix.schema, 'atto.continuation-runtime-requirements.conformance.v1');
  assert.equal(matrix.version, 1);
  assert.equal(matrix.status, 'NOT_EXECUTED');
  assert.equal(matrix.normative_register, 'proposals/continuation-runtime-requirements-v1.md');
});
