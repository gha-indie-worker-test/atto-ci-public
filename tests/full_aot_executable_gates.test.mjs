import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitBlobSha, validateContract } from '../bin/full-aot-execution-model.mjs';
import { requireLinuxX64Elf, expectedProcessExit } from '../bin/full-aot-native-elf.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(readFileSync(resolve(root, 'contracts/full-aot-executable-gates-v1.json'), 'utf8'));
const clone = () => structuredClone(manifest);

test('nine source-only full-AOT fixture cases are pinned by Git blob SHA', () => {
  const cases = validateContract(manifest);
  assert.equal(cases.length, 9);
  for (const c of cases) {
    const bytes = readFileSync(resolve(root, c.fixture));
    assert.equal(gitBlobSha(bytes), c.git_blob_sha, c.id + ': expected Git blob hash mismatch');
  }
});

test('all eight profiles remain explicitly unexecuted', () => {
  assert.deepEqual(Object.keys(manifest.profiles).sort(),
    ['forge-native', 'graal-native-image', 'llvm-native',
     'net-native', 'rust-source-wasm', 'wasm-precompiled', 'rust-native', 'cranelift-native'].sort());
  assert.ok(Object.values(manifest.profiles).every(p => p.status === 'not_executed'));
});

test('source-only status cannot be forged into a guest pass', () => {
  for (const mutation of [
    m => { m.status = 'PASSED_ALL_BACKENDS'; },
    m => { m.profiles['llvm-native'].status = 'passed'; },
    m => { m.cases[0].status = 'passed'; },
    m => { m.profiles['rust-source-wasm'].full_native_aot = true; },
    m => { m.profiles['wasm-precompiled'].runtime_engine_jit = 'allowed'; },
  ]) {
    const altered = clone();
    mutation(altered);
    assert.throws(() => validateContract(altered));
  }
});

test('rejects duplicate, unpinned, dangerous and mislabeled cases', () => {
  for (const mutation of [
    m => { m.cases[1].id = m.cases[0].id; },
    m => { m.cases[1].fixture = m.cases[0].fixture; },
    m => { m.cases[0].git_blob_sha = '0'.repeat(39); },
    m => { m.cases[0].fixture = 'fixtures/../../stolen.atto'; },
    m => { m.cases[0].must_have_zero_imports = false; },
    m => { m.cases[0].expected_main_i64 = '9223372036854775808'; },
    m => { m.cases[4].kind = 'compiled_guest'; },
    m => { delete m.required_evidence; },
  ]) {
    const altered = clone();
    mutation(altered);
    assert.throws(() => validateContract(altered));
  }
});

test('executor refuses unpinned invocation and cannot fake a pass', () => {
  const result = spawnSync(process.execPath,
    [resolve(root, 'bin/run-full-aot-executable-gates.mjs')], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /all required|are all required|required/i);
  assert.doesNotMatch(result.stdout, /"result"\s*:\s*"passed"/);
});

test('executor refuses unsupported native AOT adapter before claiming success', () => {
  const sha = 'a'.repeat(40);
  const result = spawnSync(process.execPath,
    [resolve(root, 'bin/run-full-aot-executable-gates.mjs'),
      '--profile', 'net-native',
      '--attoc', '/tmp/attoc-does-not-exist',
      '--source-repo', '/tmp/atto-source-not-present',
      '--checkout-head', sha,
      '--source-head', sha,
      '--source-tree', sha,
      '--receipt', '/tmp/atto-no-proof.json'],
    { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no executable adapter yet/i);
  assert.doesNotMatch(result.stdout, /passed/i);
});


test('subset mode refuses an original-tree assertion without the exact source blob lock', () => {
  const sha = 'a'.repeat(40);
  const result = spawnSync(process.execPath,
    [resolve(root, 'bin/run-full-aot-executable-gates.mjs'),
      '--profile', 'rust-source-wasm',
      '--attoc', '/tmp/no-attoc',
      '--source-repo', '/tmp/no-repo',
      '--checkout-head', sha,
      '--source-head', sha,
      '--source-tree', sha,
      '--source-original-tree', sha,
      '--receipt', '/tmp/no-atto-proof.json'],
    { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /both original source tree and exact source-blob lock/i);
  assert.doesNotMatch(result.stdout, /passed/i);
});

test('native ELF header sanity rejects wrong class, machine, object, entry and bounds', () => {
  const elf = Buffer.alloc(128);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]).copy(elf);
  elf.writeUInt16LE(2,16); elf.writeUInt16LE(62,18); elf.writeUInt32LE(1,20);
  elf.writeBigUInt64LE(0x400078n,24); elf.writeBigUInt64LE(64n,32);
  elf.writeUInt16LE(64,52); elf.writeUInt16LE(56,54); elf.writeUInt16LE(1,56);
  elf.writeUInt32LE(1,64); elf.writeUInt32LE(5,68);
  elf.writeBigUInt64LE(0x400000n,80); elf.writeBigUInt64LE(128n,96);
  elf.writeBigUInt64LE(128n,104);
  assert.doesNotThrow(() => requireLinuxX64Elf(elf));
  for (const mutate of [
    b => {b[4]=1;}, b => b.writeUInt16LE(183,18), b => b.writeUInt16LE(1,16),
    b => b.writeBigUInt64LE(0n,24), b => b.writeBigUInt64LE(999n,32),
    b => b.writeUInt32LE(4,68), b => b.writeBigUInt64LE(999n,96),
    b => b.writeBigUInt64LE(0x400080n,24)
  ]) { const b=Buffer.from(elf); mutate(b); assert.throws(()=>requireLinuxX64Elf(b)); }
  assert.throws(()=>requireLinuxX64Elf(elf.subarray(0,32)));
});

