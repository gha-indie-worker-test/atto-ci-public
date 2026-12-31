import {isProxy} from 'node:util/types';
// Structural consistency validator only. It does not authenticate GitHub,
 // Actions, signatures, runner identity, or artifact contents.
const SHA1=/^[0-9a-f]{40}$/;
const SHA256=/^[0-9a-f]{64}$/;
const BACKENDS=new Set(["java","rs","llvm","net","cranelift","wasm","js","forge","wasmtime"]);
const REPO=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const plain=(v)=>!isProxy(v)&&v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>plain(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>
  Object.hasOwn(Object.getOwnPropertyDescriptors(v)[k]??{},'value'));
const sha=(v,re=SHA1)=>typeof v==='string'&&re.test(v)&&!/^0+$/.test(v);
const repo=(v)=>typeof v==='string'&&REPO.test(v)&&!v.split('/').some(x=>x==='.'||x==='..');
const path=(v)=>typeof v==='string'&&v.length>0&&v.length<=512&&!v.startsWith('/')&&
  !v.includes('\\')&&!v.split('/').some(x=>!x||x==='.'||x==='..')&&!/[\u0000-\u001f\u007f]/.test(v);
const positive=(v)=>Number.isSafeInteger(v)&&v>0;
const fail=(m)=>{throw new Error('compiler provenance rejected: '+m);};
export function validateCompilerBuildProvenance(r){
  const top=['schema','source','mirror','builder','compiler','artifact','execution'];
  if(!exact(r,top))fail('receipt must have exact top-level fields');
  if(r.schema!=='attolang.compiler-build-provenance/1')fail('unsupported schema');
  const s=r.source;
  if(!exact(s,['repository','commit','treeSha','blobManifestSha256'])||!repo(s.repository)||
    !sha(s.commit)||!sha(s.treeSha)||!sha(s.blobManifestSha256,SHA256))fail('invalid source identity');
  const m=r.mirror;
  if(!exact(m,['repository','commit','treeSha','blobManifestSha256','parity'])||
    !repo(m.repository)||!sha(m.commit)||!sha(m.treeSha)||!sha(m.blobManifestSha256,SHA256))
    fail('invalid mirror identity');
  if(m.parity!=='BYTE_IDENTICAL'||m.treeSha!==s.treeSha||
    m.blobManifestSha256!==s.blobManifestSha256)fail('mirror does not match source tree and blob manifest');
  const b=r.builder;
  if(!exact(b,['workflowRepository','workflowFile','headSha','runId','runAttempt','jobId',
    'executedSteps','status','conclusion'])||!repo(b.workflowRepository)||!path(b.workflowFile)||
    !sha(b.headSha)||!positive(b.runId)||!positive(b.runAttempt)||!positive(b.jobId)||
    !positive(b.executedSteps)||b.status!=='completed'||b.conclusion!=='success')
    fail('builder must identify a completed successful nonzero-step run');
  if(b.workflowRepository!==m.repository||b.headSha!==m.commit)
    fail('builder run must be bound to the local mirror repository and commit');
  const c=r.compiler;
  if(!exact(c,['backend','repository','commit','binarySha256','toolchainSha256',
    'lockfileSha256','targetTriple','profile'])||!BACKENDS.has(c.backend)||!repo(c.repository)||
    c.repository!=='atto-lang/atto-source.'+c.backend||
    !sha(c.commit)||!sha(c.binarySha256,SHA256)||!sha(c.toolchainSha256,SHA256)||
    !sha(c.lockfileSha256,SHA256)||typeof c.targetTriple!=='string'||c.targetTriple.length<3||
    c.targetTriple.length>160||!['debug','release','thin-lto','full-lto','jit'].includes(c.profile))
    fail('invalid compiler identity');
  const a=r.artifact;
  if(!exact(a,['name','sha256','sizeBytes'])||typeof a.name!=='string'||a.name.length<1||
    a.name.length>200||/[\u0000-\u001f\u007f]/.test(a.name)||!sha(a.sha256,SHA256)||
    !positive(a.sizeBytes))fail('invalid artifact identity');
  const e=r.execution;
  if(!exact(e,['fixturesManifestSha256','receiptSha256','testsExecuted','testsPassed','testsFailed'])||
    !sha(e.fixturesManifestSha256,SHA256)||!sha(e.receiptSha256,SHA256)||
    !positive(e.testsExecuted)||!Number.isSafeInteger(e.testsPassed)||e.testsPassed<0||
    !Number.isSafeInteger(e.testsFailed)||e.testsFailed<0||
    e.testsPassed+e.testsFailed!==e.testsExecuted||e.testsFailed!==0)
    fail('execution receipt must account for every test with zero failures');
  return {ok:true,structuralOnly:true,authenticated:false,releaseTrusted:false,
    backend:c.backend,sourceCommit:s.commit,mirrorCommit:m.commit,testsExecuted:e.testsExecuted};
}
