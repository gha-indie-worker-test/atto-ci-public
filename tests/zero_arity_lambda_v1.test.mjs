import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
const m = JSON.parse(readFileSync(new URL('../fixtures/zero-arity-lambda-v1/manifest.json', import.meta.url), 'utf8'));

test('zero-arity matrix covers all backends without claiming execution', () => {
  assert.equal(m.status, 'TARGET_NOT_EXECUTED');
  assert.deepEqual(Object.keys(m.backend_status).sort(), ['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm']);
  assert.ok(Object.values(m.backend_status).every(x => x === 'NOT_EXECUTED'));
  assert.match(m.normative_source.commit, /^[0-9a-f]{40}$/);
  assert.match(m.normative_source.blob, /^[0-9a-f]{40}$/);
  assert.equal(m.cases.length, 26);
  assert.equal(new Set(m.cases.map(x => x.id)).size, 26);
  // Verify the original spec JSON's exact reconstructed blob, not just case count.
  const original = {
    schema: 'atto.zero-arity-lambda-v1',
    status: 'TARGET_NOT_EXECUTED',
    issue: 393,
    notes: 'Exact-source target vectors, not execution receipts. Backend must compile and run independently; negative tests require rejection for specified category. No host-side imitation.',
    vectors: m.cases.slice(0,22)
  };
  const bytes = Buffer.from(JSON.stringify(original,null,2)+'\n');
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),m.normative_source.blob);
});

test('each case requires real execution or a specified rejection phase', () => {
  const run = m.cases.filter(x=>x.phase==='execute');
  const reject = m.cases.filter(x=>x.phase==='compile-reject');
  assert.equal(run.length+reject.length,26);
  assert.equal(run.length,18);
  assert.equal(reject.length,8);
  for(const c of run) assert.equal(c.expect.exit,42,c.id);
  for(const c of reject) assert.ok(c.expect.reject,c.id);
  for(const id of ['prefix-expr','prefix-block','rust-block','kotlin-block','explicit-expr','explicit-block','string-inference','string-grouped-type','wrong-arity-unit','wrong-arity-int','implicit-it','capture-runtime','runtime-capture-const']) assert.ok(m.cases.some(c=>c.id===id),id);
  assert.equal(m.cases.find(c=>c.id==='defer-lifo-four-heads').expect.stdout,'body\nfourth\nthird\nsecond\nfirst\n');
  assert.equal(m.cases.find(c=>c.id==='delayed-repeat').expect.stdout,'before\ninvoke\ninvoke\n');
});