test('native exit oracle never truncates a full i64 into a misleading pass', () => {
  for (const n of ['0','42','55','255']) assert.equal(expectedProcessExit(n), Number(n));
  for (const n of ['256','298','-1','042','+42','9223372036854775807',42])
    assert.throws(()=>expectedProcessExit(n));
});

test('native receipt completion exhaustively rejects missing or substituted cases', async () => {
  const {requireCompleteNativeCases} = await import('../bin/full-aot-native-completion.mjs');
  const cases = validateContract(manifest);
  const good = cases.map((c,i) => c.kind === 'compiled_guest' ?
    {id:c.id,result:'passed',source_blob_sha:c.git_blob_sha,source_sha256:'a'.repeat(64),
     artifact_sha256:String(i+1).repeat(64),guest_executed:true,deterministic:true,
     artifact_format:'ELF64-x86_64',process_exit:Number(c.expected_main_i64)} :
    {id:c.id,result:'passed',source_blob_sha:c.git_blob_sha,guest_executed:false,
     no_artifact:true,diagnostic_code:'E_UNSUPPORTED'});
  // 3 states per case: absent, substituted source, correct. Exactly one accepts.
  let accepted=0;
  for(let state=0;state<3**cases.length;state++){
    let n=state;
    const witness=[];
    for(const r of good){
      const digit=n%3;n=Math.floor(n/3);
      if(digit===1) witness.push({...r,source_blob_sha:'0'.repeat(40)});
      if(digit===2) witness.push({...r});
    }
    if(state===3**cases.length-1){
      assert.doesNotThrow(()=>requireCompleteNativeCases(cases,witness));accepted++;
    }else assert.throws(()=>requireCompleteNativeCases(cases,witness));
  }
  assert.equal(accepted,1);
  for(let i=0;i<good.length;i++) for(let j=0;j<good.length;j++) if(i!==j){
    const duplicate=structuredClone(good);duplicate[i]=duplicate[j];
    assert.throws(()=>requireCompleteNativeCases(cases,duplicate));
  }
  for(const mutate of [
    x=>{x[0].process_exit+=256;},x=>{x[0].guest_executed=false;},
    x=>{x[0].deterministic=false;},x=>{x[0].artifact_sha256=x[1].artifact_sha256;},
    x=>{x[4].artifact_sha256='f'.repeat(64);},x=>{x[4].no_artifact=false;},
    x=>{x[4].diagnostic_code='';},x=>{x[0].artifact_sha256='0'.repeat(64);}
  ]) {const copy=structuredClone(good);mutate(copy);assert.throws(()=>requireCompleteNativeCases(cases,copy));}
});

test('Forge observes exact full-i64 stdout, not the process exit byte', async () => {
  const {requireForgeGuestOutput} = await import('../bin/full-aot-forge-output.mjs');
  for(let n=-32768;n<=32767;n++){
    const expected=String(n);
    assert.equal(requireForgeGuestOutput(expected,0,expected+'\n',''),expected);
    assert.throws(()=>requireForgeGuestOutput(expected,0,String(n+256)+'\n',''));
    assert.throws(()=>requireForgeGuestOutput(expected,1,expected+'\n',''));
  }
  for(const n of ['-9223372036854775808','9223372036854775807']){
    assert.equal(requireForgeGuestOutput(n,0,n+'\n',''),n);
    for(const out of [n,n+'\n\n',' '+n+'\n',n+'\r\n',n+'\nextra'])
      assert.throws(()=>requireForgeGuestOutput(n,0,out,''));
    assert.throws(()=>requireForgeGuestOutput(n,0,n+'\n','E_FAILURE'));
  }
  for(const n of ['-9223372036854775809','9223372036854775808','-0','00','+42',' 42','42.0','1e2'])
    assert.throws(()=>requireForgeGuestOutput(n,0,n+'\n',''));
});

