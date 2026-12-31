import {readFileSync} from 'node:fs';
const registry=JSON.parse(readFileSync(new URL('../contracts/architecture-gitops-v1.json',import.meta.url),'utf8'));
const profiles=["atto","cranelift","forge","hdl","java","js","llvm","mini","net","realtime","rs","rust","wasm","wasmtime"];
const ids=Array.from({length:18},(_,i)=>"ARCH"+String(i+1).padStart(2,"0"));
const exact=(actual,expected)=>Array.isArray(actual)&&actual.length===expected.length&&new Set(actual).size===expected.length&&expected.every(x=>actual.includes(x));
function validate_registry(r){
 if(r.status!=="PROPOSED_NOT_RATIFIED"||r.version!==1||r.evidence.host_model_is_guest_evidence!==false||r.evidence.exact_commit_tree!==true||r.evidence.compiler_digest!==true||r.evidence.positive_negative!==true||r.evidence.actual_steps!==true)throw Error("evidence gate");
 if(!exact(r.backend_profiles,profiles))throw Error("profile coverage");
 if(!Array.isArray(r.cases)||!exact(r.cases.map(c=>c.id),ids))throw Error("case coverage");
 for(const c of r.cases){
  if(typeof c.positive!=="string"||typeof c.negative!=="string"||!c.positive.trim()||!c.negative.trim()||c.positive.trim()===c.negative.trim())throw Error("missing controls");
  if(!exact(Object.keys(c.backend_results),profiles)||profiles.some(p=>c.backend_results[p]!=="NOT_EXECUTED"))throw Error("unsupported evidence promotion");
 }
 return r.cases.length*r.backend_profiles.length;
}
function test_registry(r,v){
 const cells=v(r);let checks=1;
 const swap=(c)=>({...r,cases:[c,...r.cases.slice(1)]});
 const bads=[{...r,status:"PASSED"},{...r,backend_profiles:r.backend_profiles.slice(1)},{...r,backend_profiles:["invented",...r.backend_profiles.slice(1)]},{...r,cases:[...r.cases.slice(1),r.cases[1]]},swap({...r.cases[0],id:"ARCH99"}),{...r,evidence:{...r.evidence,host_model_is_guest_evidence:true}},{...r,evidence:{...r.evidence,exact_commit_tree:"true"}},swap({...r.cases[0],backend_results:{...r.cases[0].backend_results,java:"PASSED"}}),swap({...r.cases[0],negative:" "}),swap({...r.cases[0],positive:42}),swap({...r.cases[0],backend_results:{...r.cases[0].backend_results,java:undefined}})];
 for(const x of bads){let rejected=false;try{v(x)}catch{rejected=true}if(!rejected)throw Error("bad registry accepted");checks++}
 return {cells,checks};
}
console.log(test_registry(registry,validate_registry));
