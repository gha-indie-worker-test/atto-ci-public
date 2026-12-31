import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {validateProofImplementationReceipt as validate} from '../src/proof-implementation-receipt-v1.mjs';
const a='1'.repeat(40),b='2'.repeat(40),d='a'.repeat(64),e='b'.repeat(64);
const run=(repository,head,id)=>({repository,head,runId:id,attempt:1,jobId:id+1,executedSteps:7,status:'completed',conclusion:'success'});
const fixture=()=>({
 schema:'attolang.proof-implementation/1',claim:'MUTATION_SENSITIVE',
 proof:{id:'owner-permit-bounds-v1',kind:'smt-lib',modelRepository:'atto-lang/atto-platform-conformance',
  modelCommit:a,modelPath:'formal/inline-product-v1/owner-logical-length-permit.smt2',modelSha256:d,
  solver:'z3',solverVersion:'4.13.3',expectedUnsat:5,observedUnsat:5,expectedSat:4,observedSat:4,
  expectedVerdicts:[...Array(5).fill('UNSAT'),...Array(4).fill('SAT')],
  observedVerdicts:[...Array(5).fill('UNSAT'),...Array(4).fill('SAT')],transcriptSha256:e,run:run('atto-lang/atto-platform-conformance',a,10)},
 implementation:{backend:'llvm',source:{repository:'atto-lang/atto-source.llvm',commit:b,treeSha:a,
  blobManifestSha256:d,paths:['src/main/cpp/oreslang/types/InvertedPhysicalAccessPermitV1.hpp',
   'src/main/cpp/oreslang/types/InvertedPhysicalLayoutV1.hpp']},
  compilerCommit:b,compilerBinarySha256:e,testsExecuted:8,testsPassed:8,testsFailed:0,
  testManifestSha256:d,run:run('atto-lang/atto-source.llvm',b,20)},
 refinement:{crosswalkPath:'formal/inline-product-v1/implementation-crosswalk.json',
  crosswalkSha256:e,proofObligations:['row-within-capacity','physical-byte-range-within-allocation'],
  implementationAssertions:['access-permit-checks-row','access-permit-checks-physical-end'],reviewStatus:'UNREVIEWED'},
 mutationControls:[{id:'remove-capacity-check',targetPath:'src/main/cpp/oreslang/types/InvertedPhysicalAccessPermitV1.hpp',
  mutatedSource:{repository:'atto-lang/atto-source.llvm',commit:'4'.repeat(40),treeSha:'5'.repeat(40),
   blobManifestSha256:e,paths:['src/main/cpp/oreslang/types/InvertedPhysicalAccessPermitV1.hpp']},
  originalBlobSha256:e,mutatedBlobSha256:d,expectedInvariant:'row-within-capacity',outcome:'KILLED',
  run:run('atto-lang/atto-source.llvm','4'.repeat(40),30)}]
});
test('rejects proxied receipt and proxied manifest arrays',()=>{
 assert.throws(()=>validate(new Proxy(fixture(),{})));
 const r=fixture();r.implementation.source.paths=new Proxy([...r.implementation.source.paths],{});
 assert.throws(()=>validate(r));
});
test('accepts a complete model + implementation + mutation evidence structure',()=>{
 const r=validate(fixture());assert.equal(r.ok,true);assert.equal(r.authenticated,false);
 assert.equal(r.proofSoundnessCertified,false);assert.equal(r.implementationRefinementCertified,false);
 assert.equal(r.mutations,1);assert.equal(r.refinementStatus,'UNREVIEWED');
});
test('rejects reordered SAT/UNSAT verdicts even when aggregate counts match',()=>{
 const r=fixture();r.proof.observedVerdicts=[...Array(4).fill('UNSAT'),'SAT','UNSAT',...Array(3).fill('SAT')];
 assert.throws(()=>validate(r),/ordered proof verdict sequence/);
});
test('rejects SAT/UNSAT verdict count drift',()=>{
 const r=fixture();r.proof.observedSat=3;assert.throws(()=>validate(r),/ordered proof verdict sequence or counts/);
});
test('rejects zero-step, failed, or wrong-head solver and implementation runs',()=>{
 for(const mutate of [r=>r.proof.run.executedSteps=0,r=>r.implementation.run.conclusion='failure',
  r=>r.implementation.run.head='3'.repeat(40)]){
  const r=fixture();mutate(r);assert.throws(()=>validate(r));
 }
});
test('rejects manifest path traversal, duplicates and malformed source digests',()=>{
 for(const mutate of [r=>r.implementation.source.paths.push('../escape'),
  r=>r.implementation.source.paths.push(r.implementation.source.paths[0]),
  r=>r.implementation.source.blobManifestSha256='0'.repeat(64)]){
  const r=fixture();mutate(r);assert.throws(()=>validate(r));
 }
});
test('rejects failing or incomplete implementation test accounting',()=>{
 for(const change of [{testsPassed:7,testsFailed:1},{testsExecuted:9},{testsExecuted:0}]){
  const r=fixture();Object.assign(r.implementation,change);assert.throws(()=>validate(r));
 }
});
test('rejects missing refinement links and surviving mutations',()=>{
 const a=fixture();a.refinement.proofObligations=[];assert.throws(()=>validate(a));
 const b=fixture();b.mutationControls[0].outcome='SURVIVED';assert.throws(()=>validate(b));
});
test('MODEL_ONLY is valid without compiler execution or mutation claims',()=>{
 const r=fixture();r.claim='MODEL_ONLY';r.mutationControls=[];
 r.implementation.compilerBinarySha256=null;r.implementation.testsExecuted=0;
 r.implementation.testsPassed=0;r.implementation.testsFailed=0;r.implementation.run=null;
 const result=validate(r);assert.equal(result.claim,'MODEL_ONLY');
 assert.equal(result.implementationTests,0);assert.equal(result.mutations,0);
 const bad=fixture();bad.claim='MODEL_ONLY';assert.throws(()=>validate(bad));
});
test('rejects empty proof obligations and sparse path/refinement/mutation arrays',()=>{
 const a=fixture();a.proof.expectedUnsat=0;a.proof.observedUnsat=0;
 a.proof.expectedSat=0;a.proof.observedSat=0;assert.throws(()=>validate(a));
 const b=fixture();b.implementation.source.paths=new Array(1);assert.throws(()=>validate(b));
 const c=fixture();c.refinement.proofObligations=new Array(1);assert.throws(()=>validate(c));
 const d=fixture();d.mutationControls=new Array(1);assert.throws(()=>validate(d));
});
test('rejects a mutation that does not change the targeted blob',()=>{
 const r=fixture();r.mutationControls[0].mutatedBlobSha256=r.mutationControls[0].originalBlobSha256;
 assert.throws(()=>validate(r),/invalid or surviving mutation control/);
});
test('mutation run must execute the distinct mutated source revision',()=>{
 const r=fixture();r.mutationControls[0].mutatedSource.commit='6'.repeat(40);
 assert.throws(()=>validate(r),/mutation run/);
});
test('MODEL_PLUS_IMPLEMENTATION_TESTS requires a real test count',()=>{
 const r=fixture();r.claim='MODEL_PLUS_IMPLEMENTATION_TESTS';r.mutationControls=[];
 r.implementation.testsExecuted=0;r.implementation.testsPassed=0;
 assert.throws(()=>validate(r));
});