test('native completion keeps Forge stdout and LLVM exit profiles distinct', async () => {
  const {requireCompleteNativeCases} = await import('../bin/full-aot-native-completion.mjs');
  const cases=validateContract(manifest);
  const good=cases.map((c,i)=>c.kind==='compiled_guest'?
    {id:c.id,result:'passed',source_blob_sha:c.git_blob_sha,source_sha256:'a'.repeat(64),
     artifact_sha256:String(i+1).repeat(64),guest_executed:true,deterministic:true,
     artifact_format:'ELF64-x86_64',process_exit:0,main_i64:c.expected_main_i64,
     generated_cpp_sha256:'b'.repeat(64)}:
    {id:c.id,result:'passed',source_blob_sha:c.git_blob_sha,guest_executed:false,
     no_artifact:true,diagnostic_code:'E_UNSUPPORTED'});
  assert.doesNotThrow(()=>requireCompleteNativeCases(cases,good,'forge-native'));
  assert.throws(()=>requireCompleteNativeCases(cases,good,'llvm-native'));
  assert.throws(()=>requireCompleteNativeCases(cases,good,'net-native'));
  for(const mutate of [
    x=>{x[0].process_exit=42;}, x=>{x[0].main_i64='298';},
    x=>{delete x[0].generated_cpp_sha256;}, x=>{x[0].artifact_sha256=x[1].artifact_sha256;},
    x=>{x[4].main_i64='42';}, x=>{x[4].generated_cpp_sha256='b'.repeat(64);}
  ]){const copy=structuredClone(good);mutate(copy);assert.throws(()=>requireCompleteNativeCases(cases,copy,'forge-native'));}
});

test('profile identity cannot be swapped, omitted or relabeled as native AOT', () => {
  for (const name of Object.keys(manifest.profiles)) {
    for (const mutate of [
      m => { delete m.profiles[name]; },
      m => { m.profiles['unknown-native'] = m.profiles[name]; delete m.profiles[name]; },
      m => { m.profiles[name].backend = 'other'; },
      m => { m.profiles[name].artifact_kind = 'native-host-runtime'; },
      m => { m.profiles[name].full_native_aot = !m.profiles[name].full_native_aot; },
      m => { m.profiles[name].runtime_engine_jit = 'allowed'; },
      m => { m.profiles[name].status = 'passed'; },
    ]) {
      const altered = clone(); mutate(altered);
      assert.throws(() => validateContract(altered), name);
    }
  }
});

test('new native targets remain unexecuted until real adapters exist', () => {
  const sha = 'a'.repeat(40);
  for (const profile of ['rust-native','cranelift-native']) {
    const result = spawnSync(process.execPath,
      [resolve(root, 'bin/run-full-aot-executable-gates.mjs'),
       '--profile', profile, '--attoc', '/tmp/no-attoc',
       '--source-repo', '/tmp/no-repo', '--checkout-head', sha,
       '--source-head', sha, '--source-tree', sha, '--receipt', '/tmp/no-proof.json'],
      {encoding:'utf8'});
    assert.equal(result.status, 1, profile);
    assert.match(result.stderr, /no executable adapter yet/i);
    assert.doesNotMatch(result.stdout, /passed/i);
  }
});

test('all nine canonical fixture identities and expected results remain pinned', () => {
  let rejected=0;
  for(let i=0;i<manifest.cases.length;i++){
    for(const mutate of [
      c=>{c.id='substitute-'+c.id;},
      c=>{c.feature_id='unrelated-feature';},
      c=>{c.fixture=c.fixture.replace(/\.atto$/, '-other.atto');},
      c=>{c.git_blob_sha='a'.repeat(40);},
      c=>{c.expected_main_i64='999';},
    ]){
      const m=clone(); mutate(m.cases[i]);
      assert.throws(()=>validateContract(m)); rejected++;
    }
  }
  assert.equal(rejected,45);
  for(const field of manifest.required_evidence){
    const m=clone();m.required_evidence=m.required_evidence.filter(x=>x!==field);
    assert.throws(()=>validateContract(m));
    const replacement=clone();replacement.required_evidence[replacement.required_evidence.indexOf(field)]='irrelevant';
    assert.throws(()=>validateContract(replacement));
  }
  const reorder=clone();reorder.cases.reverse();reorder.required_evidence.reverse();
  assert.doesNotThrow(()=>validateContract(reorder));
});
