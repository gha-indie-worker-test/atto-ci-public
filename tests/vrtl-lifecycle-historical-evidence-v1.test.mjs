import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const data = JSON.parse(readFileSync(new URL('../evidence/vrtl-lifecycle-historical-v1.json', import.meta.url), 'utf8'));
const sha = /^[0-9a-f]{40}$/;
const profiles = {rs:'wasm_guest',llvm:'native_aot_o0_o2',forge:'native_aot',java:'jvm_guest',js:'generated_esm',cranelift:'linked_native_aot'};
const expectedIds = {rs:1448702852,llvm:1448700962,forge:1448701874,java:1448697198,js:1448703338,cranelift:1448702554};
const all = ['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm'];
const positive = n => Number.isSafeInteger(n) && n > 0;
function check(d) {
  assert.equal(d.schema,'atto.vrtl-lifecycle-historical-observations.v1');
  assert.equal(d.scope,'restricted_scalar_lifecycle');
  assert.equal(d.qualification,'NOT_CERTIFIED');
  assert.equal(d.current_head_status,'NOT_ASSESSED');
  assert.equal(d.fixture_blob,'b2e900250142f1d2b0a05d503427c1da5e1d5aec');
  assert.deepEqual(d.observations.map(o=>o.backend).sort(),Object.keys(profiles).sort());
  assert.deepEqual([...new Set([...d.observations,...d.alternate_public_observations].map(o=>o.backend)),...d.unobserved_source_roles].sort(),all);
  assert.deepEqual(d.unqualified.slice().sort(),['current_head','merge_tree','whole_runtime','actor_isolation','zero_gc','java_native_aot','physical_device','full_backend_parity'].sort());
  const jobs = new Set();
  for(const o of d.observations) {
    assert.equal(o.repository,'atto-lang/atto-source.'+o.backend);
    assert.equal(o.repository_id,expectedIds[o.backend]);
    assert.equal(o.execution_profile,profiles[o.backend]);
    assert.equal(o.fixture_blob,d.fixture_blob);
    assert.match(o.source_commit,sha); assert.match(o.source_tree,sha);
    assert.equal(o.result,'HISTORICAL_TARGETED_PASS');
    assert.ok([o.run_id,o.job_id,o.runner_id,o.attempt,o.executed_steps,o.pr].every(positive));
    assert.ok(o.executed_steps >= 3);
    assert.ok(!jobs.has(o.job_id)); jobs.add(o.job_id);
    assert.ok(o.execution_step.length>0 && o.observed_marker.length>0);
    assert.match(o.fixture_path,/^(tests|fixtures)\/vrtl-lifecycle\/lifecycle\.atto$/);
  }
  // Source-owned observations and alternate-carrier jobs are intentionally
  // separate: a carrier job's head is NOT the tested compiler's head.
  const alternate = {
    net: {id:1448702222,pr:462,profile:'dotnet_native_aot',path:'contracts/atto-parity-v1/vrtl_lifecycle.atto',carrier:'e38d7e8e38f8faabfc477bd5352d0a19f9ee84ab',workflow:'3fc675e0aac7d5d711fbc872b498f9b113e46aa5',run:46543598988},
    llvm: {id:1448700962,pr:1228,profile:'native_aot_o0_o2',path:'tests/vrtl-lifecycle/lifecycle.atto',carrier:'691f5bb58f9b7f345ceca90c13c56e1f1167cff5',workflow:'9693a6893932fd97e98545283880eecec0ad1820',run:46544069759},
    forge: {id:1448701874,pr:439,profile:'native_aot',path:'fixtures/vrtl-lifecycle/lifecycle.atto',carrier:'691f5bb58f9b7f345ceca90c13c56e1f1167cff5',workflow:'9693a6893932fd97e98545283880eecec0ad1820',run:46544069759},
    cranelift: {id:1448702554,pr:312,profile:'linked_native_aot',path:'tests/vrtl-lifecycle/lifecycle.atto',carrier:'691f5bb58f9b7f345ceca90c13c56e1f1167cff5',workflow:'9693a6893932fd97e98545283880eecec0ad1820',run:46544069759}
  };
  assert.deepEqual(d.alternate_public_observations.map(o=>o.backend).sort(),Object.keys(alternate).sort());
  for(const o of d.alternate_public_observations) {
    const p=alternate[o.backend];
    assert.equal(o.repository,'atto-lang/atto-source.'+o.backend);
    assert.equal(o.repository_id,p.id);
    assert.equal(o.pr,p.pr);
    assert.equal(o.execution_profile,p.profile);
    assert.equal(o.fixture_path,p.path);
    assert.equal(o.fixture_blob,d.fixture_blob);
    assert.match(o.source_commit,sha);
    assert.match(o.source_tree,sha);
    assert.notEqual(o.source_commit,o.carrier_commit);
    assert.notEqual(o.repository_id,o.carrier_repository_id);
    assert.equal(o.carrier_repository,'ores-data-platform/atto-ci');
    assert.equal(o.carrier_repository_id,1459286271);
    assert.equal(o.carrier_commit,p.carrier);
    assert.equal(o.carrier_workflow_blob,p.workflow);
    assert.equal(o.carrier_workflow_path,'.github/workflows/probe.yml');
    assert.equal(o.transport,'anonymous_public_git_fetch');
    assert.equal(o.run_id,p.run);
    assert.ok([o.job_id,o.runner_id,o.attempt,o.successful_steps,o.source_blob_count].every(positive));
    assert.ok(o.successful_steps>=5);
    assert.ok(!jobs.has(o.job_id)); jobs.add(o.job_id);
    assert.ok(o.execution_step.length>0);
    if(o.backend==='cranelift') {
      assert.equal(o.observed_marker,'VRTL_CRANELIFT_AOT name=fixture result=42 objects=3 stack_kib=256');
      assert.equal(o.test_summary,'3 passed; 0 failed; 0 ignored; 167 filtered out');
    } else {
      assert.match(o.observed_marker,/fixture_checks=13 matrix_cases=36 .*failures=0$|fixture_checks=13 matrix_cases=36 failures=0$/);
    }
    assert.equal(o.result,'HISTORICAL_TARGETED_PASS');
  }
  // Separate profile observations: a derived positive or native rejection
  // must never replace a canonical positive observation or widen its scope.
  const extra = d.additional_profile_observations;
  assert.deepEqual(extra.map(o=>o.backend).sort(),['java','net','rs']);
  const tuples = {
    java: [1448697198,2164,'b580d2eaba86660f2559c58c16220623e231d2a9','165c5674e2d2e1e8ba02f802e86ac06ede4ab544',4552,'8e7338667f24e4d3543d513fa92a126749778bec','066b20b8b4da51fe8279a661711c6ed532fef8eb',46555489041,142329354695,1000001689,7],
    rs: [1448702852,undefined,'3178f3cd8ac673f487a2ffc79fd704cd3729f0c5','5dc14709fbaf81e95bee1693643fff41ea450f12',1847,'73d3e0a5e91abf039970c3724fd0742711c42bfc','bdd7219a953fbc78211dd6613876fe1d3d40a909',46554955865,142327571186,1000001686,5],
    net: [1448702222,462,'fbcd13a1000b04fb69a4e13085359218f46b4ec4','8ebf3677e0b5e5c93b24a9276bf910199696af29',2042,'bc32b8024eb2c97cbcd54fdcd38f780d493cad33','28f5444375cb5547007129b8d6272f61edb4e49b',46555726562,142330167097,1000001693,9]
  };
  for (const o of extra) {
    assert.deepEqual([o.repository_id,o.pr,o.source_commit,o.source_tree,o.source_blob_count,o.carrier_commit,o.carrier_workflow_blob,o.run_id,o.job_id,o.runner_id,o.successful_steps],tuples[o.backend]);
    assert.equal(o.repository,'atto-lang/atto-source.'+o.backend);
    assert.equal(o.carrier_repository,'ores-data-platform/atto-ci');
    assert.equal(o.carrier_repository_id,1459286271);
    assert.equal(o.attempt,1);
    assert.equal(o.fixture_blob,d.fixture_blob);
    assert.equal(o.fixture_path,o.backend==='net'?'contracts/atto-parity-v1/vrtl_lifecycle.atto':'tests/vrtl-lifecycle/lifecycle.atto');
    assert.equal(o.zero_gc,'NOT_CERTIFIED');
    assert.ok(!jobs.has(o.job_id)); jobs.add(o.job_id);
    if(o.backend==='java'){
      assert.equal(o.execution_profile,'derived_strict_i32_static_native_aot');
      assert.equal(o.input_relation,'derived_not_byte_identical');
      assert.equal(o.execution_step,'Execute derived strict i32 guest Native Image');
      assert.equal(o.derived_source_sha256,'7675db765740667f2363737e3b3d00c00368f22233bab129ae74f5dd63e1385c');
      assert.equal(o.classfile_sha256,'26d61fe2d0be664d64c1859382fb684d59e1da371fe3464c04366cdbde108390');
      assert.equal(o.native_guest_sha256,'c1eef8c1674da456f4e53a3ba3bafef6b018507b01e759fd52c780554ed968c8');
      assert.deepEqual([o.fixture_checks,o.matrix_cases,o.negative_admissions,o.verified_methods],[13,36,2,3]);
      assert.equal(o.result,'HISTORICAL_DERIVED_TARGETED_PASS');
      assert.equal(o.canonical_int_native_aot,'NOT_CERTIFIED');
    } else if(o.backend==='rs'){
      assert.equal(o.execution_profile,'rust_native_strict_aot');
      assert.equal(o.input_relation,'canonical_fixture_plus_entry');
      assert.equal(o.execution_step,'Execute native positive control and classify canonical lifecycle admission');
      assert.equal(o.positive_control_exit,42);
      assert.equal(o.diagnostic,'syntax_error at byte 783: unsupported token');
      assert.equal(o.result,'HISTORICAL_COMPILER_REJECTED');
      assert.equal(o.canonical_int_native_aot,'NOT_EXECUTED');
      assert.equal(o.fixture_checks,undefined);
      assert.equal(o.matrix_cases,undefined);
    } else {
      assert.equal(o.execution_profile,'dotnet_native_aot');
      assert.equal(o.input_relation,'canonical_fixture_plus_entry_and_matrix');
      assert.equal(o.execution_step,'Execute exact lifecycle and matrix on child');
      assert.deepEqual([o.fixture_checks,o.matrix_cases,o.negative_admissions,o.admission_guest_result],[13,36,1,42]);
      assert.equal(o.result,'HISTORICAL_TARGETED_PASS');
      assert.equal(o.canonical_int_native_aot,'SCOPED_OBSERVED');
    }
  }
}
test('seven compiler roles with source-owned and alternate historical observations, eleven source roles, no qualification',()=>check(data));
for(const [name, mutate] of [
  ['missing runner',d=>d.observations[0].runner_id=0],
  ['zero steps',d=>d.observations[0].executed_steps=0],
  ['different source blob',d=>d.observations[0].fixture_blob='0'.repeat(40)],
  ['duplicate backend',d=>d.observations[0]=d.observations[1]],
  ['runtime profile inflation',d=>d.observations.find(o=>o.backend==='java').execution_profile='native_aot'],
  ['current head inflation',d=>d.current_head_status='PASS'],
  ['qualification inflation',d=>d.qualification='CERTIFIED'],
  ['missing unobserved role',d=>d.unobserved_source_roles.pop()],
  ['missing zero-GC boundary',d=>d.unqualified=d.unqualified.filter(x=>x!=='zero_gc')],
  ['identity substitution',d=>d.observations[0].repository_id=1],
  ['symbolic commit',d=>d.observations[0].source_commit='main'],
  ['duplicated job',d=>d.observations[0].job_id=d.observations[1].job_id]
]) test('reject '+name,()=>{const d=structuredClone(data);mutate(d);assert.throws(()=>check(d));});
test('reject Cranelift JIT substitution for linked AOT',()=>{const d=structuredClone(data);d.observations.find(o=>o.backend==='cranelift').execution_profile='jit';assert.throws(()=>check(d));});
test('reject generated JS as native AOT',()=>{const d=structuredClone(data);d.observations.find(o=>o.backend==='js').execution_profile='native_aot';assert.throws(()=>check(d));});

