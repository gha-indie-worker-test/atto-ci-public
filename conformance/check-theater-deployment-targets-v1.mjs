// Target-inventory checker, not a guest-evidence authenticator or merge gate.
// The v1 registry intentionally accepts NOT_EXECUTED only. Future evidence must
// be independently authenticated in a separate versioned conformance receipt.
import {readFileSync} from 'node:fs';
function checkRegistry(reg) {
 const profiles=["java","llvm","wasm","forge","net","cranelift","rs","js","hdl","realtime"];
 const required=["exact_compiler_commit","compiler_root_tree","fixture_blob_sha","target_profile","toolchain","generated_artifact_digest","executed_steps","expected_observable_outcome","actual_observable_outcome"];
 const assert=(ok,why)=>{if(!ok)throw new Error(why)};
 const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
 const keys=(o,k)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&same(Object.keys(o).sort(),[...k].sort());
 assert(reg&&reg.version===1&&reg.status==="PROPOSED","registry must remain target-only v1");
 assert(same(reg.backends,profiles),"backend inventory mismatch");
 assert(same(reg.required_receipt,required),"receipt inventory mismatch");
 assert(Array.isArray(reg.cases)&&reg.cases.length===12,"case count mismatch");
 let guest=0,host=0;
 for(let i=0;i<reg.cases.length;i++){
   const c=reg.cases[i];
   assert(keys(c,["id","description","kind","evidence"]),"unexpected case keys");
   assert(c.id===`THEATER-${String(i+1).padStart(3,"0")}`,"missing, duplicate or reordered case");
   assert(typeof c.description==="string"&&c.description.trim().length>0,"missing description");
   if(i===0){
     assert(c.kind==="host-tooling","host tooling cannot be a guest result");
     assert(keys(c.evidence,["status","note"])&&c.evidence.status==="NOT_EXECUTED"&&typeof c.evidence.note==="string"&&c.evidence.note.trim().length>0,"invalid host status");
     host++;
   }else{
     assert(c.kind==="guest-runtime"&&keys(c.evidence,profiles),"guest profile inventory mismatch");
     for(const b of profiles){
       const e=c.evidence[b];
       assert(keys(e,["status","receipt"])&&e.status==="NOT_EXECUTED"&&e.receipt===null,"target registry cannot certify execution; separate authenticated evidence required");
       guest++;
     }
   }
 }
 return {guest,host};
}
function mutationChecks(reg,checkRegistry){
 const tests=[
 ["missing-profile",r=>delete r.cases[1].evidence.llvm],
 ["duplicate-case",r=>r.cases[2].id=r.cases[1].id],
 ["invented-pass",r=>r.cases[1].evidence.java.status="PASS"],
 ["host-substitution",r=>r.cases[1].evidence.java={status:"PASS",receipt:{executed_steps:5,kind:"host-model"}}],
 ["unsupported-without-review",r=>r.cases[1].evidence.hdl.status="UNSUPPORTED"],
 ["unverified-receipt",r=>r.cases[1].evidence.net.receipt={executed_steps:0}],
 ["host-to-guest",r=>r.cases[0].kind="guest-runtime"],
 ["missing-receipt-field",r=>r.required_receipt.pop()],
 ["extra-profile",r=>r.cases[1].evidence.other={status:"NOT_EXECUTED",receipt:null}],
 ["duplicate-profile",r=>r.backends[1]=r.backends[0]],
 ["wrong-schema",r=>r.version=2],
 ["missing-case",r=>r.cases.pop()]
 ];
 const rejected=[];
 for(const [name,mutate] of tests){
  const copy=JSON.parse(JSON.stringify(reg));mutate(copy);
  let failed=false;try{checkRegistry(copy)}catch{failed=true}
  if(!failed)throw Error(`Mutation survived: ${name}`);rejected.push(name);
 }
 return rejected;
}
const registry=JSON.parse(readFileSync(new URL('./theater-distributed-deployment-v1.json',import.meta.url),'utf8'));
console.log(JSON.stringify({...checkRegistry(registry),rejected:mutationChecks(registry,checkRegistry)},null,2));