test('JSON Schema agrees with all proof evidence tiers and mutation source binding',()=>{
 const schema=JSON.parse(readFileSync(new URL('../schemas/proof-implementation-receipt-v1.schema.json',import.meta.url),'utf8'));
 assert.equal(schema.properties.implementation.properties.testsExecuted.minimum,0);
 assert.equal(schema.properties.implementation.properties.run.oneOf.some(x=>x.type==='null'),true);
 assert.equal(schema.properties.proof.properties.expectedVerdicts.items.enum.includes('SAT'),true);
 assert.equal(schema.properties.mutationControls.items.required.includes('mutatedSource'),true);
 assert.equal(schema.properties.mutationControls.items.required.includes('originalBlobSha256'),true);
 assert.equal(schema.allOf.find(x=>x.if?.properties?.claim?.const==='MODEL_ONLY')
  .then.properties.implementation.properties.testsExecuted.const,0);
 assert.equal(schema.allOf.find(x=>x.if?.properties?.claim?.const==='MUTATION_SENSITIVE')
  .then.properties.mutationControls.minItems,1);
});

test('all nine backend identities are accepted only with matching source and compiler commit',()=>{
 for(const backend of ["java","rs","llvm","net","cranelift","wasm","js","forge","wasmtime"]){
  const r=fixture();r.implementation.backend=backend;
  const repo='atto-lang/atto-source.'+backend;
  r.implementation.source.repository=repo;r.implementation.run.repository=repo;
  r.mutationControls[0].mutatedSource.repository=repo;r.mutationControls[0].run.repository=repo;
  assert.equal(validate(r).backend,backend);
  const wrong=structuredClone(r);wrong.implementation.compilerCommit='9'.repeat(40);
  assert.throws(()=>validate(wrong),/backend, source repository and compiler commit/);
  r.implementation.source.repository='atto-lang/atto-source.unknown';
  assert.throws(()=>validate(r),/backend, source repository and compiler commit/);
 }
});
test('rejects mutations outside original manifest, unmapped invariant and unchanged source tree',()=>{
 for(const change of [
  r=>r.implementation.source.paths.shift(),
  r=>r.mutationControls[0].expectedInvariant='unmapped-invariant',
  r=>r.mutationControls[0].mutatedSource.treeSha=r.implementation.source.treeSha
 ]){const r=fixture();change(r);assert.throws(()=>validate(r),/mapped invariant/);}
});
test('rejects coercible non-string proof and mutation identifiers without invoking conversion',()=>{
 let invoked=false;const id={toString(){invoked=true;return 'apparently-valid';}};
 for(const change of [r=>r.proof.id=id,r=>r.mutationControls[0].id=id]){
  const r=fixture();change(r);assert.throws(()=>validate(r));assert.equal(invoked,false);
 }
});
test('schema and runtime share all nine backend names',()=>{
 const schema=JSON.parse(readFileSync(new URL('../schemas/proof-implementation-receipt-v1.schema.json',import.meta.url),'utf8'));
 assert.deepEqual(schema.properties.implementation.properties.backend.enum,["java","rs","llvm","net","cranelift","wasm","js","forge","wasmtime"]);
});