for (const [name,mutate] of [
  ['alternate zero runner',o=>o.runner_id=0],
  ['alternate zero successful steps',o=>o.successful_steps=0],
  ['alternate carrier substituted for compiler head',o=>o.source_commit=o.carrier_commit],
  ['alternate source repository substituted for carrier',o=>o.carrier_repository_id=o.repository_id],
  ['alternate workflow substituted',o=>o.carrier_workflow_blob='0'.repeat(40)],
  ['alternate private transfer claimed',o=>o.transport='private_mirror'],
  ['alternate wrong run',o=>o.run_id=1],
  ['alternate no guest result',o=>o.observed_marker='NOT_EXECUTED'],
  ['alternate .NET JIT substitution',o=>o.execution_profile='jit'],
  ['alternate fixture drift',o=>o.fixture_blob='0'.repeat(40)]
]) test('reject '+name,()=>{const d=structuredClone(data);mutate(d.alternate_public_observations[0]);assert.throws(()=>check(d));});
test('reject alternate Cranelift JIT substitution',()=>{const d=structuredClone(data);d.alternate_public_observations.find(o=>o.backend==='cranelift').execution_profile='jit';assert.throws(()=>check(d));});
test('reject alternate Cranelift test summary inflation',()=>{const d=structuredClone(data);d.alternate_public_observations.find(o=>o.backend==='cranelift').test_summary='170 passed';assert.throws(()=>check(d));});

