import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {readManifest, validateManifest, verifyCandidateReceipt} from '../tools/verify-static-dispatch-aot-v1.mjs';

const copy=v=>structuredClone(v);
const manifest=readManifest();
const hash=v=>createHash('sha256').update(v).digest('hex');
function fakeCandidate() {
  const cases=validateManifest(manifest);
  return {
    schema:'atto.static-dispatch-evidence.v1',
    backend:'llvm',
    sourceHeadSha:'a'.repeat(40),sourceTreeSha:'b'.repeat(40),
    compilerSha256:'c'.repeat(64),toolchain:'clang-19 + rustc (synthetic only)',
    artifactKind:'native-executable',jitRequired:false,runtimeCompilerRequired:false,
    job:{runId:1234,attempt:1,runnerId:222,
      steps:['checkout','compile','link','execute'].map(name=>({name,conclusion:'success'}))},
    results:[...cases.values()].flatMap(c => {
      const bytes=readFileSync(resolve(c.file));
      assert.equal(hash(bytes),c.sha256);
      return (c.expect==='exit42'?['O0','O2']:['NA']).map(optimization=>({
        id:c.id,optimization,sourceSha256:c.sha256,
        compilerExit:c.expect==='exit42'?0:1,
        guestExit:c.expect==='exit42'?42:null,
        artifactSha256:c.expect==='exit42'?'d'.repeat(64):null,
        emittedIr:c.expect==='exit42',
        diagnosticClass:c.expect==='exit42'?null:c.diagnostic,
        callTargets:c.expect==='exit42'?c.targets:[]
      }));
    })
  };
}
function rejected(v,pattern=/DISPATCH_PARITY_REJECT/) {
  assert.throws(()=>verifyCandidateReceipt(v,manifest),pattern);
}
test('six real .atto files and all five target backends are source-only',()=>{
  const m=validateManifest(manifest);
  assert.equal(m.size,6);
  assert.equal(manifest.backends.length,5);
  assert.ok(manifest.backends.every(b=>b.status==='NOT_EXECUTED'));
});
test('synthetic input can pass shape but can NEVER become a verified receipt',()=>{
  const result=verifyCandidateReceipt(fakeCandidate(),manifest);
  assert.equal(result.verified,false);
  assert.match(result.status,/REQUIRES_INDEPENDENT_ATTESTATION/);
});
test('zero-step and unadmitted runners reject',()=>{
  for(const mutate of [
    r=>r.job.steps=[],
    r=>r.job.runnerId=0,
    r=>r.job.attempt=0,
    r=>r.job.steps[1].conclusion='failure'
  ]) {const r=fakeCandidate();mutate(r);rejected(r);}
});
test('reject spoofed AOT, backend and untrusted verification claims',()=>{
  for(const mutate of [
    r=>r.jitRequired=true,
    r=>r.runtimeCompilerRequired=true,
    r=>r.artifactKind='JVM_BYTECODE',
    r=>r.backend='unknown',
    r=>r.verified=true,
    r=>r.compilerSha256='not-a-hash'
  ]) {const r=fakeCandidate();mutate(r);rejected(r);}
});
test('reject omission, duplicate results, inconsistent source and target identities',()=>{
  for(const mutate of [
    r=>r.results.pop(),
    r=>r.results.push(copy(r.results[0])),
    r=>r.results[0].sourceSha256='f'.repeat(64),
    r=>r.results[0].callTargets=['Counter.read'],
    r=>r.results[0].guestExit=0,
    r=>r.results[0].artifactSha256=null,
    r=>r.results[0].emittedIr=false
  ]) {const r=fakeCandidate();mutate(r);rejected(r);}
});
test('negative cases require no IR, no artifact and diagnostic category',()=>{
  for(const mutate of [
    r=>r.results[4].emittedIr=true,
    r=>r.results[4].artifactSha256='d'.repeat(64),
    r=>r.results[4].diagnosticClass='wrong',
    r=>r.results[4].compilerExit=0
  ]) {const r=fakeCandidate();mutate(r);rejected(r);}
});
test('mutation of source-only status, category or fixture path rejects',()=>{
  for(const mutate of [
    m=>m.status='VERIFIED',
    m=>m.backends[0].status='PASSED',
    m=>m.kinds.pop(),
    m=>m.cases[0].file='../private.atto',
    m=>m.pending[0].status='VERIFIED'
  ]) {const m=copy(manifest);mutate(m);assert.throws(()=>validateManifest(m),/DISPATCH_PARITY_REJECT/);}
});

