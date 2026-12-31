import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const dir = 'fixtures/leading-lambda-result-heads-v1';
const manifest = JSON.parse(readFileSync(dir + '/manifest.json', 'utf8'));
assert.equal(manifest.status, 'PROSPECTIVE_TARGETS');
const backends = ['java','rs','llvm','forge','wasm','net','cranelift','js'];
assert.deepEqual(manifest.backends, backends);
assert.equal(manifest.fixtures.length, 14);
const ids = new Set();
let positive=0, negative=0, cells=0;
function blob(path) {
  const bytes = readFileSync(path);
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}
for (const f of manifest.fixtures) {
  assert.match(f.id, /^[a-z][a-z0-9-]*$/);
  assert(!ids.has(f.id)); ids.add(f.id);
  assert.equal(f.path, dir + '/' + f.id + '.atto');
  assert.equal(blob(f.path), f.git_blob);
  assert.deepEqual(Object.keys(f.execution), backends);
  for (const b of backends) { assert.equal(f.execution[b], 'NOT_EXECUTED'); cells++; }
  if (f.expected.compile === 'accept') {
    assert.deepEqual(f.expected, {compile:'accept',guest_exit:42}); positive++;
  } else {
    assert.deepEqual(f.expected, {compile:'reject',guest_artifact:false}); negative++;
  }
}
assert.equal(positive,6); assert.equal(negative,8); assert.equal(cells,112);
assert.equal(manifest.reference.path, 'tests/leading_lambda_result_heads_reference.mjs');
assert.equal(blob(manifest.reference.path), manifest.reference.git_blob);
const observed = JSON.parse(execFileSync(process.execPath,[manifest.reference.path], {encoding:'utf8',timeout:15000}));
assert.deepEqual(observed,manifest.reference.receipt);
assert.equal(observed.cases,1152);
assert.equal(observed.admitted+observed.denied,observed.cases);
assert.equal(observed.spellingChecks,384);
assert.equal(Object.keys(observed.mutants).length,6);
assert(Object.values(observed.mutants).every(n=>n>0));
console.log(JSON.stringify({positive,negative,cells,reference:observed}));
