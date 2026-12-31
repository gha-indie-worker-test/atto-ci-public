import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadParityIndex, validateParityIndex} from '../lib/eleven-backend-parity-v1.mjs';
const commonIndex=loadParityIndex();
validateParityIndex(commonIndex);
function parseInventory(raw) {
  const parsed=JSON.parse(raw);
  if(raw!==JSON.stringify(parsed,null,2)+'\n') throw Error('noncanonical or duplicate-key inventory');
  return parsed;
}
const rawInventory=readFileSync(new URL('../contracts/tier1-backend-parity-v1.json',import.meta.url),'utf8');
const inventory=parseInventory(rawInventory);
function validate(m) {
  const backends = ['java','rs','llvm','net','cranelift','wasm','js','forge','wasmtime','hdl','realtime'];
  const features = ['checked-arithmetic','ownership','flattened-storage','suspension-effects','cancellation','observable-effects','compiled-guest','strict-native-aot','zero-guest-gc','deterministic-scheduling','bounded-execution','rtl-synthesis','rtl-equivalence','browser-worker-isolation','javascript-interop'];
  const exact = (a,b) => Array.isArray(a) && a.length===b.length && new Set(a).size===b.length && b.every(x=>a.includes(x));
  if (!m || !exact(Object.keys(m),['schema','purpose','policy','lanes','features','cells']) ||
      typeof m.purpose!=='string'||!m.purpose.trim() ||
      !m.policy||!exact(Object.keys(m.policy),['initialStatus','nativeAotSeparate','guestGcSeparateFromHostGc','independentArtifactIdentity','commonIndex']) ||
      !Array.isArray(m.lanes)||!Array.isArray(m.features)||!Array.isArray(m.cells)) throw Error('invalid inventory shape');
  if (m.schema !== 'atto.tier1-parity-inventory.v1' ||
      m.policy?.initialStatus !== 'NOT_EXECUTED' ||
      m.policy?.nativeAotSeparate !== true ||
      m.policy?.guestGcSeparateFromHostGc !== true ||
      m.policy?.independentArtifactIdentity !== true || m.policy?.commonIndex !== 'contracts/eleven-backend-parity-v1/index.json') throw Error('invalid policy');
  if (!exact(m.lanes.map(x=>x.id),backends) || !exact(m.features.map(x=>x.id),features)) throw Error('invalid inventory axes');
  const artifacts = ['native-image','closed-wasm-module','linked-native-guest','native-aot','linked-native-guest','closed-wasm-module','emitted-esm','linked-native-guest','precompiled-wasm-guest','emitted-systemverilog','native-guest-required-not-implemented'];
  const roles = ['jvm','wasm-emitter','native-compiler','clr','native-codegen','wasm-integration','esm-transpiler','native-compiler','wasm-runtime','hardware-compiler','realtime-compiler-bootstrap'];
  const boundaries = {
  "java": "JVM and GraalVM AOT; soft real-time, separate host GC",
  "llvm": "Native execution, ownership, performance; independent hard-RT evidence",
  "net": "Full Native AOT; no CLR/JIT-only credit",
  "wasm": "Browser workers and isolation; no native AOT credit",
  "forge": "Independent native compiler and runtime; separate JIT/AOT",
  "cranelift": "Fast compilation and native code generation",
  "rs": "Memory safety and tooling; Wasm artifact distinct from native AOT",
  "js": "JS interoperability and emitted ESM; no native AOT credit",
  "hdl": "Synthesizable subset only; no dynamic actor runtime",
  "realtime": "Bootstrap only; deterministic scheduling and bounded execution targets",
  "wasmtime": "Runtime-only companion; no independent compiler credit"
};
  const gates = {
  "deterministic-scheduling": [
    "realtime"
  ],
  "bounded-execution": [
    "llvm",
    "realtime"
  ],
  "rtl-synthesis": [
    "hdl"
  ],
  "rtl-equivalence": [
    "hdl"
  ],
  "browser-worker-isolation": [
    "wasm"
  ],
  "javascript-interop": [
    "js"
  ]
};
  for(const f of m.features) {
    if(Object.hasOwn(gates,f.id)) {if(!exact(f.targetLanes,gates[f.id])) throw Error('target scope mismatch');}
    else if(Object.hasOwn(f,'targetLanes')) throw Error('portable gate cannot narrow');
    if(typeof f.fixtureFamily!=='string'||!f.fixtureFamily.trim()||typeof f.acceptance!=='string'||!f.acceptance.trim()) throw Error('missing acceptance');
    if(!exact(Object.keys(f),Object.hasOwn(gates,f.id)?['id','targetLanes','fixtureFamily','acceptance']:['id','fixtureFamily','acceptance'])) throw Error('unexpected feature field');
  }
  for (const l of m.lanes) {
    const i=backends.indexOf(l.id);
    // atto-runtime.wasm was renamed from atto-source.wasm (runtime host, not a compiler).
    if(l.repository !== (l.id==='wasm' ? 'atto-lang/atto-runtime.wasm' : 'atto-lang/atto-source.'+l.id) || l.artifact!==artifacts[i] || l.role!==roles[i]) throw Error('backend identity mismatch');
    if(l.targetBoundary!==boundaries[l.id]) throw Error('boundary mismatch');
    const keys=['id','repository','role','artifact','targetBoundary','track'];
    if(l.id==='wasmtime') {if(l.track!=='runtime-companion') throw Error('runtime companion mismatch');}
    else {const canonical=commonIndex.backends.find(b=>b.id===l.id);const expectedTrack=l.id==='wasm'?'runtime-host':'compiler';if(l.track!==expectedTrack||!canonical||l.repositoryId!==canonical.repository_id||l.repository!==canonical.repository) throw Error('canonical identity mismatch');keys.push('repositoryId');}
    if(l.id==='hdl'||l.id==='realtime') keys.push('qualificationScope','executionEvidence');
    if(!exact(Object.keys(l),keys)) throw Error('unexpected lane field');
  }
  const hdl=m.lanes.find(l=>l.id==='hdl');
  if(hdl.qualificationScope!=='synthesizable-subset-only' || hdl.executionEvidence!=='compiled RTL simulation; synthesis and equivalence reported separately; never native AOT or Wasmtime credit') throw Error('invalid HDL scope');
  const rt=m.lanes.find(l=>l.id==='realtime');
  if(rt.qualificationScope!=='bootstrap-only'||rt.executionEvidence!=='exact native guest, bounded scheduling and deadline evidence') throw Error('invalid realtime scope');
  const keys=new Set();
  for(const c of m.cells) {
    if(!backends.includes(c.backend)||!features.includes(c.feature)||c.status!=='NOT_EXECUTED'||c.receipt!==null) throw Error('unqualified or unknown cell');
    if(Object.keys(c).sort().join(',')!=='backend,feature,receipt,status') throw Error('unexpected cell field');
    const k=c.backend+':'+c.feature;
    if(keys.has(k)) throw Error('duplicate cell');
    keys.add(k);
  }
  if(keys.size!==backends.length*features.length) throw Error('incomplete Cartesian coverage');
  return keys.size;
}
const clone=()=>JSON.parse(JSON.stringify(inventory));
test('complete non-promoting target matrix',()=>assert.equal(validate(inventory),165));
test("missing-cell",()=>{const m=clone();m.cells.pop();assert.throws(()=>validate(m));});
test("duplicate-cell",()=>{const m=clone();m.cells[1]=m.cells[0];assert.throws(()=>validate(m));});
test("fake-pass",()=>{const m=clone();m.cells[0].status='PASS';assert.throws(()=>validate(m));});
test("fake-receipt",()=>{const m=clone();m.cells[0].receipt={steps:0};assert.throws(()=>validate(m));});
test("unknown-backend",()=>{const m=clone();m.cells[0].backend='unknown';assert.throws(()=>validate(m));});
test("unknown-feature",()=>{const m=clone();m.cells[0].feature='unknown';assert.throws(()=>validate(m));});
test("missing-backend",()=>{const m=clone();m.lanes.pop();assert.throws(()=>validate(m));});
test("duplicate-feature",()=>{const m=clone();m.features[1]=m.features[0];assert.throws(()=>validate(m));});
test("swapped-artifact",()=>{const m=clone();m.lanes[1].artifact='linked-native-guest';assert.throws(()=>validate(m));});
test("host-as-compiler",()=>{const m=clone();m.lanes[8].role='native-compiler';assert.throws(()=>validate(m));});
test("forged-extra-claim",()=>{const m=clone();m.cells[0].qualified=true;assert.throws(()=>validate(m));});
test("gc-conflation",()=>{const m=clone();m.policy.guestGcSeparateFromHostGc=false;assert.throws(()=>validate(m));});
test("aot-conflation",()=>{const m=clone();m.policy.nativeAotSeparate=false;assert.throws(()=>validate(m));});

