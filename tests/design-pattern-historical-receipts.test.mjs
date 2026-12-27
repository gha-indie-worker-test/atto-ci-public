import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>JSON.parse(readFileSync(new URL('../fixtures/design-pattern-guests-v1/'+name,import.meta.url),'utf8'));
const manifest=read('manifest.json'),index=read('historical-execution-index.json');
test('historical receipt index is bound to exact case blobs and does not promote current profiles',()=>{
  assert.equal(index.schema,'atto.patterns.historical-execution-index.v1');
  assert.equal(index.profiles.length,10);
  assert.deepEqual(index.profiles.map(p=>p.profile),["rs-wasm","llvm","java-jvm","forge","js","net-coreclr","net-nativeaot","cranelift-object","llvm-wasm-bridge","rs-native-checked"]);
  assert.ok(Object.values(manifest.backendResults).every(s=>s==='NOT_EXECUTED'));
  for(const p of index.profiles){
    for(const field of ['compiler_head','compiler_tree','fixture_head','fixture_tree'])assert.match(p[field],/^[0-9a-f]{40}$/);
    assert.ok(Number.isSafeInteger(p.workflow_run)&&p.workflow_run>0);
    assert.ok(Number.isSafeInteger(p.job_id)&&p.job_id>0);
    assert.equal(p.rows.length,p.profile==='forge'?49:51);
    assert.equal(new Set(p.rows.map(r=>r.id)).size,p.rows.length);
    for(const r of p.rows){assert.equal(r.source_blob,manifest.cases.find(c=>c.id===r.id)?.blob);assert.ok(['GUEST_MATCH','COMPILER_REJECTED','SOURCE_CHECK_REJECTED','BRIDGE_REJECTED_OR_BUILD_FAILED'].includes(r.status));}
    assert.equal(p.matched,p.rows.filter(r=>r.status==='GUEST_MATCH').length);
  }
});
test('common parity is computed by case and exact blob, not aggregate counts',()=>{
 const common=index.profiles[0].rows.filter(r=>r.status==='GUEST_MATCH'&&index.profiles.every(p=>p.rows.some(x=>x.id===r.id&&x.source_blob===r.source_blob&&x.status==='GUEST_MATCH'))).map(r=>r.id);
 assert.deepEqual(common,index.common_matches);
 assert.deepEqual(common,["function-composition","event-sourcing","cqrs","producer-consumer"]);
});

test('delegated Wasm bridge records separate host identity and is not an independent compiler',()=>{
 const p=index.profiles.find(x=>x.profile==='llvm-wasm-bridge');
 assert.equal(p.host_head,'b9ff9ae774f2ccc1623dce1b23ffecb5a36b55a3');
 assert.equal(p.host_tree,'ed77307124f1ee47bb2f788f522491ccab8c7236');
 assert.equal(p.compiler_head,index.profiles.find(x=>x.profile==='llvm').compiler_head);
 assert.equal(p.matched,24);
});

test('native Rust evidence is not the Rust-to-Wasm profile',()=>{
 const p=index.profiles.find(x=>x.profile==='rs-native-checked');
 assert.equal(p.compiler_head,'e8a44e0d961191c5284bcb58d4962b573fe633dd');
 assert.equal(p.compiler_tree,'0bc5f9a1a1917797e1e6579ba7edad2d774e8ad2');
 assert.equal(p.matched,5);
 assert.notEqual(p.compiler_head,index.profiles.find(x=>x.profile==='rs-wasm').compiler_head);
});