test('case paths cannot be swapped and ownership names cannot mask dispatch',()=>{
  const m=copy(manifest);
  [m.cases[0].file,m.cases[1].file]=[m.cases[1].file,m.cases[0].file];
  assert.throws(()=>validateManifest(m),/case source identity/);
  for(const c of manifest.cases){
    const source=readFileSync(c.file,'utf8');
    assert.doesNotMatch(source,/\bBox\b/);
    if(['direct-overload','reject-private-access'].includes(c.id)){
      assert.match(source,/define class ValueCell as/);
      assert.match(source,/let ValueCell b=new ValueCell\(\)/);
    }
  }
  const stale=copy(manifest);
  stale.cases.find(c=>c.id==='direct-overload').targets=['Box.read$arity0','Box.read$arity1'];
  assert.throws(()=>validateManifest(stale),/direct symbols/);
});

// One arity, two nominal identities. Candidate lists are already checked.
function select(family,key,derived,mode){
  if(!family.length)return 'outer';
  const slot=family.find(id=>id===key);
  if(!slot)return 'reject';
  return mode==='virtual' && derived.includes(slot)?'override':'base';
}
test('nominal selection precedes virtual lookup, independent of method order',()=>{
  const members=mask=>['A','B'].filter((_,i)=>mask & (1<<i));
  let count=0;
  for(let l=0;l<4;l++)for(let d=0;d<4;d++)for(let i=0;i<2;i++){
    for(const mode of ['virtual','direct','static-only']){
      const bit=1<<i;
      const want=!l?'outer':!(l&bit)?'reject':mode==='virtual'&&(d&bit)?'override':'base';
      for(const lex of [members(l),members(l).reverse()])
        for(const dyn of [members(d),members(d).reverse()])
          assert.equal(select(lex,'AB'[i],dyn,mode),want);
      count++;
    }
  }
  assert.equal(count,96);
});

// atto-lang/atto-spec a4902dfbfb372a92fafa4932155a25f3f8240514, chapter 27 §1.1.
// Keep the pinned cases independent of the local manifest.
const pinned = {"kinds":["DIRECT","STATIC_WITNESS","CLOSED_INDIRECT","ACTOR_MESSAGE"],
"cases":[{"id":"direct-counter","file":"fixtures/static-dispatch-aot-v1/direct-counter.atto","expect":"exit42","targets":["Counter.add","Counter.read"]},
{"id":"direct-overload","file":"fixtures/static-dispatch-aot-v1/direct-overload.atto","expect":"exit42","targets":["ValueCell.read$arity0","ValueCell.read$arity1"]},
{"id":"reject-wrong-arity","file":"fixtures/static-dispatch-aot-v1/reject-wrong-arity.atto","expect":"reject","diagnostic":"wrong-arity"},
{"id":"reject-missing-method","file":"fixtures/static-dispatch-aot-v1/reject-missing-method.atto","expect":"reject","diagnostic":"unknown-method"},
{"id":"reject-duplicate-slot","file":"fixtures/static-dispatch-aot-v1/reject-duplicate-slot.atto","expect":"reject","diagnostic":"duplicate-slot"},
{"id":"reject-private-access","file":"fixtures/static-dispatch-aot-v1/reject-private-access.atto","expect":"reject","diagnostic":"private-access"}],
"slots":[["A","A","A","virtual","override"],
["A","A","B","virtual","base"],
["AB","B","A","virtual","base"],
["AB","B","AB","virtual","override"],
["A","B","B","virtual","reject"],
["","A","A","virtual","outer"],
["A","A","A","direct","base"],
["AB","A","","virtual","base"],
["B","B","B","static-only","base"]]};