test('missing HDL coverage',()=>{const m=clone();m.cells=m.cells.filter(c=>c.backend!=='hdl');assert.throws(()=>validate(m));});
test('HDL native artifact conflation',()=>{const m=clone();m.lanes.find(l=>l.id==='hdl').artifact='linked-native-guest';assert.throws(()=>validate(m));});
test('HDL scope cannot silently widen',()=>{const m=clone();m.lanes.find(l=>l.id==='hdl').qualificationScope='full-runtime';assert.throws(()=>validate(m));});
test('HDL cannot claim unexecuted native AOT',()=>{const m=clone();m.cells.find(c=>c.backend==='hdl'&&c.feature==='strict-native-aot').status='PASS';assert.throws(()=>validate(m));});

test('nine compilers plus runtime host and separate runtime companion',()=>{assert.equal(inventory.lanes.filter(l=>l.track==='compiler').length,9);assert.equal(inventory.lanes.filter(l=>l.track==='runtime-host').length,1);assert.equal(inventory.lanes.filter(l=>l.track==='runtime-companion').length,1);});
test('realtime missing coverage',()=>{const m=clone();m.cells=m.cells.filter(c=>c.backend!=='realtime');assert.throws(()=>validate(m));});
test('realtime cannot claim artifact',()=>{const m=clone();m.lanes.find(l=>l.id==='realtime').artifact='linked-native-guest';assert.throws(()=>validate(m));});
test('realtime cannot widen bootstrap scope',()=>{const m=clone();m.lanes.find(l=>l.id==='realtime').qualificationScope='certified';assert.throws(()=>validate(m));});
test('repository substitution',()=>{const m=clone();m.lanes.find(l=>l.id==='java').repositoryId=m.lanes.find(l=>l.id==='llvm').repositoryId;assert.throws(()=>validate(m));});
test('companion cannot claim compiler credit',()=>{const m=clone();m.lanes.find(l=>l.id==='wasmtime').track='compiler';assert.throws(()=>validate(m));});
test('runtime host cannot claim compiler credit',()=>{const m=clone();m.lanes.find(l=>l.id==='wasm').track='compiler';assert.throws(()=>validate(m));});
test('HDL target gate cannot widen',()=>{const m=clone();m.features.find(f=>f.id==='rtl-equivalence').targetLanes.push('java');assert.throws(()=>validate(m));});
test('portable gate cannot narrow',()=>{const m=clone();m.features.find(f=>f.id==='ownership').targetLanes=['java'];assert.throws(()=>validate(m));});
test('target gate cannot self-promote',()=>{const m=clone();m.cells.find(c=>c.backend==='realtime'&&c.feature==='bounded-execution').status='PASS';assert.throws(()=>validate(m));});
test('lane cannot add qualification claim',()=>{const m=clone();m.lanes.find(l=>l.id==='realtime').certified=true;assert.throws(()=>validate(m));});

