import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
const read=name=>readFileSync(new URL('../contracts/receipts/'+name,import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const priorBytes=read('functional-tuple-seven-backend-v1.json');
const replayBytes=read('functional-tuple-regression-replay-v1.json');
const bytes=read('functional-tuple-eight-backend-v1.json');
const prior=JSON.parse(priorBytes), receipt=JSON.parse(bytes);
const key=x=>x.kind+':'+x.id;
const oracle=new Map(prior.lanes[0].cases.map(r=>[key(r),r.source_sha256]));
const diagnostics=[
 'E_TUPLE_PATTERN: duplicate or reserved binding',
 'E_TUPLE_PATTERN: exact flat int tuple required',
 'E_TUPLE_PATTERN: singleton requires trailing comma',
 "unknown name '_'",
 'E_TUPLE_PATTERN: exact int source provenance required',
 "unknown name 'missing'",
 'E_TUPLE_PATTERN: typed discard',
 'E_TUPLE_PATTERN: exact int source provenance required'
];
function verify(r){
 assert.equal(r.schema,'atto.functional-tuple.eight-backend-ci.v1');
 assert.equal(r.corpus_blob,prior.corpus_blob);
 assert.deepEqual(r.prior_receipt,{path:'contracts/receipts/functional-tuple-seven-backend-v1.json',blob:'be2c7b1a76a2d0cddf824cea3cf3b74625c67b47'});
 assert.deepEqual(r.replay_receipt,{path:'contracts/receipts/functional-tuple-regression-replay-v1.json',blob:'ac4a4a161dc2ed96be9ca0db86b380c4d9909c37'});
 assert.deepEqual(r.java,{head:'6749c3cfd1dcb8835faf897f0d4fcc237e2cd4a7',tree:'b15032ea6986fb5aef24b6b945c115694cae20a7',merge:'883812527b4ed0b829840bd15a80553cf8620e86',mode:'strict_Java_Graal_JVM_guest',suite_counts:{FunctionalTupleSharedGuestTest:30,InlineTupleCallTest:10,ReverseDirectionalPipelineParityTest:9,AttoCheckedI64ProfileTest:371},tests:420,failures:0,errors:0,skipped:0});
 assert.deepEqual(r.workflow,{repo:'claritas-viz/atto-ci',run_id:49628018805,job_id:152841094518});
 assert.deepEqual(r.totals,{distinct_cases:23,new_case_executions:23,qualified_backends:8,minimum_backend_case_outcomes:184});
 assert.equal(oracle.size,23);
 assert.equal(r.cases.length,23);
 const seen=new Set();
 for(const row of r.cases){
  const k=key(row);
  assert.ok(!seen.has(k));seen.add(k);
  assert.ok(oracle.has(k));
  assert.equal(row.source_sha256,oracle.get(k));
  assert.match(row.source_sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(row).sort(),['id','kind','source_sha256']);
 }
 assert.deepEqual([...seen].sort(),[...oracle.keys()].sort());
 assert.equal(r.diagnostics.length,8);
 const ids=new Set();
 for(const row of r.diagnostics){
  assert.match(row.id,/^reject-[0-7]$/);
  assert.ok(!ids.has(row.id));ids.add(row.id);
  assert.ok(row.diagnostic.includes(diagnostics[Number(row.id.slice(7))]));
 }
}
test('immutable receipt bytes',()=>{
 assert.equal(blob(priorBytes),'be2c7b1a76a2d0cddf824cea3cf3b74625c67b47');
 assert.equal(blob(replayBytes),'ac4a4a161dc2ed96be9ca0db86b380c4d9909c37');
 assert.equal(blob(bytes),'c30f35b65a67bb240f7c3cd0a5fb84c7a677a6d9');
});
test('eight-backend canonical JVM evidence',()=>verify(receipt));
for(const [name,mutate] of [
 ['duplicate',r=>r.cases[1]=r.cases[0]],
 ['missing',r=>r.cases.pop()],
 ['wrong source',r=>r.cases[0].source_sha256='0'.repeat(64)],
 ['invented artifact',r=>r.cases[0].artifact_sha256='0'.repeat(64)],
 ['native AOT overclaim',r=>r.java.mode='native_AOT'],
 ['wrong diagnostic',r=>r.diagnostics[0].diagnostic='generic failure'],
 ['duplicate diagnostic',r=>r.diagnostics[1]=r.diagnostics[0]],
 ['skipped tests',r=>r.java.skipped=1],
 ['wrong tree',r=>r.java.tree='0'.repeat(40)],
 ['wrong case total',r=>r.totals.minimum_backend_case_outcomes=185],
]){
 test('reject '+name,()=>{const r=structuredClone(receipt);mutate(r);assert.throws(()=>verify(r));});
}
