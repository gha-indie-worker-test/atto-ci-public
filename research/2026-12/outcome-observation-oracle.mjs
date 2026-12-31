// Research prototype; NOT normative or guest evidence.
// Executable specifications and differential testing; SpecTec, https://doi.org/10.1145/3656440
// Existing numeric guest manifests and legacy oreslang-platform-conformance#579 trace-refinement ledger remain authoritative for provenance. This is only a pure observation comparator, not an evidence validator.
// Run: node research/2026-12/outcome-observation-oracle.mjs
function test(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 function same(a,b){
  const ok=x=>x&&["return","throw","raise","panic"].includes(x.kind)&&typeof x.code==="string"&&Array.isArray(x.effects)&&x.effects.every(e=>typeof e==="string");
  if(!ok(a)||!ok(b))throw Error("unknown semantic outcome");
  return a.kind===b.kind&&a.code===b.code&&a.effects.length===b.effects.length&&a.effects.every((e,i)=>e===b.effects[i]);
 }
 const outcomes=[];for(const kind of ["return","throw","raise","panic"])for(const code of ["0","1","overflow"])for(const effects of [[],["write"],["send"],["send","write"],["write","send"]])outcomes.push({kind,code,effects});
 let cases=0;for(let i=0;i<outcomes.length;i++)for(let j=0;j<outcomes.length;j++){assert(same(outcomes[i],outcomes[j])===(i===j),"outcome identity");cases++}
 assert(same({...outcomes[0],platformExit:70},{...outcomes[0],platformExit:1}),"platform codes are not semantic identity once independently mapped");
 let rejected=false;try{same({kind:"not_executed"},outcomes[0])}catch{rejected=true}assert(rejected,"unexecuted is not an observation");
 return {cases,scope:"60 abstract semantic outcomes; trusted mapping and guest provenance outside model"};
}
console.log(JSON.stringify(test()));