test('inventory cannot carry top-level or policy qualification claims',()=>{
  for(const location of ['root','policy']) {
    const m=clone();(location==='root'?m:m.policy).releaseQualified=true;
    assert.throws(()=>validate(m));
  }
});
test('duplicate JSON keys fail even when the last value is safe',()=>{
  const forged=rawInventory.replace('"schema":','"schema": "forged",\n  "schema":');
  assert.throws(()=>parseInventory(forged));
});
test('acceptance and fixture family must be nonempty text',()=>{
  for(const f of inventory.features)for(const key of ['acceptance','fixtureFamily'])for(const value of [true,[],{},' ']){
    const m=clone();m.features.find(x=>x.id===f.id)[key]=value;
    assert.throws(()=>validate(m));
  }
});
test('finite exhaustive cell mutation audit: every cell rejects missing, duplicate, false status and receipt',()=>{
  let attempts=0;
  for(let i=0;i<inventory.cells.length;i++) {
    for(const mutate of [
      m=>m.cells.splice(i,1),
      m=>m.cells.push({...m.cells[i]}),
      ...['PASS','passed','FAILED','UNSUPPORTED','SKIPPED'].map(status=>m=>{m.cells[i].status=status;}),
      m=>{m.cells[i].receipt={steps:1,artifact:'fake'};},
      m=>{m.cells[i].qualified=true;}
    ]) {
      const m=clone();mutate(m);assert.throws(()=>validate(m));attempts++;
    }
  }
  assert.equal(attempts,1485);
});
test('finite exhaustive target scope audit: all wrong lane additions and every intended lane removal rejected',()=>{
  let attempts=0;
  for(const gate of inventory.features.filter(f=>f.targetLanes)){
    for(const lane of inventory.lanes){
      const m=clone(), targets=m.features.find(f=>f.id===gate.id).targetLanes;
      if(targets.includes(lane.id))targets.splice(targets.indexOf(lane.id),1);else targets.push(lane.id);
      assert.throws(()=>validate(m));attempts++;
    }
  }
  assert.equal(attempts,66);
});

