import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
const load=name=>readFileSync(new URL('../contracts/receipts/'+name,import.meta.url));
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const priorBytes=load('functional-tuple-four-backend-v1.json');
const receiptBytes=load('functional-tuple-six-backend-v1.json');
const prior=JSON.parse(priorBytes);
const receipt=JSON.parse(receiptBytes);
const priorPin='3c667553e06547ddf629dd20ea831c73eb284e50';
const receiptPin='5df74517a741077adf7413c3350936cfa422e5a6';
const keys=x=>x.kind+':'+x.id;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const oracle=new Map(prior.net_source_digest_receipt.cases.map(x=>[keys(x),x.source_sha256]));
const modes=['native_ELF_O0','native_ELF_O2','LLVM_wasm32_Node'];
function validate(r){
  assert.equal(r.schema,'atto.functional-tuple.six-backend-ci.v1');
  assert.equal(r.corpus_blob,prior.corpus_blob);
  assert.deepEqual(r.prior_receipt,{path:'contracts/receipts/functional-tuple-four-backend-v1.json',blob:priorPin});
  assert.deepEqual(r.workflow,{repo:'zed-pkg/atto-ci',run_id:49616863245});
  assert.deepEqual(r.totals,{distinct_cases:23,new_case_executions:69,qualified_backends:6});
  assert.deepEqual(r.backends.llvm,{head:'12849b0d4e8a2d422e79c03d22673f113d1cb896',tree:'a1ba14c510fb3aecfaaa16ae7876e10f5ebe8977',merge:'a6711331c55daa9aa5d8fcd9f2d857f0b821bf5f'});
  assert.deepEqual(r.backends.wasm,{head:'94a898a4091008b70d3a701f8841af4e8e2d010b',tree:'4509bee9cd706d7ac821af02ae9f2c159772653a',merge:'8e745669e3643a7815a900a8c96de6f336ff5747',suite:{passed:70,failed:0,skipped:0},compiler_backend:'llvm'});
  assert.deepEqual(Object.keys(r.backends).sort(),['llvm','wasm']);
  assert.equal(r.lanes.length,3);
  assert.equal(oracle.size,23);
  assert.deepEqual(r.lanes.map(x=>x.mode),modes);
  for(const [i,lane] of r.lanes.entries()){
    assert.equal(lane.backend,i<2?'llvm':'wasm');
    assert.equal(lane.job_id,i<2?152801094567:152801095201);
    assert.equal(lane.compiler_sha256,'cadeb7660fd71a4e0ad845b672516ab90556a51db32a2328e36c12c450ec7bf2');
    assert.equal(lane.cases.length,23);
    const seen=new Set();
    for(const row of lane.cases){
      const key=keys(row);
      assert.ok(!seen.has(key));seen.add(key);
      assert.equal(row.source_sha256,oracle.get(key));
      assert.ok(digest(row.source_sha256));
      if(i<2){
        assert.ok(digest(row.artifact_sha256));
        assert.equal(row.artifact_kind,row.kind==='negative'?'diagnostic':'native_ELF');
        if(row.kind==='negative')assert.ok(!Object.hasOwn(row,'ir_sha256'));
        else assert.ok(digest(row.ir_sha256));
      }else{
        for(const field of ['artifact_sha256','artifact_kind','ir_sha256'])assert.ok(!Object.hasOwn(row,field));
      }
    }
    assert.deepEqual([...seen].sort(),[...oracle.keys()].sort());
  }
}
test('immutable previous and new receipt bytes',()=>{
  assert.equal(blob(priorBytes),priorPin);
  assert.equal(blob(receiptBytes),receiptPin);
});
test('six-backend source and execution provenance',()=>validate(receipt));
for(const [name,mutate] of [
  ['duplicate case',r=>r.lanes[0].cases[1]=r.lanes[0].cases[0]],
  ['missing case',r=>r.lanes[1].cases.pop()],
  ['source drift',r=>r.lanes[2].cases[0].source_sha256='0'.repeat(64)],
  ['compiler drift',r=>r.lanes[1].compiler_sha256='0'.repeat(64)],
  ['missing artifact',r=>delete r.lanes[0].cases[0].artifact_sha256],
  ['fabricated Wasm artifact',r=>r.lanes[2].cases[0].artifact_sha256='0'.repeat(64)],
  ['skipped suite',r=>r.backends.wasm.suite.skipped=1],
  ['wrong tree',r=>r.backends.llvm.tree='0'.repeat(40)],
  ['wrong job',r=>r.lanes[2].job_id=1],
  ['independence overclaim',r=>r.backends.wasm.compiler_backend='wasm'],
  ['wrong total',r=>r.totals.qualified_backends=8],
]){
  test('reject '+name,()=>{const r=structuredClone(receipt);mutate(r);assert.throws(()=>validate(r));});
}
