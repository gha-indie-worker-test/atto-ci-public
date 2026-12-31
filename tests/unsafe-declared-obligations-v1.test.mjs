// HOST-ONLY unsafe declared-obligations target registry validation.
// This does NOT execute an AttoLang compiler or a guest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const registry = JSON.parse(readFileSync(new URL('../conformance/unsafe-declared-obligations-v1.json', import.meta.url), 'utf8'));
const doc = readFileSync(new URL('../language/unsafe-declared-obligations-v1.md', import.meta.url), 'utf8');
const phases = new Set(['guest_positive', 'guest_negative_runtime', 'compile_negative', 'compile_diagnostic']);
const policies = new Set(['checked', 'report', 'require', 'certify']);
const routes = new Set(['proven', 'checked_runtime', 'rejected', 'none']);

test('schema is explicit, proposal-only and non-certifying', () => {
  assert.equal(registry.schema, 'atto.unsafe_declared_obligations.v1');
  assert.equal(registry.version, 1);
  assert.equal(registry.status, 'proposal_only');
  assert.equal(registry.generated_guest_evidence, false);
  assert.equal(registry.guest_runtime_verified, false);
  assert.match(doc, /NOT_EXECUTED/);
  assert.match(doc, /conformance\/unsafe-declared-obligations-v1\.json/);
});

test('every backend is marked not executed', () => {
  assert.deepEqual(Object.keys(registry.backends).sort(), [
    'cranelift', 'forge', 'hdl', 'java', 'js', 'llvm', 'net', 'rs', 'wasm'
  ]);
  for (const status of Object.values(registry.backends)) assert.equal(status, 'not_executed');
});

test('cases are unique, typed and non-executed', () => {
  const ids = registry.cases.map(c => c.id);
  assert.equal(ids.length, 20);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(doc, new RegExp(`lists ${ids.length} cases`));
  for (const c of registry.cases) {
    assert.match(c.id, /^udo_[a-z0-9_]+$/);
    assert.equal(c.status, 'not_executed');
    assert.equal(c.source_kind, 'illustrative_fragment_not_runnable');
    assert.ok(phases.has(c.phase), `phase ${c.id}`);
    assert.ok(policies.has(c.policy), `policy ${c.id}`);
    assert.ok(routes.has(c.discharge), `discharge ${c.id}`);
    assert.ok(c.snippet.length > 30, c.id);
  }
});

test('Rattle RFC acceptance cases RA04-RA07 are present and named in the spec', () => {
  const byRef = Object.fromEntries(registry.cases.filter(c => c.rattle_rfc).map(c => [c.rattle_rfc, c]));
  assert.deepEqual(Object.keys(byRef).sort(), ['RA04', 'RA05', 'RA06', 'RA07']);
  assert.equal(byRef.RA04.discharge, 'proven');
  assert.equal(byRef.RA05.policy, 'require');
  assert.equal(byRef.RA05.expected, 'E_UNSAFE_OBLIGATION');
  assert.equal(byRef.RA06.discharge, 'checked_runtime');
  assert.equal(byRef.RA06.phase, 'guest_negative_runtime');
  assert.equal(byRef.RA07.expected, 'E_UNSAFE_OBLIGATION');
  for (const c of Object.values(byRef)) assert.ok(doc.includes('`' + c.id + '`'), `spec must name ${c.id}`);
});

test('compile negatives are fail-closed diagnostics with no acceptance route', () => {
  const negatives = registry.cases.filter(c => c.phase === 'compile_negative');
  for (const c of negatives) {
    assert.match(c.expected, /^E_[A-Z_]+$/, c.id);
    assert.equal(c.discharge, 'rejected', c.id);
    assert.ok(doc.includes('`' + c.expected + '`'), `spec must define ${c.expected}`);
  }
});

test('non-executable obligations are never accepted by a runtime check', () => {
  // checked_runtime is only legal for executable clauses; the spec forbids it for
  // non-executable ones under every policy.
  assert.match(doc, /A non-executable obligation is therefore never accepted without proof under any policy/);
  const nonExec = registry.cases.find(c => c.id === 'udo_non_executable_checked_rejected');
  assert.equal(nonExec.policy, 'checked');
  assert.equal(nonExec.discharge, 'rejected');
});

test('solver unknown and timeout never become proof', () => {
  const unknown = registry.cases.find(c => c.id === 'udo_solver_unknown_not_proof');
  assert.equal(unknown.discharge, 'rejected');
  const timeout = registry.cases.find(c => c.id === 'udo_solver_timeout_checked_fallback');
  assert.equal(timeout.discharge, 'checked_runtime');
  assert.match(timeout.expected, /not_proven/);
});

test('registry v1 is exactly the five decided predicates, counted in elements', () => {
  const names = ['valid_read', 'valid_write', 'initialized', 'exclusive', 'outlives_call'];
  assert.equal(registry.obligation_registry.id, 'atto.unsafe.obligations.v1');
  assert.equal(registry.obligation_registry.unit, 'elements_of_T');
  assert.deepEqual(registry.obligation_registry.predicates, names);
  assert.match(doc, /Registry `atto\.unsafe\.obligations\.v1` \(decided, O2\)/);
  assert.match(doc, /Spelling \(decided, O1\)/);
  for (const n of names) assert.ok(doc.includes('| `' + n + '(RawPointer<T> p'), `spec table must define ${n}`);
  assert.doesNotMatch(doc, /open decision O1|open decision O2/);
});
