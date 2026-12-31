import {isProxy} from 'node:util/types';
// Structural proof-to-implementation receipt validation only.
// This module does NOT authenticate a solver, workflow, source checkout, or binary.
const SHA1=/^[0-9a-f]{40}$/;
const SHA256=/^[0-9a-f]{64}$/;
const BACKENDS=new Set(["java","rs","llvm","net","cranelift","wasm","js","forge","wasmtime"]);
const exact=(v,keys)=>!isProxy(v)&&v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)&&
 Reflect.ownKeys(v).length===keys.length&&keys.every(k=>
  Object.hasOwn(Object.getOwnPropertyDescriptors(v)[k]??{},'value'));
const hash=(v,re)=>typeof v==='string'&&re.test(v)&&!/^0+$/.test(v);
const repo=(v)=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(v);
const path=(v)=>typeof v==='string'&&v.length>0&&v.length<=512&&!v.startsWith('/')&&
 !v.includes('\\')&&!v.split('/').some(x=>!x||x==='.'||x==='..')&&!/[\u0000-\u001f\u007f]/.test(v);
const pos=n=>Number.isSafeInteger(n)&&n>0;
const nonneg=n=>Number.isSafeInteger(n)&&n>=0;
const dense=(v,max)=>{
 if(isProxy(v)||!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||v.length>max)return false;
 const keys=Reflect.ownKeys(v);
 if(keys.length!==v.length+1)return false;
 const descriptors=Object.getOwnPropertyDescriptors(v);
 return Array.from({length:v.length},(_,n)=>{
  const d=descriptors[String(n)];return d!==undefined&&Object.hasOwn(d,'value');
 }).every(Boolean);
};
const fail=m=>{throw new Error('proof implementation receipt rejected: '+m);};
function run(r,label){
 if(!exact(r,['repository','head','runId','attempt','jobId','executedSteps','status','conclusion'])||
  !repo(r.repository)||!hash(r.head,SHA1)||!pos(r.runId)||!pos(r.attempt)||
  !pos(r.jobId)||!pos(r.executedSteps)||r.status!=='completed'||r.conclusion!=='success')
  fail(label+' must bind a completed successful nonzero-step job');
}
function manifest(m,label){
 if(!exact(m,['repository','commit','treeSha','blobManifestSha256','paths'])||
  !repo(m.repository)||!hash(m.commit,SHA1)||!hash(m.treeSha,SHA1)||
  !hash(m.blobManifestSha256,SHA256)||!dense(m.paths,10000)||m.paths.length<1||
  !m.paths.every(path)||new Set(m.paths).size!==m.paths.length)
  fail(label+' has invalid source manifest');
}
export function validateProofImplementationReceipt(r){
 if(!exact(r,['schema','claim','proof','implementation','refinement','mutationControls']))
  fail('receipt must have exact top-level fields');
 if(r.schema!=='attolang.proof-implementation/1'||
  !['MODEL_ONLY','MODEL_PLUS_IMPLEMENTATION_TESTS','MUTATION_SENSITIVE'].includes(r.claim))
  fail('unsupported schema or claim');
 const p=r.proof;
 if(!exact(p,['id','kind','modelRepository','modelCommit','modelPath','modelSha256',
  'solver','solverVersion','expectedUnsat','observedUnsat','expectedSat','observedSat','expectedVerdicts','observedVerdicts','transcriptSha256','run']))
  fail('invalid proof section');
 if((typeof p.id!=='string'||!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(p.id))||!['smt-lib','bounded-model','theorem-prover'].includes(p.kind)||
  !repo(p.modelRepository)||!hash(p.modelCommit,SHA1)||!path(p.modelPath)||
  !hash(p.modelSha256,SHA256)||!text(p.solver)||!text(p.solverVersion)||
  !nonneg(p.expectedUnsat)||!nonneg(p.observedUnsat)||!nonneg(p.expectedSat)||
  !nonneg(p.observedSat)||!dense(p.expectedVerdicts,10000)||!dense(p.observedVerdicts,10000)||
  p.expectedVerdicts.length===0||p.expectedVerdicts.length!==p.observedVerdicts.length||
  p.expectedVerdicts.length!==p.expectedUnsat+p.expectedSat||
  !p.expectedVerdicts.every(v=>v==='SAT'||v==='UNSAT')||
  !p.observedVerdicts.every(v=>v==='SAT'||v==='UNSAT')||
  !hash(p.transcriptSha256,SHA256))
  fail('invalid proof identity or verdict counts');
 run(p.run,'proof solver run');
 if(p.run.repository!==p.modelRepository||p.run.head!==p.modelCommit)
  fail('solver run must bind exact model repository and commit');
 if(p.expectedUnsat!==p.observedUnsat||p.expectedSat!==p.observedSat||
  p.expectedVerdicts.some((v,n)=>v!==p.observedVerdicts[n])||
  p.expectedVerdicts.filter(v=>v==='UNSAT').length!==p.expectedUnsat||
  p.expectedVerdicts.filter(v=>v==='SAT').length!==p.expectedSat)
  fail('ordered proof verdict sequence or counts differ from the declared expectation');
 const i=r.implementation;
 if(!exact(i,['backend','source','compilerCommit','compilerBinarySha256','testsExecuted',
  'testsPassed','testsFailed','testManifestSha256','run']))
  fail('invalid implementation section');
 if(!BACKENDS.has(i.backend)||!exact(i.source,['repository','commit','treeSha','blobManifestSha256','paths']))
  fail('invalid implementation identity');
 manifest(i.source,'implementation source');
 if(i.source.repository!=='atto-lang/atto-source.'+i.backend||i.compilerCommit!==i.source.commit)
  fail('backend, source repository and compiler commit must match');
 if(!hash(i.compilerCommit,SHA1)||!nonneg(i.testsExecuted)||!nonneg(i.testsPassed)||
  !nonneg(i.testsFailed)||i.testsPassed+i.testsFailed!==i.testsExecuted||
  i.testsFailed!==0||!hash(i.testManifestSha256,SHA256))
  fail('implementation tests must be complete and passing');
 if(r.claim==='MODEL_ONLY'){
  if(i.compilerBinarySha256!==null||i.testsExecuted!==0||i.testsPassed!==0||
   i.testsFailed!==0||i.run!==null)
   fail('MODEL_ONLY requires no compiler artifact, zero implementation tests and a null run');
 }else{
  if(!hash(i.compilerBinarySha256,SHA256))fail('executed implementation requires compiler binary digest');
  if(i.testsExecuted<1)fail('implementation evidence requires executed tests');
  run(i.run,'implementation test run');
  if(i.run.repository!==i.source.repository||i.run.head!==i.source.commit)
   fail('implementation run must bind exact source repository and commit');
 }
 const f=r.refinement;
 if(!exact(f,['crosswalkPath','crosswalkSha256','proofObligations','implementationAssertions','reviewStatus']))
  fail('invalid refinement crosswalk');
 if(!path(f.crosswalkPath)||!hash(f.crosswalkSha256,SHA256)||!dense(f.proofObligations,256)||
  !dense(f.implementationAssertions,256)||f.proofObligations.length<1||
  f.proofObligations.length>256||f.implementationAssertions.length<1||
  f.implementationAssertions.length>256||!f.proofObligations.every(x=>text(x,160))||
  !f.implementationAssertions.every(x=>text(x,160))||f.reviewStatus!=='UNREVIEWED')
  fail('invalid or overclaimed refinement mapping');
 const controls=r.mutationControls;
 if(!dense(controls,128))fail('mutationControls must be a dense bounded array');
 if(r.claim==='MODEL_ONLY'&&controls.length!==0)
  fail('MODEL_ONLY cannot claim mutation controls');
 if(r.claim==='MODEL_PLUS_IMPLEMENTATION_TESTS'&&controls.length!==0)
  fail('MODEL_PLUS_IMPLEMENTATION_TESTS cannot claim mutation sensitivity');
 if(r.claim==='MUTATION_SENSITIVE'&&controls.length<1)
  fail('mutation-sensitive claim requires at least one mutation control');
 const ids=new Set();
 for(const c of controls){
  if(!exact(c,['id','targetPath','mutatedSource','originalBlobSha256','mutatedBlobSha256','expectedInvariant','outcome','run'])||
   (typeof c.id!=='string'||!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(c.id))||ids.has(c.id)||!path(c.targetPath)||
   !hash(c.originalBlobSha256,SHA256)||!hash(c.mutatedBlobSha256,SHA256)||
   c.originalBlobSha256===c.mutatedBlobSha256||!text(c.expectedInvariant,160)||c.outcome!=='KILLED')
   fail('invalid or surviving mutation control');
  ids.add(c.id);manifest(c.mutatedSource,'mutated implementation source');
  if(c.mutatedSource.repository!==i.source.repository||c.mutatedSource.commit===i.source.commit||
   !i.source.paths.includes(c.targetPath)||!c.mutatedSource.paths.includes(c.targetPath)||
   !f.proofObligations.includes(c.expectedInvariant)||c.mutatedSource.treeSha===i.source.treeSha)
   fail('mutation source must be a distinct tree with a target in both manifests and a mapped invariant');
  run(c.run,'mutation control run');
  if(c.run.repository!==c.mutatedSource.repository||c.run.head!==c.mutatedSource.commit)
   fail('mutation run must bind the exact mutated source head');
 }
 return {ok:true,structuralOnly:true,authenticated:false,proofSoundnessCertified:false,
  implementationRefinementCertified:false,releaseTrusted:false,claim:r.claim,
  backend:i.backend,proofId:p.id,proofObligations:p.expectedUnsat+p.expectedSat,
  implementationTests:i.testsExecuted,mutations:controls.length,
  refinementStatus:f.reviewStatus};
}
function text(v,max=200){return typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);}
