import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {validateCompilerBuildProvenance as validate} from '../src/compiler-build-provenance-v1.mjs';
const h='1'.repeat(40), h2='2'.repeat(40), d='a'.repeat(64), d2='b'.repeat(64);
const good=()=>({
 schema:'attolang.compiler-build-provenance/1',
 source:{repository:'private-src/atto-app',commit:h,treeSha:h2,blobManifestSha256:d},
 mirror:{repository:'ci-carrier/atto-app-mirror',commit:'3'.repeat(40),treeSha:h2,blobManifestSha256:d,parity:'BYTE_IDENTICAL'},
 builder:{workflowRepository:'ci-carrier/atto-app-mirror',workflowFile:'.github/workflows/verify.yml',
  headSha:'3'.repeat(40),runId:12,runAttempt:1,jobId:34,executedSteps:9,status:'completed',conclusion:'success'},
 compiler:{backend:'cranelift',repository:'atto-lang/atto-source.cranelift',commit:h,
  binarySha256:d2,toolchainSha256:d,lockfileSha256:d2,targetTriple:'x86_64-unknown-linux-gnu',profile:'release'},
 artifact:{name:'guest.bin',sha256:d,sizeBytes:4096},
 execution:{fixturesManifestSha256:d2,receiptSha256:d,testsExecuted:8,testsPassed:8,testsFailed:0}
});
test('rejects Proxy receipts without executing traps',()=>{ assert.throws(()=>validate(new Proxy(good(),{}))); });
test('accepts structurally complete byte-identical mirror and successful execution',()=>{
 const result=validate(good()); assert.equal(result.ok,true); assert.equal(result.authenticated,false);
 assert.equal(result.releaseTrusted,false); assert.equal(result.testsExecuted,8);
});
test('rejects mirror tree or per-blob manifest drift',()=>{
 for(const change of [{treeSha:'4'.repeat(40)},{blobManifestSha256:'c'.repeat(64)},{parity:'CLAIMED_IDENTICAL'}]){
  const r=good(); Object.assign(r.mirror,change); assert.throws(()=>validate(r),/mirror/);
 }
});
test('rejects zero-step, queued, failed or mismatched-carrier workflows',()=>{
 const cases=[
  r=>r.builder.executedSteps=0,
  r=>r.builder.status='queued',
  r=>r.builder.conclusion='failure',
  r=>r.builder.headSha='4'.repeat(40),
  r=>r.builder.workflowRepository='other/carrier'
 ];
 for(const mutate of cases){const r=good();mutate(r);assert.throws(()=>validate(r));}
});
test('rejects missing/extra fields, unsafe paths and malformed identities',()=>{
 const a=good();a.source.extra='claim';assert.throws(()=>validate(a));
 const b=good();b.builder.workflowFile='../workflow.yml';assert.throws(()=>validate(b));
 const c=good();c.compiler.backend='unknown';assert.throws(()=>validate(c));
 const d=good();d.compiler.binarySha256='0'.repeat(64);assert.throws(()=>validate(d));
});
test('rejects compiler repository/backend identity substitution',()=>{
 const r=good();r.compiler.backend='llvm';assert.throws(()=>validate(r),/compiler identity/);
 r.compiler.backend='cranelift';r.compiler.repository='other-org/atto-source.cranelift';
 assert.throws(()=>validate(r),/compiler identity/);
});
test('rejects incomplete execution accounting and any failing test',()=>{
 for(const change of [{testsExecuted:9},{testsPassed:7,testsFailed:1},{testsFailed:1}]){
  const r=good();Object.assign(r.execution,change);assert.throws(()=>validate(r),/execution/);
 }
});

test('JSON Schema covers the same nine canonical backend identities and exact receipt sections',()=>{
 const schema=JSON.parse(readFileSync(new URL('../schemas/compiler-build-provenance-v1.schema.json',import.meta.url),'utf8'));
 assert.deepEqual(schema.required,['schema','source','mirror','builder','compiler','artifact','execution']);
 assert.deepEqual(schema.properties.compiler.properties.backend.enum,["java","rs","llvm","net","cranelift","wasm","js","forge","wasmtime"]);
 assert.equal(schema.properties.builder.properties.executedSteps.minimum,1);
 assert.equal(schema.properties.mirror.properties.parity.const,'BYTE_IDENTICAL');
});

test('all nine canonical compilers require matching repository identities',()=>{
 for(const backend of ["java","rs","llvm","net","cranelift","wasm","js","forge","wasmtime"]){
  const r=good();r.compiler.backend=backend;r.compiler.repository='atto-lang/atto-source.'+backend;
  assert.equal(validate(r).backend,backend);
  r.compiler.repository='other-org/atto-source.'+backend;
  assert.throws(()=>validate(r),/compiler identity/);
 }
});