test('verify the merged dispatch agreement on every checkout',()=>{
  validateManifest(manifest);
  assert.deepEqual(pinned.kinds,manifest.kinds);
  assert.deepEqual(pinned.cases,manifest.cases);
  assert.equal(pinned.slots.length,9);
  const inputs=new Set();
  for(const row of pinned.slots){
    assert.equal(row.length,5);
    const [lex,key,dyn,mode,want]=row;
    assert.ok(['','A','B','AB'].includes(lex)&&['','A','B','AB'].includes(dyn));
    assert.ok(['A','B'].includes(key)&&['virtual','direct','static-only'].includes(mode));
    inputs.add(JSON.stringify([lex,key,dyn,mode]));
    assert.equal(select([...lex],key,[...dyn],mode),want);
  }
  assert.equal(inputs.size,9);
});

if(process.env.ATTO_DISPATCH_SPEC!==undefined){
  test('compare chapter 27 with the pinned dispatch agreement',()=>{
    const doc=readFileSync(process.env.ATTO_DISPATCH_SPEC,'utf8');
    const blocks=doc.split('<!-- dispatch-agreement-v1 -->\n```json\n');
    assert.equal(blocks.length,2);
    const end=blocks[1].indexOf('\n```');
    assert.ok(end>0);
    assert.deepEqual(JSON.parse(blocks[1].slice(0,end)),pinned);
  });
}

import {checkBindingPlan} from '../tools/verify-static-dispatch-aot-v1.mjs';

function binding(profile,linkage,dispatch) {
  return {profile,linkage,dispatch,loaderVerified:linkage==='dynamic',
    authenticated:true,abiCompatible:true,effectsCompatible:true,beforeInit:true,
    jitOff:true,precompiled:true,interpreter:false,liveRebind:false,
    timingBounded:profile==='hard-rt',admitted:['A','B'],
    targets:dispatch==='static'?['A']:['A','B']};
}
for (const profile of ['dev','release','strict-aot','hard-rt'])
  for (const linkage of ['static','dynamic'])
    for (const dispatch of ['static','dynamic'])
      test(profile+' / '+linkage+' package / '+dispatch+' dispatch',()=>{
        const b=binding(profile,linkage,dispatch);
        if (linkage==='dynamic' && ['strict-aot','hard-rt'].includes(profile)) {
          assert.throws(()=>checkBindingPlan(b),/dynamic binding forbidden/);
          return;
        }
        assert.deepEqual(checkBindingPlan(b),{status:'SOURCE_CONTRACT_ONLY',verified:false});
        for (const change of [{precompiled:false},{jitOff:false},{interpreter:true},
          {beforeInit:false},{authenticated:false},{abiCompatible:false},
          {effectsCompatible:false},{liveRebind:true},{targets:['C']},{targets:[]},
          {targets:['A','A']},{dispatch:'unknown'},{linkage:'unknown'}])
          assert.throws(()=>checkBindingPlan({...b,...change}),/DISPATCH_PARITY_REJECT/);
        if (linkage==='dynamic')
          assert.throws(()=>checkBindingPlan({...b,loaderVerified:false}),/dynamic binding forbidden/);
        if (dispatch==='static')
          assert.throws(()=>checkBindingPlan({...b,targets:['A','B']}),/one target/);
        if (profile==='hard-rt')
          assert.throws(()=>checkBindingPlan({...b,timingBounded:false}),/timing bound/);
      });

