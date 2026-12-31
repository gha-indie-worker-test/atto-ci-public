// Host-only registry integrity test. Not a parser, compiler, guest or formal proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const contractPath = 'language/collection-storage-contract-v1.md';
const conformancePath = 'conformance/collection-storage-contract-v1.json';

const data = JSON.parse(readFileSync(path.join(root, conformancePath), 'utf8'));
const contract = readFileSync(path.join(root, contractPath), 'utf8');
const readme = readFileSync(path.join(root, 'README.md'), 'utf8');

const knownBackends = new Set([
  'atto-source.java',
  'atto-source.llvm',
  'atto-runtime.wasm',
  'atto-source.net',
]);
const knownPhases = new Set(['compile-and-run', 'instrumented-run', 'ir-inspect', 'compile-reject']);
const knownExpect = new Set(['accept', 'reject']);

test('contract and conformance registry are present and versioned', () => {
  assert.ok(existsSync(path.join(root, contractPath)));
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.language, 'AttoLang');
  assert.equal(data.feature, 'collection-storage-contract-v1');
  assert.equal(data.contract, contractPath);
  assert.equal(data.status, 'TARGET_ONLY_NOT_EXECUTED');
  assert.ok(data.notes.length >= 4);
});

test('contract keeps the placement and no-allocation rules', () => {
  for (const phrase of [
    'Value descriptor versus element buffer',
    'Selection order',
    'Capacity-preserving operations are the default',
    'growable push cannot satisfy `@noalloc`',
    'does not authorize relocation',
    'Ahead-of-time and static-resolution constraints',
    'Never block a turn or a carrier',
    'Deadlock freedom is a proof obligation',
    'Race freedom and memory ordering',
    'Starvation, fairness and bounded progress',
  ]) {
    assert.ok(contract.includes(phrase), `missing: ${phrase}`);
  }
});

test('every backend remains NOT_EXECUTED', () => {
  assert.deepEqual(new Set(Object.keys(data.backendStatus)), knownBackends);
  for (const [backend, status] of Object.entries(data.backendStatus)) {
    assert.equal(status, 'NOT_EXECUTED', backend);
  }
});

test('cases are well-formed, unique and unexecuted', () => {
  assert.ok(data.cases.length >= 20);
  assert.equal(new Set(data.cases.map(c => c.id)).size, data.cases.length);
  for (const c of data.cases) {
    assert.match(c.id, /^CS[0-9]{2}$/, c.id);
    assert.ok(c.name.length > 3, c.id);
    assert.ok(knownPhases.has(c.phase), c.id);
    assert.ok(knownExpect.has(c.expect), c.id);
    assert.ok(c.requirement.length >= 40, c.id);
    assert.equal(c.fixture_status, 'TARGET_ONLY_NOT_EXECUTED', c.id);
  }
});

test('required storage, growth and noalloc cases exist', () => {
  const ids = new Set(data.cases.map(c => c.id));
  for (const id of ['CS02', 'CS03', 'CS05', 'CS07', 'CS10', 'CS12', 'CS18', 'CS19', 'CS20']) {
    assert.ok(ids.has(id), `missing ${id}`);
  }
});

test('AOT and concurrency obligations have cases', () => {
  const ids = new Set(data.cases.map(c => c.id));
  for (const id of ['CS21', 'CS22', 'CS23', 'CS24', 'CS25', 'CS26', 'CS27', 'CS28', 'CS29', 'CS30']) {
    assert.ok(ids.has(id), `missing ${id}`);
  }
});

test('receipt requirements are explicit', () => {
  assert.ok(Array.isArray(data.receiptRequirements));
  assert.ok(data.receiptRequirements.length >= 4);
  assert.ok(data.receiptRequirements.some(r => /SHA/.test(r)));
  assert.ok(data.receiptRequirements.some(r => /host/i.test(r)));
});

test('README indexes the contract and its target count', () => {
  assert.ok(readme.includes(contractPath), 'README must link the contract');
  assert.ok(readme.includes(conformancePath), 'README must link the conformance file');
  assert.ok(readme.includes(`${data.cases.length} target cases`), 'README target count must match');
});

test('relative markdown links in the contract resolve', () => {
  const linkRe = /\]\(([^)#\s]+)\)/g;
  let m;
  while ((m = linkRe.exec(contract)) !== null) {
    const target = m[1];
    if (/^[a-z]+:/i.test(target)) continue;
    const resolved = path.resolve(path.dirname(path.join(root, contractPath)), target);
    assert.ok(existsSync(resolved), `unresolved link: ${target}`);
  }
});
