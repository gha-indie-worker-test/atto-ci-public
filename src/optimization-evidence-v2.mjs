// Structural validator for backend-comparable optimization results.
// It never authenticates a producer or promotes self-reported measurements.
import {isProxy} from 'node:util/types';
const BACKENDS=new Set(['java','llvm','net','wasm','forge','cranelift']);
const SHA1=/^[0-9a-f]{40}$/;
const SHA256=/^[0-9a-f]{64}$/;
const profiles=new Set(['debug','release','thin-lto','full-lto','jit']);
const statuses=new Set(['NOT_MEASURED','MEASURED','FAILED','SIMULATED_ONLY']);
const plain=v=>!isProxy(v)&&v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(v,keys)=>plain(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>
 Object.hasOwn(Object.getOwnPropertyDescriptors(v)[k]??{},'value'));
const hash=(v,re)=>typeof v==='string'&&re.test(v)&&!/^0+$/.test(v);
const text=(v,max=160)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const fail=m=>{throw new Error('optimization evidence rejected: '+m);};
const finiteNonnegative=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const samples=(a,n,label)=>{
 const safeArray=!isProxy(a)&&Array.isArray(a)&&Object.getPrototypeOf(a)===Array.prototype;
 const descriptors=safeArray?Object.getOwnPropertyDescriptors(a):null;
 if(!safeArray||a.length!==n||a.length>10000||
  Reflect.ownKeys(a).length!==a.length+1||
  !Array.from({length:a.length},(_,i)=>{
   const d=descriptors[String(i)];return d!==undefined&&Object.hasOwn(d,'value');
  }).every(Boolean)||
  !a.every(finiteNonnegative))
  fail(label+' must be a dense array of exactly sampleCount finite nonnegative values');
};
export function validateOptimizationEvidence(r){
 if(!exact(r,['schemaVersion','status','backend','compilerCommit','compilerBinarySha256',
  'targetTriple','profile','workload','environment','measurements','correctness','evidence']))
  fail('report must have exact fields');
 if(r.schemaVersion!==2||!statuses.has(r.status)||!BACKENDS.has(r.backend)||
  !hash(r.compilerCommit,SHA1)||!hash(r.compilerBinarySha256,SHA256)||
  !text(r.targetTriple)||!profiles.has(r.profile))fail('invalid compiler identity or status');
 const w=r.workload;
 if(!exact(w,['id','sourceSha256','fixtureSha256','expectedOutputSha256','warmupIterations','sampleCount'])||
  !text(w.id,120)||!hash(w.sourceSha256,SHA256)||!hash(w.fixtureSha256,SHA256)||
  !hash(w.expectedOutputSha256,SHA256)||!Number.isSafeInteger(w.warmupIterations)||w.warmupIterations<0||
  !Number.isSafeInteger(w.sampleCount)||w.sampleCount<0||w.sampleCount>10000)fail('invalid workload');
 const env=r.environment;
 if(!exact(env,['os','cpu','coreCount','frequencyPolicy'])||!text(env.os)||!text(env.cpu)||
  !Number.isSafeInteger(env.coreCount)||env.coreCount<1||env.coreCount>65536||
  !text(env.frequencyPolicy))fail('invalid environment');
 const m=r.measurements;
 if(!exact(m,['compileTimeNs','firstExecutionNs','steadyStateLatencyNs','throughputOpsPerSec',
  'allocationsBytesPerOp','codeSizeBytes','peakResidentBytes']))fail('invalid measurements');
 const c=r.correctness;
 if(!exact(c,['status','stdoutSha256','negativeCasesExecuted','negativeCasesPassed'])||
  !['NOT_RUN','PASS','FAIL'].includes(c.status)||
  !Number.isSafeInteger(c.negativeCasesExecuted)||c.negativeCasesExecuted<0||
  !Number.isSafeInteger(c.negativeCasesPassed)||c.negativeCasesPassed<0||
  c.negativeCasesPassed>c.negativeCasesExecuted)fail('invalid correctness evidence');
 const e=r.evidence;
 if(!exact(e,['workflowRepository','workflowRunId','runAttempt','jobId','executedSteps','status','conclusion'])||
  !text(e.workflowRepository,200)||!Number.isSafeInteger(e.workflowRunId)||e.workflowRunId<=0||
  !Number.isSafeInteger(e.runAttempt)||e.runAttempt<=0||
  !Number.isSafeInteger(e.jobId)||e.jobId<=0||
  !Number.isSafeInteger(e.executedSteps)||e.executedSteps<=0||
  e.status!=='completed'||e.conclusion!=='success')fail('evidence must identify a completed successful nonzero-step job');
 if(r.status==='MEASURED'){
  if(w.sampleCount<5||w.warmupIterations<1||c.status!=='PASS'||!hash(c.stdoutSha256,SHA256)||
    c.negativeCasesExecuted<1||c.negativeCasesPassed!==c.negativeCasesExecuted)fail('MEASURED requires correctness, negative controls and at least five samples');
  if(!finiteNonnegative(m.compileTimeNs)||!finiteNonnegative(m.firstExecutionNs)||
    !Number.isSafeInteger(m.codeSizeBytes)||m.codeSizeBytes<1||
    !Number.isSafeInteger(m.peakResidentBytes)||m.peakResidentBytes<1)fail('missing scalar measurements');
  samples(m.steadyStateLatencyNs,w.sampleCount,'latency');
  samples(m.throughputOpsPerSec,w.sampleCount,'throughput');
  samples(m.allocationsBytesPerOp,w.sampleCount,'allocation');
  if(c.stdoutSha256!==w.expectedOutputSha256)fail('executed output digest differs from expected fixture digest');
 }else{
  if(r.status==='NOT_MEASURED'){
   const emptyArrays=[m.steadyStateLatencyNs,m.throughputOpsPerSec,m.allocationsBytesPerOp];
   const nullScalars=[m.compileTimeNs,m.firstExecutionNs,m.codeSizeBytes,m.peakResidentBytes];
   if(w.sampleCount!==0||emptyArrays.some(a=>!Array.isArray(a)||a.length!==0)||
    nullScalars.some(v=>v!==null)||c.status!=='NOT_RUN'||c.stdoutSha256!==null)
    fail('NOT_MEASURED requires zero samples, null metrics and no correctness execution');
  }
  if(r.status==='FAILED'&&c.status!=='FAIL')fail('FAILED status requires correctness failure');
  if(r.status==='SIMULATED_ONLY'&&c.status==='PASS')fail('simulation cannot claim native correctness pass');
 }
 return {ok:true,structuralOnly:true,authenticated:false,performanceClaimCertified:false,
  backend:r.backend,status:r.status,sampleCount:w.sampleCount};
}
