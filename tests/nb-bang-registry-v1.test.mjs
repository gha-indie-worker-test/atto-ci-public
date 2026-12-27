// HOST_ONLY: contract registry integrity, never compiler/guest evidence.
import {readFileSync} from 'node:fs';
import test from 'node:test';
function validate(c){
 const require=(x,m)=>{if(!x)throw Error(m)};
 require(c.schema_version===1&&c.contract==="nb-bang-async-disposition-v1"&&c.status==="not_executed","bad contract or premature certification");
 const backends=["java","llvm","rs","rust","wasm","net","forge","cranelift","js","atto","hdl","realtime","wasmtime","mini"];
 require(Object.keys(c.backend_evidence).length===backends.length&&backends.every(b=>c.backend_evidence[b]==="not_executed"),"backend evidence missing or promoted");
 const ids=new Map();
 for(const x of c.cases){
  require(typeof x.id==="string"&&x.id.length>0&&!ids.has(x.id),"missing/duplicate case ID");ids.set(x.id,x);
  require(typeof x.source==="string"&&x.source.includes("fnc main"),"missing candidate program");
  require(x.expect&&((Number.isInteger(x.expect.exit)&&!Object.hasOwn(x.expect,"reject"))||(!Object.hasOwn(x.expect,"exit")&&typeof x.expect.reject==="string"&&x.expect.reject.length>0)),"ambiguous outcome");
  require(x.mode!=="negative"||x.expect.reject,"negative case credited as success");
 }
 const required=["read-command-capture","read-operator-capture","reverse-write","write-completion","read-completion","task-completion","task-value","task-discard","pump-forward","pump-reverse","future-not-int","wrong-payload","bang-select-retired","typed-future-select-control"];
 require(required.every(id=>ids.has(id)),"required case missing");
 for(const x of c.cases){
  if(x.expect.reject){const control=ids.get(x.paired_control);require(control&&Number.isInteger(control.expect.exit)&&control.id!==x.id&&control.source!==x.source,"invalid positive control");}
  else require(!x.paired_control,"positive case has control");
 }
 require(Array.isArray(c.required_runtime_discriminators)&&c.required_runtime_discriminators.length>=14&&new Set(c.required_runtime_discriminators).size===c.required_runtime_discriminators.length,"missing runtime discriminators");
 return {cases:ids.size,backends:backends.length,negative:c.cases.filter(x=>x.expect.reject).length};
}
function mutationChecks(c){
 const mutations={
  duplicate:x=>x.cases.push(x.cases[0]),
  no_control:x=>delete x.cases.find(y=>y.expect.reject).paired_control,
  negative_control:x=>{const n=x.cases.find(y=>y.expect.reject);n.paired_control=n.id;},
  fake_pass:x=>x.backend_evidence.java="passed",
  missing_backend:x=>delete x.backend_evidence.llvm,
  ambiguous_outcome:x=>{x.cases[0].expect.reject="unexpected";},
  missing_pump:x=>x.cases=x.cases.filter(y=>y.id!=="pump-reverse"),
  missing_discriminator:x=>x.required_runtime_discriminators.pop()
 };
 const rejected=[];
 for(const [name,mutate] of Object.entries(mutations)){const bad=JSON.parse(JSON.stringify(c));mutate(bad);let caught=false;try{validate(bad);}catch{caught=true;}if(!caught)throw Error("mutation survived: "+name);rejected.push(name);}
 return {baseline:validate(c),rejected};
}
test('nb! registry cannot promote unexecuted guests or credit invalid controls',()=>{const c=JSON.parse(readFileSync(new URL('../contracts/nb-bang-async-disposition-v1.json',import.meta.url),'utf8')); console.log(JSON.stringify(mutationChecks(c)));});