for(const [name,backend,mutate] of [
 ['derived Java promoted to canonical','java',o=>o.canonical_int_native_aot='SCOPED_OBSERVED'],
 ['derived Java falsely byte-identical','java',o=>o.input_relation='canonical_fixture_plus_entry'],
 ['derived source digest substituted','java',o=>o.derived_source_sha256='0'.repeat(64)],
 ['derived Java method count inflated','java',o=>o.verified_methods=4],
 ['derived Java native image digest substituted','java',o=>o.native_guest_sha256='0'.repeat(64)],
 ['Rust rejection promoted to execution','rs',o=>o.result='HISTORICAL_TARGETED_PASS'],
 ['Rust positive-control substituted for lifecycle','rs',o=>o.fixture_checks=13],
 ['Rust diagnostic substituted','rs',o=>o.diagnostic='unknown'],
 ['NET stale head substitution','net',o=>o.source_commit='f0e39b7707ffa29e8e1d72dec7a84b2367d20c37'],
 ['NET wrong job','net',o=>o.job_id=142330166638],
 ['NET zero steps','net',o=>o.successful_steps=0],
 ['NET zero-GC inflation','net',o=>o.zero_gc='CERTIFIED'],
 ['NET carrier tree substitution','net',o=>o.source_tree=o.carrier_commit],
 ['NET matrix inflation','net',o=>o.matrix_cases=37]
]) test('reject '+name,()=>{const d=structuredClone(data);mutate(d.additional_profile_observations.find(o=>o.backend===backend));assert.throws(()=>check(d));});
