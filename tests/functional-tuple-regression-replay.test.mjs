import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
const read=name=>readFileSync(new URL('../contracts/receipts/'+name,import.meta.url));
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const old=read('functional-tuple-seven-backend-v1.json'), current=read('functional-tuple-regression-replay-v1.json');
const previous=JSON.parse(old), receipt=JSON.parse(current);
const key=x=>x.kind+':'+x.id;
const oracle=new Map(previous.lanes[0].cases.map(r=>[key(r),r.source_sha256]));
const expectedLanes=[
 ['llvm','native_ELF_O0',152821279153,'cadeb7660fd71a4e0ad845b672516ab90556a51db32a2328e36c12c450ec7bf2'],
 ['llvm','native_ELF_O2',152821279153,'cadeb7660fd71a4e0ad845b672516ab90556a51db32a2328e36c12c450ec7bf2'],
 ['rs','debug_Wasm',152821279784,'7d6e9003078e92f8dcac033cbb9bb624a462a08257b8727ed6ac176935e7cb64'],
 ['rs','release_Wasm',152821279784,'69ce4a07602cd667d114d2fd83fd3f24fd56209c069777b1be8b9922fee942e0'],
 ['wasm','LLVM_wasm32_Node',152821280449,'cadeb7660fd71a4e0ad845b672516ab90556a51db32a2328e36c12c450ec7bf2'],
];
function verify(r){
 assert.equal(r.schema,'atto.functional-tuple.regression-replay.v1');
 assert.equal(r.corpus_blob,previous.corpus_blob);
 assert.deepEqual(r.prior,{path:'contracts/receipts/functional-tuple-seven-backend-v1.json',blob:'be2c7b1a76a2d0cddf824cea3cf3b74625c67b47'});
 assert.deepEqual(r.workflow,{repo:'zed-pkg/atto-ci',run_id:49622488182});
 assert.deepEqual(r.backends,{
  llvm:{head:'8df94d17edcc4590e354d5db05bda9be9b2c844a',tree:'5e58cd5a68d6cb7a45377360cdde1080de3f208c',merge:'b6d6719ec92103a400c2369f8a1a88b46f719121'},
  rs:{head:'ce12eb12b332ec314bc645c534fab9df56f606cf',tree:'da0fb836f8f212ab043707f24da168874a3d0e22',merge:'c3b21b75a9d098eeae141091a2272386439f8c06'},
  wasm:{head:'9f23660b1fbd316a43c1e8d3682fb49d9c3e0560',tree:'fc71926383e4e7e2b18a58b3c4e687cdde9d1978',merge:'ccc24b56d6ea3ba2299329e5f54c81308a724c16'}
 });
 assert.equal(r.total_cases,115);
 assert.equal(oracle.size,23);
 assert.deepEqual(r.lanes.map(l=>[l.backend,l.mode,l.job_id,l.compiler_sha256]),expectedLanes);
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
   assert.equal(row.artifact_kind,row.kind==='negative'?'diagnostic':lane.backend==='llvm'?'ELF':'Wasm');
  }
  assert.deepEqual([...seen].sort(),[...oracle.keys()].sort());
 }
}
test('immutable receipt bytes',()=>{assert.equal(blob(old),'be2c7b1a76a2d0cddf824cea3cf3b74625c67b47');assert.equal(blob(current),'ac4a4a161dc2ed96be9ca0db86b380c4d9909c37');});
test('all five replay lanes',()=>verify(receipt));
for(const [name,mutate] of [
 ['duplicate',r=>r.lanes[0].cases[1]=r.lanes[0].cases[0]],
 ['missing case',r=>r.lanes[4].cases.pop()],
 ['wrong source',r=>r.lanes[1].cases[0].source_sha256='0'.repeat(64)],
 ['missing artifact',r=>delete r.lanes[4].cases[0].artifact_sha256],
 ['false native claim',r=>r.lanes[2].cases[0].artifact_kind='ELF'],
 ['wrong compiler',r=>r.lanes[2].compiler_sha256=r.lanes[3].compiler_sha256],
 ['wrong tree',r=>r.backends.llvm.tree='0'.repeat(40)],
 ['wrong job',r=>r.lanes[0].job_id=1],
 ['missing lane',r=>r.lanes.pop()],
 ['wrong total',r=>r.total_cases=116]
]){
 test('reject '+name,()=>{const r=structuredClone(receipt);mutate(r);assert.throws(()=>verify(r));});
}