const nominalHash = '4c55cb940bb554b73f045b61c143c2149fdf69f981e45f3238b23c8a862d4972';
test('nominal dispatch sources and expectations match chapter 27',()=>{
  const bytes=readFileSync(new URL('../contracts/nominal-dispatch-v1.json',import.meta.url));
  assert.equal(hash(bytes),nominalHash);
  const rows=JSON.parse(bytes);
  assert.equal(new Set(rows.map(([,source])=>source)).size,12);
  assert.deepEqual(rows.map(([id,,want])=>[id,want]),[
    ['interface',[17,27]],['middle',[121,131]],['inherited',[17,27]],
    ['sibling','incompatible receiver'],['structural','incompatible receiver'],
    ['hidden','unknown-method'],['arity','wrong-arity'],['unused','missing interface slot'],
    ['private','incompatible interface slot'],['mutation','incompatible interface slot'],
    ['override','invalid override visibility'],['cycle','unsupported base class']
  ]);
  if(process.env.ATTO_DISPATCH_SPEC!==undefined){
    const doc=readFileSync(process.env.ATTO_DISPATCH_SPEC,'utf8');
    assert.deepEqual(doc.match(/<!-- nominal-dispatch-v1 .*? -->/g),
                     [`<!-- nominal-dispatch-v1 sha256=${nominalHash} -->`]);
  }
});

test('effective slots agree with nearest ancestor search for every four-level overload mask',()=>{
  // Two independent source arities per level. An interface exposes only arity one.
  for(let mask=0;mask<256;mask++){
    const defines=(level,arity)=>Boolean(mask & (1 << (2*level+arity)));
    const effective=[];
    for(let level=0;level<4;level++){
      const table=new Map(effective[level-1]);
      for(const arity of [0,1]) if(defines(level,arity)) table.set(arity,level);
      effective.push(table);
    }
    for(let declared=0;declared<4;declared++) for(let actual=0;actual<4;actual++)
      for(const arity of [0,1]) for(const viaInterface of [false,true]){
        const admitted=actual>=declared && (!viaInterface || arity===1);
        const selected=admitted && effective[declared].has(arity)
          ? effective[actual].get(arity) : undefined;
        let first,nearest;
        for(let i=0;i<=actual;i++) if(defines(i,arity)){first??=i;nearest=i;}
        const expected=first<=declared && declared<=actual && (!viaInterface || arity===1)
          ? nearest : undefined;
        assert.equal(selected,expected);
      }
  }
});

test('mutable interface contracts preserve distinct receiver state and propagate overflow',()=>{
  const bytes=readFileSync(new URL('../contracts/mutable-interface-dispatch-v1.json',import.meta.url));
  const digest="c3e61913b44a3b2a407b00d2b6803b33d2233fcbee82aa55a457ca5fe279f2a1";
  assert.equal(hash(bytes),digest);
  const rows=JSON.parse(bytes);
  assert.equal(new Set(rows.map(([source])=>source)).size,12);
  const calculate=(delta,override)=>{
    const x=3n+delta;
    if(x>(1n<<63n)-1n) return 'error 65537';
    const y=3n+5n;
    return Number(x+y+7n+override);
  };
  assert.deepEqual(rows.map(([,want])=>want),[
    ...[2n,(1n<<63n)-1n].map(delta=>[10n,20n].map(override=>calculate(delta,override))),
    'immutable receiver','incompatible interface slot','duplicate-slot',
    'incompatible interface slot','incompatible interface slot','missing interface slot',
    'unsupported method result context','unsupported method result context',
    'unexpected token','unexpected token'
  ]);
  if(process.env.ATTO_DISPATCH_SPEC!==undefined){
    const doc=readFileSync(process.env.ATTO_DISPATCH_SPEC,'utf8');
    assert.deepEqual(doc.match(/<!-- mutable-interface-dispatch-v1 .*? -->/g),
                     [`<!-- mutable-interface-dispatch-v1 sha256=${digest} -->`]);
  }
});
