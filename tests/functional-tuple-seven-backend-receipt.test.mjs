import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
const read=name=>readFileSync(new URL('../contracts/receipts/'+name,import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const priorBytes=read('functional-tuple-six-backend-v1.json');
const newBytes=read('functional-tuple-seven-backend-v1.json');
const prior=JSON.parse(priorBytes), receipt=JSON.parse(newBytes);
const priorPin='5df74517a741077adf7413c3350936cfa422e5a6';
const key=x=>x.kind+':'+x.id;
const oracle=new Map(prior.lanes[0].cases.map(r=>[key(r),r.source_sha256]));
function verify(r){
  assert.equal(r.schema,'atto.functional-tuple.seven-backend-ci.v1');
  assert.equal(r.corpus_blob,prior.corpus_blob);
  assert.deepEqual(r.prior_receipt,{path:'contracts/receipts/functional-tuple-six-backend-v1.json',blob:priorPin});
  assert.deepEqual(r.workflow,{repo:'zed-pkg/atto-ci',run_id:49617366053,job_id:152802909273});
  assert.deepEqual(r.rust,{head:'7af19a4a222fc8d43e4f5df515480aeffb03403f',tree:'8897d4e1b784105961fc0afdaf4928cc8c3e97',merge:'c5730c60b0399e0516042958725c91183448645c',mode:'Rust_hosted_attoc_to_Wasm_Node',existing_regression_cases:24,compiler_pin_checked:true});
  assert.deepEqual(r.totals,{distinct_cases:23,new_case_executions:46,qualified_backends:7});
  assert.deepEqual(r.lanes.map(l=>l.profile),['debug','release']);
  assert.equal(oracle.size,23);
  for(const lane of r.lanes){
    assert.equal(lane.cases.length,23);
    const seen=new Set();
    for(const row of lane.cases){
      const k=key(row);
      assert.ok(!seen.has(k));seen.add(k);
      assert.ok(oracle.has(k));
      assert.equal(row.source_sha256,oracle.get(k));
      assert.match(row.source_sha256,/^[a-f0-9]{64}$/);
      assert.match(row.artifact_sha256,/^[a-f0-9]{64}$/);
      assert.equal(row.artifact_kind,row.kind==='negative'?'diagnostic':'Wasm');
    }
    assert.deepEqual([...seen].sort(),[...oracle.keys()].sort());
  }
}
test('archive byte identity',()=>{assert.equal(blob(priorBytes),priorPin);assert.equal(blob(newBytes),'be2c7b1a76a2d0cddf824cea3cf3b74625c67b47');});
test('Rust exact guest execution receipt',()=>verify(receipt));
for(const [name,mutate] of [
  ['duplicate case',r=>r.lanes[0].cases[1]=r.lanes[0].cases[0]],
  ['missing case',r=>r.lanes[1].cases.pop()],
  ['wrong digest',r=>r.lanes[0].cases[0].source_sha256='0'.repeat(64)],
  ['missing artifact',r=>delete r.lanes[0].cases[0].artifact_sha256],
  ['fake native artifact',r=>r.lanes[0].cases[0].artifact_kind='ELF'],
  ['wrong job',r=>r.workflow.job_id=1],
  ['wrong tree',r=>r.rust.tree='0'.repeat(40)],
  ['unverified compiler',r=>r.rust.compiler_pin_checked=false],
  ['unsupported parity claim',r=>r.totals.qualified_backends=8],
]){
  test('reject '+name,()=>{const r=structuredClone(receipt);mutate(r);assert.throws(()=>verify(r));});
}
