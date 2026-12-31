import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {validateOptimizationEvidence as validate} from '../src/optimization-evidence-v2.mjs';
const h='1'.repeat(40),d='a'.repeat(64),d2='b'.repeat(64);
const sample=backend=>({
 schemaVersion:2,status:'MEASURED',backend,compilerCommit:h,compilerBinarySha256:d,
 targetTriple:'x86_64-unknown-linux-gnu',profile:'release',
 workload:{id:'scalar-add-v1',sourceSha256:d,fixtureSha256:d2,expectedOutputSha256:d,
  warmupIterations:20,sampleCount:5},
 environment:{os:'linux',cpu:'x86_64-v3',coreCount:8,frequencyPolicy:'performance-governor'},
 measurements:{compileTimeNs:100000,firstExecutionNs:50000,steadyStateLatencyNs:[10,11,9,10,10],
  throughputOpsPerSec:[100000,101000,99000,100500,100200],allocationsBytesPerOp:[0,0,0,0,0],
  codeSizeBytes:4096,peakResidentBytes:1048576},
 correctness:{status:'PASS',stdoutSha256:d,negativeCasesExecuted:4,negativeCasesPassed:4},
 evidence:{workflowRepository:'atto-lang/atto-platform-conformance',workflowRunId:12,
  runAttempt:1,jobId:34,executedSteps:9,status:'completed',conclusion:'success'}
});
test('accepts structurally complete measurements for all six Atto backends',()=>{
 for(const backend of ['java','llvm','net','wasm','forge','cranelift']){
  const x=validate(sample(backend));assert.equal(x.performanceClaimCertified,false);
  assert.equal(x.authenticated,false);assert.equal(x.sampleCount,5);
 }
});
test('rejects under-sampled or un-warmed performance claims',()=>{
 for(const mutate of [r=>r.workload.sampleCount=4,r=>r.workload.warmupIterations=0]){
  const r=sample('cranelift');mutate(r);assert.throws(()=>validate(r),/MEASURED/);
 }
});
test('rejects non-comparable fixture or compiler outputs',()=>{
 const a=sample('llvm');a.correctness.stdoutSha256='c'.repeat(64);
 assert.throws(()=>validate(a),/output digest/);
 const b=sample('forge');b.measurements.steadyStateLatencyNs=[1,2];
 assert.throws(()=>validate(b),/latency/);
});
test('rejects missing execution, zero-step jobs and failed negative controls',()=>{
 for(const mutate of [r=>r.evidence.executedSteps=0,r=>r.evidence.conclusion='failure',
  r=>r.correctness.negativeCasesPassed=3,r=>r.correctness.status='NOT_RUN']){
  const r=sample('net');mutate(r);assert.throws(()=>validate(r));
 }
});
test('rejects proxied receipts and sample arrays before invoking proxy traps',()=>{
 const receipt=new Proxy(sample('cranelift'),{});assert.throws(()=>validate(receipt));
 let traps=0;
 const hostile=new Proxy([1,2,3,4,5],{getOwnPropertyDescriptor(){traps++;throw Error('trap executed');}});
 const r=sample('llvm');r.measurements.steadyStateLatencyNs=hostile;
 assert.throws(()=>validate(r));assert.equal(traps,0);
});
test('rejects forged/proxy-style and unknown extension fields through exact-key shape',()=>{
 const r=sample('java');r.extra='do-not-accept';assert.throws(()=>validate(r));
 const s=sample('wasm');s.workload.sampleCount=10001;assert.throws(()=>validate(s));
});

test('rejects sparse sample arrays and zero negative-control coverage',()=>{
 const sparse=sample('cranelift');sparse.measurements.steadyStateLatencyNs=new Array(5);
 assert.throws(()=>validate(sparse),/dense array/);
 const noNegatives=sample('llvm');noNegatives.correctness.negativeCasesExecuted=0;
 noNegatives.correctness.negativeCasesPassed=0;assert.throws(()=>validate(noNegatives),/negative controls/);
});

test('keeps not-measured and simulated-only evidence distinct from native measurements',()=>{
 const r=sample('llvm');r.status='NOT_MEASURED';r.workload.sampleCount=0;
 r.measurements.steadyStateLatencyNs=[];r.measurements.throughputOpsPerSec=[];
 r.measurements.allocationsBytesPerOp=[];r.measurements.compileTimeNs=null;
 r.measurements.firstExecutionNs=null;r.measurements.codeSizeBytes=null;
 r.measurements.peakResidentBytes=null;r.correctness.status='NOT_RUN';r.correctness.stdoutSha256=null;
 assert.equal(validate(r).performanceClaimCertified,false);
 const forged=sample('llvm');forged.status='NOT_MEASURED';forged.workload.sampleCount=0;
 forged.measurements.steadyStateLatencyNs=[];forged.measurements.throughputOpsPerSec=[];
 forged.measurements.allocationsBytesPerOp=[];forged.measurements.compileTimeNs=123;
 forged.measurements.firstExecutionNs=null;forged.measurements.codeSizeBytes=null;
 forged.measurements.peakResidentBytes=null;forged.correctness.status='NOT_RUN';forged.correctness.stdoutSha256=null;
 assert.throws(()=>validate(forged),/null metrics/);
 const s=sample('forge');s.status='SIMULATED_ONLY';s.correctness.status='NOT_RUN';
 assert.equal(validate(s).status,'SIMULATED_ONLY');
});

test('JSON Schema mirrors measured and not-measured runtime admission',()=>{
 const schema=JSON.parse(readFileSync(new URL('../schemas/optimization-evidence-v2.schema.json',import.meta.url),'utf8'));
 assert.deepEqual(schema.properties.backend.enum,['java','llvm','net','wasm','forge','cranelift']);
 const measured=schema.allOf.find(x=>x.if?.properties?.status?.const==='MEASURED');
 assert.equal(measured.then.properties.workload.properties.sampleCount.minimum,5);
 assert.equal(measured.then.properties.correctness.properties.negativeCasesExecuted.minimum,1);
 assert.equal(measured.then.properties.measurements.properties.codeSizeBytes.minimum,1);
 assert.equal(measured.then.properties.measurements.properties.steadyStateLatencyNs.minItems,5);
 // NOT_MEASURED is admitted by two allOf entries: one pins sampleCount to 0,
 // the other nulls the metric fields. Select each by its then-clause shape.
 const zeroSample=schema.allOf.find(x=>x.if?.properties?.status?.const==='NOT_MEASURED'&&x.then?.properties?.workload?.properties?.sampleCount?.const===0);
 assert.ok(zeroSample,'NOT_MEASURED zero-sample admission entry exists');
 const unmeasured=schema.allOf.find(x=>x.if?.properties?.status?.const==='NOT_MEASURED'&&x.then?.properties?.measurements);
 assert.equal(unmeasured.then.properties.measurements.properties.compileTimeNs.type,'null');
 assert.equal(unmeasured.then.properties.measurements.properties.steadyStateLatencyNs.maxItems,0);
 assert.equal(unmeasured.then.properties.correctness.properties.stdoutSha256.type,'null');
});
