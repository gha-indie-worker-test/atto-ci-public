import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load=n=>JSON.parse(readFileSync(new URL('../contracts/'+n,import.meta.url),'utf8'));
test('native named-pattern receipts refer to exact existing profile cases without broad promotion',()=>{
  const d=load('pattern-enum-native-receipts-v1.json'),r=load(d.registry),m=new Map(r.cases.map(c=>[c.id,c]));
  assert.deepEqual(d.receipts.map(x=>x.backend),['atto-source.rs','atto-source.llvm']);
  assert.ok(Object.values(r.backend_status).every(x=>x==='not_executed'));
  for(const e of d.receipts){
    for(const k of ['head','tree','test_blob','merge'])assert.match(e[k],/^[0-9a-f]{40}$/);
    assert.match(e.run,/^https:\/\/github\.com\/athlet-o\/atto-ci\/actions\/runs\/\d+\/job\/\d+$/);
    assert.equal(new Set(e.exact_positive_ids).size,6);
    assert.equal(new Set(e.exact_rejection_ids).size,9);
    for(const id of e.exact_positive_ids)assert.equal(m.get(id)?.exit_or_return,42);
    for(const id of e.exact_rejection_ids)assert.ok(m.get(id)?.reject);
    assert.ok(e.total_positive>=e.new_positive&&e.new_positive>=e.exact_positive_ids.length);
    assert.ok(e.total_negative>=e.new_negative&&e.new_negative>=e.exact_rejection_ids.length);
  }
  assert.equal(d.receipts[0].integration,'main');
  assert.equal(d.receipts[1].integration,'feature-branch');
  assert.equal(d.receipts[0].diagnostic_codes,undefined);
  assert.deepEqual(Object.keys(d.receipts[1].diagnostic_codes).sort(),[...d.receipts[1].exact_rejection_ids].sort());
  assert.equal(d.receipts[1].diagnostic_codes['partial-membership-overlap'],'E_UNSUPPORTED');
  assert.deepEqual(d.receipts[1].noalloc,{fixture:'wide-input',undefined_symbols:0,return:42});
});
