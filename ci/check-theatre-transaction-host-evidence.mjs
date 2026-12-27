import {readFileSync} from 'node:fs';
function validate(ledger,parent) {
  const must=(cond,msg)=>{if(!cond)throw Error(msg)};
  const keys=(o,a)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join("|")===a.slice().sort().join("|");
  const sha=s=>typeof s==="string"&&/^[a-f0-9]{40}$/.test(s);
  const pr=(s,repo)=>typeof s==="string"&&s.startsWith("https://github.com/"+repo+"/pull/")&&/^[1-9]\d*$/.test(s.split("/").at(-1))&&s.split("/").length===7;
  const run=s=>typeof s==="string"&&/^https:\/\/github\.com\/memebank\/atto-ci\/actions\/runs\/[1-9]\d*$/.test(s);
  must(keys(ledger,["schema","status","parent","scope","backends","models"]),"ledger keys");
  must(ledger.schema==="atto.theatre.transaction-host-evidence/1"&&ledger.status==="REFERENCE_EVIDENCE_ONLY"&&ledger.parent==="contracts/theatre-transaction-recovery-candidate-v1.json","ledger classification");
  must(ledger.scope==="Exact historical reference revisions; does not certify current integrated main, a guest, production Raft, or multi-machine transport. Execution evidence is recorded from inspected runner jobs; validation is structural, not remote attestation.","scope");
  must(parent.status==="PROPOSED_NOT_GUEST_EXECUTED","parent scope");
  must(keys(ledger.backends,Object.keys(parent.backends)),"backend coverage");
  const cases=parent.cases.map(c=>c.id);
  const classes={java:"CRYPTO_HOST_REFERENCE",llvm:"CRYPTO_HOST_REFERENCE",forge:"CRYPTO_HOST_REFERENCE",cranelift:"CRYPTO_HOST_REFERENCE",net:"NATIVEAOT_HOST_REFERENCE",wasm:"HOST_AUTHENTICATION_BOUNDARY_REFERENCE",rs:"DURABLE_AUTHENTICATED_HOST_JOURNAL",js:"MULTIPROCESS_TCP_HOST_WITNESS",hdl:"RTL_HOST_AUTHENTICATION_ENVELOPE"};
  const usedJobs=new Set();
  for(const [k,v] of Object.entries(ledger.backends)){
    const p=parent.backends[k], base=["repository","guestStatus","evidenceStatus"];
    must(keys(p.cases,cases)&&Object.values(p.cases).every(x=>x==="NOT_EXECUTED"),"parent guest promotion: "+k);
    must(v.repository===p.repository&&v.guestStatus==="NOT_EXECUTED","guest/repo: "+k);
    if(v.evidenceStatus==="NO_REFERENCE_IN_THIS_LEDGER"){must(keys(v,base),"unreferenced evidence: "+k);continue;}
    const executed=v.evidenceStatus==="EXACT_HEAD_REFERENCE_EXECUTED";
    must(executed||v.evidenceStatus==="MERGED_REFERENCE_NOT_REQUALIFIED","evidence status: "+k);
    must(keys(v,[...base,"reference",...(executed?["execution"]:[])]),"evidence keys: "+k);
    const r=v.reference;
    must(keys(r,["pr","head","classification"])&&pr(r.pr,v.repository)&&sha(r.head)&&r.classification===classes[k],"reference: "+k);
    if(executed){
      const e=v.execution;
      must(keys(e,["classification","head","carrier","run","job","result","observations"]),"execution keys: "+k);
      must(e.classification==="HOST_OR_RTL_ONLY"&&e.head===r.head&&e.carrier==="memebank/atto-ci"&&e.result==="PASS","execution scope/head: "+k);
      must(run(e.run)&&typeof e.job==="string"&&e.job.startsWith(e.run+"/job/")&&/^[1-9]\d*$/.test(e.job.slice((e.run+"/job/").length)),"run/job binding: "+k);
      const jobId=e.job.split("/").at(-1);
      must(!usedJobs.has(jobId),"reused execution job: "+k);
      usedJobs.add(jobId);
      must(Array.isArray(e.observations)&&e.observations.length>0&&e.observations.every(x=>typeof x==="string"&&x.trim().length>0),"observations: "+k);
    }
  }
  must(Array.isArray(ledger.models)&&ledger.models.length>0,"models");
  const seen=new Set();
  for(const m of ledger.models){
    must(keys(m,["pr","head","run","classification","states","transitions","detectedMutations"]),"model keys");
    must(m.classification==="MODEL_ONLY"&&pr(m.pr,"atto-lang/atto-platform-conformance")&&sha(m.head)&&run(m.run)&&!seen.has(m.pr),"model identity/scope");
    must([m.states,m.transitions,m.detectedMutations].every(n=>Number.isSafeInteger(n)&&n>0),"model counts");
    seen.add(m.pr);
  }
}
function test(ledger,parent){
  validate(ledger,parent);
  const mutants=[
    x=>x.backends.rs.guestStatus="PASSED",
    x=>delete x.backends.rs.execution,
    x=>x.backends.rs.execution.head="0".repeat(40),
    x=>x.models[0].classification="GUEST",
    x=>delete x.backends.java,
    x=>x.backends.java.execution=x.backends.rs.execution,
    x=>x.backends.rs.execution.job=x.backends.js.execution.job,
    x=>x.models[0].states=-1,
    x=>x.backends.net.execution.result="FAIL",
    x=>x.backends.hdl.productionQualified=true,
    x=>x.backends.rs.reference.pr=x.backends.js.reference.pr,
    x=>x.models.push(x.models[0]),
    x=>x.backends.rs.reference.classification="RTL_HOST_AUTHENTICATION_ENVELOPE",
    x=>{x.backends.net.execution.run=x.backends.rs.execution.run;x.backends.net.execution.job=x.backends.rs.execution.job}
  ];
  let rejected=0;
  for(const mutate of mutants){
    const x=JSON.parse(JSON.stringify(ledger));mutate(x);
    let failed=false;try{validate(x,parent)}catch{failed=true}
    if(!failed)throw Error("accepted negative control "+rejected);rejected++;
  }
  const p=JSON.parse(JSON.stringify(parent));p.backends.rs.cases.TXR01="PASSED";
  let failed=false;try{validate(ledger,p)}catch{failed=true}if(!failed)throw Error("accepted parent promotion");
  return {backends:Object.keys(ledger.backends).length,executed:Object.values(ledger.backends).filter(x=>x.evidenceStatus==="EXACT_HEAD_REFERENCE_EXECUTED").length,models:ledger.models.length,negativeControls:rejected+1,guestExecuted:0};
}
function validateProgress(first,second){
  for(const [k,v] of Object.entries(first.backends)){
    if(v.evidenceStatus==="EXACT_HEAD_REFERENCE_EXECUTED"&&second.backends[k].evidenceStatus!=="EXACT_HEAD_REFERENCE_EXECUTED")throw Error("executed backend evidence lost: "+k);
  }
  for(const m of first.models)if(!second.models.some(n=>JSON.stringify(n)===JSON.stringify(m)))throw Error("prior model evidence lost");
}
const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
const parent=read("contracts/theatre-transaction-recovery-candidate-v1.json");
const first=read("contracts/theatre-transaction-host-evidence-v1.json");
const second=read("contracts/theatre-transaction-host-evidence-round2-v1.json");
const a=test(first,parent),b=test(second,parent);
if(b.executed<a.executed||b.guestExecuted!==0)throw Error("evidence regression or guest promotion");
validateProgress(first,second);
let progressControls=0;
for(const mutate of [
  x=>{delete x.backends.rs.execution;x.backends.rs.evidenceStatus="MERGED_REFERENCE_NOT_REQUALIFIED"},
  x=>x.models.shift()
]){
  const x=JSON.parse(JSON.stringify(second));mutate(x);validate(x,parent);
  let rejected=false;try{validateProgress(first,x)}catch{rejected=true}
  if(!rejected)throw Error("accepted progress regression");progressControls++;
}
console.log("THEATRE_EVIDENCE_PROGRESS_PASS negativeControls="+progressControls);
console.log('THEATRE_HOST_EVIDENCE_PASS '+JSON.stringify(a));
console.log('THEATRE_HOST_EVIDENCE_ROUND2_PASS '+JSON.stringify(b));
