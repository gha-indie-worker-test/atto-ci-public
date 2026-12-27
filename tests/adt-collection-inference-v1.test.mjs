import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('contracts/adt-collection-inference-v1.json', root)));
const roles = ['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm'];
const blob = bytes => createHash('sha1').update('blob '+bytes.length).update(Buffer.from([0])).update(bytes).digest('hex');
const read = path => readFileSync(new URL(path,root));
function validate(m, readSource) {
  assert.equal(m.schema, 'atto-adt-collection-inference-v1');
  assert.equal(m.status, 'TARGET_NOT_EXECUTED');
  assert.deepEqual(m.backends, roles);
  assert.equal(m.cases.length, 26);
  const ids = new Set(), paths = new Set(), hashes = new Set(), pairs = new Map();
  for (const c of m.cases) {
    assert.match(c.id, /^[a-z0-9-]+$/);
    assert.equal(c.path, 'fixtures/adt-collection-inference-v1/'+c.id+'.atto');
    assert.ok(!ids.has(c.id) && !paths.has(c.path) && !hashes.has(c.git_blob_sha1));
    ids.add(c.id); paths.add(c.path); hashes.add(c.git_blob_sha1);
    assert.match(c.git_blob_sha1, /^[a-f0-9]{40}$/);
    assert.equal(blob(readSource(c.path)), c.git_blob_sha1);
    assert.deepEqual(Object.keys(c.backend_status).sort(), [...roles].sort());
    assert.ok(Object.values(c.backend_status).every(s => s === 'NOT_EXECUTED'));
    assert.match(c.contract, /^(language|spec)\/[a-z0-9-]+\.md$/);
    assert.ok(c.id === c.pair+'-accept' || c.id === c.pair+'-reject');
    const p = pairs.get(c.pair) ?? [];
    p.push(c); pairs.set(c.pair,p);
    if (c.id.endsWith('-accept')) assert.deepEqual(c.expect,{kind:'guest_main_i64',value:42});
    else {
      assert.equal(c.expect.kind,'semantic_reject_no_artifact');
      assert.equal(c.expect.requires_positive_control,true);
      assert.ok(c.expect.reason.length > 0);
    }
  }
  assert.equal(pairs.size,13);
  for (const [name,p] of pairs) {
    assert.equal(p.length,2);
    assert.deepEqual(p.map(c=>c.id).sort(),[name+'-accept',name+'-reject']);
    assert.equal(p[0].contract,p[1].contract);
    assert.notEqual(p[0].git_blob_sha1,p[1].git_blob_sha1);
  }
}
test('pins 26 sources and 286 unexecuted target cells',()=>validate(manifest,read));
test('every fixture is registered',()=>{
  const actual=readdirSync(new URL('fixtures/adt-collection-inference-v1/',root)).sort();
  assert.deepEqual(actual,manifest.cases.map(c=>c.id+'.atto').sort());
});
for (const [name,mutate] of [
 ['missing case',m=>m.cases.pop()],
 ['duplicate case',m=>m.cases[1]=m.cases[0]],
 ['forged PASS',m=>m.cases[0].backend_status.java='PASS'],
 ['missing backend',m=>delete m.cases[0].backend_status.llvm],
 ['wrong hash',m=>m.cases[0].git_blob_sha1='0'.repeat(40)],
 ['wrong negative expectation',m=>m.cases[1].expect.requires_positive_control=false],
 ['path traversal',m=>m.cases[0].path='../README.md'],
 ['unpaired case',m=>m.cases[1].pair='unknown'],
]) test('rejects '+name,()=>{const m=structuredClone(manifest);mutate(m);assert.throws(()=>validate(m,read));});
test('rejects tampered source bytes',()=>assert.throws(()=>validate(manifest,p=>Buffer.concat([read(p),Buffer.from(' ')]))));
