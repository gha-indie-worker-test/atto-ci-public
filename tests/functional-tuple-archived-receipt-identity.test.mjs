import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Historical qualification receipts are immutable. New qualification belongs in
// new receipts, not in a rewrite of the evidence supporting these four backends.
const archive = Object.freeze({
  'functional-tuple-four-backend-v1.json': '3c667553e06547ddf629dd20ea831c73eb284e50',
  'functional-tuple-js-net-shared-v1.json': '4df86b3066c615ef6793765a5fb398f066e6e650',
});
const load = name => readFileSync(new URL(`../contracts/receipts/${name}`, import.meta.url));
const gitBlob = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
function verifyArchive(name, bytes) {
  assert.ok(Object.hasOwn(archive, name), 'unknown archive');
  assert.equal(gitBlob(bytes), archive[name], `archived receipt changed: ${name}`);
}
const four = 'functional-tuple-four-backend-v1.json';
const prior = 'functional-tuple-js-net-shared-v1.json';
for (const name of Object.keys(archive)) {
  test(`exact archived bytes: ${name}`, () => verifyArchive(name, load(name)));
}
const mutations = [
  ['coordinated digest change', four, r => {
    const id = r.net_source_digest_receipt.cases[0].id;
    for (const rows of [r.net_source_digest_receipt.cases, ...r.lanes.map(l => l.cases)]) {
      rows.find(row => row.id === id).source_sha256 = '0'.repeat(64);
    }
  }],
  ['substituted workflow repository', four, r => { r.workflow.repo = 'other/ci'; }],
  ['substituted tested head', four, r => { r.new_backends.forge.head = '0'.repeat(40); }],
  ['substituted merge commit', four, r => { r.new_backends.cranelift.merge = '0'.repeat(40); }],
  ['substituted digest receipt run', four, r => { r.net_source_digest_receipt.run_id++; }],
  ['substituted previous backend head', prior, r => { r.backends.js.head = '0'.repeat(40); }],
  ['removed scope limitations', prior, r => { r.limitations = []; }],
];
for (const [label, name, mutate] of mutations) {
  test(`reject ${label}`, () => {
    const original = load(name);
    const changed = JSON.parse(original);
    mutate(changed);
    const bytes = Buffer.from(JSON.stringify(changed, null, 2) + '\n');
    assert.notDeepEqual(bytes, original, 'mutation must change bytes');
    assert.throws(() => verifyArchive(name, bytes), /archived receipt changed/);
  });
}
test('reject unknown archive', () => {
  assert.throws(() => verifyArchive('unknown.json', load(four)), /unknown archive/);
});