import {createHash} from 'node:crypto';
// Bind the numeric family to an independently read, immutable fixture manifest.
// This is a source candidate lock, not evidence of compiler behavior.
const numericRoot=new URL('../fixtures/numeric-guest-v1/',import.meta.url);
const numericManifestBlob='8be4f89e994a4ace92f5de0f6d4b678ab60c1797';
const numericCases=[
  {
    "id": "checked-i64-quotient",
    "path": "checked-i64-quotient.atto",
    "blob": "d7b61afd0fe074395b092aa4abaa08de4961602e",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "reject-i64-zero-divisor",
    "path": "reject-i64-zero-divisor.atto",
    "blob": "6736c0fb356074a753406efe8277aaed724892a3",
    "expected": {
      "kind": "error",
      "code": "division_by_zero"
    }
  },
  {
    "id": "reject-i64-min-overflow",
    "path": "reject-i64-min-overflow.atto",
    "blob": "aff2c8170924a3866c8e4f8ec095560148f8b9b5",
    "expected": {
      "kind": "error",
      "code": "integer_overflow"
    }
  },
  {
    "id": "reject-i64-zero-remainder",
    "path": "reject-i64-zero-remainder.atto",
    "blob": "a0325c64972b42825f6a82f5c2c941c67dcec7d1",
    "expected": {
      "kind": "error",
      "code": "division_by_zero"
    }
  },
  {
    "id": "trap-division-by-zero",
    "path": "trap-division-by-zero.atto",
    "blob": "5eee4119bb0849be397ce0bc38eac66cb8e7b020",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "trap-integer-overflow",
    "path": "trap-integer-overflow.atto",
    "blob": "44d0975d36915f7fea115c7ea3cd1bbfa8c62747",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "trap-result-no-doublewrap",
    "path": "trap-result-no-doublewrap.atto",
    "blob": "d7e536f97c703621f61959240e4e44f43d7be3fd",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "ordered-float-nan",
    "path": "ordered-float-nan.atto",
    "blob": "01079335342d403bcb42d731012588321edbc460",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "ordered-float-signed-zero",
    "path": "ordered-float-signed-zero.atto",
    "blob": "8030687c74d7243d8275451f89b96ab9757534c0",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "ordered-int-float-precision",
    "path": "ordered-int-float-precision.atto",
    "blob": "2d57f49dd16760f94bef1525b95dfc20ba654a9a",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  },
  {
    "id": "equality-numeric-exact",
    "path": "equality-numeric-exact.atto",
    "blob": "b09deb61e5ead17261174200cb409ed46566f053",
    "expected": {
      "kind": "value",
      "value": "42"
    }
  }
];
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
function validateNumeric(raw,load) {
  assert.equal(gitBlob(raw),numericManifestBlob,'numeric manifest drift');
  const manifest=JSON.parse(raw.toString('utf8'));
  assert.equal(manifest.status,'CANDIDATE_SOURCE_NOT_EXECUTED');
  assert.deepEqual(manifest.cases.map(({id,path,blob,expected})=>({id,path,blob,expected})),numericCases);
  for(const c of manifest.cases) {
    assert.match(c.path,/^[a-z0-9-]+\.atto$/);
    assert.equal(c.status,'not_executed');
    assert.equal(gitBlob(load(c.path)),c.blob,c.id);
  }
}
const rawNumeric=readFileSync(new URL('manifest.json',numericRoot));
const numericLoad=path=>readFileSync(new URL(path,numericRoot));
test('eleven pinned numeric candidate sources and semantic outcomes',()=>validateNumeric(rawNumeric,numericLoad));
test('reject numeric manifest drift',()=>assert.throws(()=>validateNumeric(Buffer.concat([rawNumeric,Buffer.from(' ')]),numericLoad)));
test('reject changed guest bytes',()=>assert.throws(()=>validateNumeric(rawNumeric,path=>Buffer.concat([numericLoad(path),Buffer.from(' ')]))));
