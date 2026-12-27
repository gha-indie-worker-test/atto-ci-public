import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyAotExecutionEvidence as classify} from '../lib/aot-execution-evidence-v2.mjs';
const backends=['java','llvm','net','wasm','cranelift','forge','rs'];
const modes=['full-aot','hybrid','jit'];
const kinds=['linked-native-guest-executable','closed-guest-wasm-module',
  'native-host-runtime','relocatable-guest-object','jit-only-guest','none'];
const expected={sourceCommit:'a'.repeat(40),sourceTree:'b'.repeat(40)};
const digest='c'.repeat(64);
const flags=['macrosEliminated','importsResolved','genericsClosed','actorHandlersClosed',
  'asyncContinuationsClosed','dispatchClosed','effectsChecked','ownershipChecked','runtimeCompilerAbsent'];
function claim(backend,mode,kind,mask=0,closureMask=511) {
  return {schema:'atto.aot-execution-evidence.v2',backend,mode,status:'EXECUTED',
    trust:'trusted',isolation:'isolated',...expected,sourceProgramSha256:digest,compilerSha256:digest,
    artifact:{kind,sha256:digest},closure:Object.fromEntries(flags.map((f,i)=>[f,Boolean(closureMask&(1<<i))])),
    execution:{jobId:123,runnerName:'matrix',completedSteps:1,guestOutputSha256:digest,
      guestEntrypointRan:Boolean(mask&1),guestInterpreterUsed:Boolean(mask&2),
      runtimeGuestCompilerUsed:Boolean(mask&4),runtimeGuestJitUsed:Boolean(mask&8),
      aotBaselineRanWithoutJit:Boolean(mask&16)}};
}
const nativeKind=b=>b==='wasm'?kinds[1]:kinds[0];
const label=m=>({'full-aot':'AOT','hybrid':'HYBRID','jit':'JIT_ONLY'})[m]+'_STRUCTURAL_REVIEW_REQUIRED';
function check(r,admit) {
  const out=classify(r,expected);
  assert.equal(out.classification,admit?label(r.mode):'INVALID');
  assert.equal(out.structurallyValid,admit);
  assert.equal(out.releaseQualified,false);
  assert.equal(out.ok,false);
}
test('all backend, mode, artifact and execution flag combinations',()=>{
  let count=0;
  for(const b of backends) for(const m of modes) for(const k of kinds) for(let mask=0;mask<32;mask++) {
    const allowed=m==='jit' ? k===kinds[4] && (mask&25)===9
      : k===nativeKind(b) && (mask&23)===17 && (m==='hybrid'||(mask&8)===0);
    check(claim(b,m,k,mask),allowed); count++;
  }
  assert.equal(count,4032);
});
test('all semantic closure combinations across strict AOT, hybrid and JIT-only',()=>{
  let count=0;
  for(const b of backends) for(const m of modes) for(let mask=0;mask<512;mask++) {
    check(claim(b,m,m==='jit'?kinds[4]:nativeKind(b),m==='jit'?9:17,mask),m==='jit'||mask===511);
    count++;
  }
  assert.equal(count,10752);
});
