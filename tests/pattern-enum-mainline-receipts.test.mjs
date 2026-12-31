import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=n=>readFileSync(new URL('../contracts/'+n,import.meta.url));
const parse=n=>JSON.parse(read(n));
test('mainline scoped receipt integrity and pinned exact range fixture IDs',()=>{
  const d=parse('pattern-enum-mainline-receipts-v1.json');
  assert.deepEqual(d.receipts.map(r=>r.backend),['atto-source.rs','atto-source.java','atto-source.llvm']);
  for(const r of d.receipts){
    for(const k of ['head','merge']) assert.match(r[k],/^[0-9a-f]{40}$/);
    assert.match(r.run,/^https:\/\/github\.com\/athlet-o\/atto-ci\/actions\/runs\/\d+\/job\/\d+$/);
  }
  const [rust,java,llvm]=d.receipts;
  const bytes=read(rust.registry);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),rust.registry_blob);
  const registry=JSON.parse(bytes),m=new Map(registry.cases.map(c=>[c.id,c]));
  assert.ok(Object.values(registry.backend_status).every(s=>s==='not_executed'));
  assert.equal(new Set(rust.exact_positive_ids).size,6);
  assert.equal(new Set(rust.exact_rejection_ids).size,12);
  for(const id of rust.exact_positive_ids)assert.equal(m.get(id)?.exit_or_return,42);
  for(const id of rust.exact_rejection_ids)assert.ok(m.get(id)?.reject);
  assert.equal(rust.positive,85);assert.equal(rust.negative,104);
  assert.equal(java.test_groups,9);assert.equal(java.failures+java.errors+java.skips,0);
  assert.equal(llvm.positive,56);assert.equal(llvm.negative,65);assert.equal(llvm.noalloc,6);
});
