// Scoped finite static invocation resolution model, not production proof.
// Distinguish an ordinary nominal member from the private bare-call marker.
const kinds=["none","file","local-scalar","local-closure","nominal","actor","enum"];
const contexts=["top-level","class","actor","cleanup","field-init"];
const members=["call","bare-call","apply","other"];
function policy(k,ctx,m,hidden,lexical){
  // The limited named-function pilot admits only an unshadowed file name
  // in a top-level callable body; existing local closure lowering is separate.
  if(m==="call"||m==="bare-call"){
    if(lexical||hidden) return m==="bare-call"?"reject":"ordinary";
    if(k==="file"&&ctx==="top-level") return "direct";
    if(k==="local-closure"&&ctx==="top-level") return "local";
    return m==="bare-call"?"reject":"ordinary";
  }
  return "ordinary";
}
function candidate(k,ctx,m,hidden,lexical,mutant=""){
  const intrinsic=m==="call"||m==="bare-call";
  if(!intrinsic)return "ordinary";
  const unshadowed=(!hidden&&!lexical)||mutant==="ignore-shadow";
  if(unshadowed&&(ctx==="top-level"||mutant==="ignore-context")){
    if(k==="file"||(mutant==="nominal-global"&&k==="nominal"))return "direct";
    if(k==="local-closure")return "local";
  }
  return m==="bare-call"&&mutant!=="bare-fallback"?"reject":"ordinary";
}
let checked=0, admitted=0, rejected=0, ordinary=0;
const mutants={"ignore-shadow":0,"ignore-context":0,"nominal-global":0,"bare-fallback":0};
for(const k of kinds)for(const ctx of contexts)for(const m of members)
for(const hidden of [false,true])for(const lexical of [false,true]){
  const expected=policy(k,ctx,m,hidden,lexical);
  const observed=candidate(k,ctx,m,hidden,lexical);
  if(observed!==expected)throw Error("resolution counterexample");
  checked++;
  if(expected==="direct"||expected==="local")admitted++;
  else if(expected==="reject")rejected++;else ordinary++;
  for(const mutant in mutants)if(candidate(k,ctx,m,hidden,lexical,mutant)!==expected)mutants[mutant]++;
}
if(Object.values(mutants).some(n=>n===0))throw Error("undetected weakened rule");
const result={checked,admitted,rejected,ordinary,mutants};
console.log(JSON.stringify(result));
