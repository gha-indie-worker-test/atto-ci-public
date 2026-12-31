// Source-free finite reference model only; not parser, typechecker, guest, or full proof.
// Tracks atto-spec#458. Procedural contexts excluded from new value clauses.
// This abstracts one result path, not multi-arm joins, effects, cleanup or ownership.
function verifyResultClauseModel() {
  const types=["int","bool","void"], annotations=["inferred","colon","fat","group-colon","group-fat","angle","group-after","legacy-block","postfix"];
  const contexts=["lambda","match","select","do-match","do-select"];
  const flows=["value","bare","fallthrough","diverge"];
  const mutations=["drop-declared-type","allow-duplicate","redirect-arm","unwrap-future","skip-fallthrough"];
  const counts=Object.fromEntries(mutations.map(x=>[x,0]));
  let checked=0, admitted=0;
  function reference(c,s,d,b,f,duplicate){
    const valueContext=c==="lambda"||c==="match"||c==="select";
    if(!valueContext||duplicate) return null;
    const want=s==="inferred"?b:d;
    if(f==="value"&&(want==="void"||want!==b))return null;
    if((f==="bare"||f==="fallthrough")&&want!=="void")return null;
    return [want,c==="lambda"?"CALLABLE_RETURN":"ARM_RESULT",c==="select"?"Future<"+want+">":want];
  }
  function normalize(c,s,d,b,f,duplicate,mutation){
    if(c.startsWith("do-"))return null;
    if(duplicate&&mutation!=="allow-duplicate")return null;
    const type=s==="inferred"||mutation==="drop-declared-type"?b:d;
    switch(f){
      case "value": if(type!==b||type==="void")return null;break;
      case "bare": if(type!=="void")return null;break;
      case "fallthrough": if(type!=="void"&&mutation!=="skip-fallthrough")return null;break;
    }
    const dest=c==="lambda"||mutation==="redirect-arm"?"CALLABLE_RETURN":"ARM_RESULT";
    return [type,dest,c==="select"&&mutation!=="unwrap-future"?"Future<"+type+">":type];
  }
  for(const c of contexts)for(const s of annotations)for(const d of types)for(const b of types)for(const f of flows)for(const duplicate of [false,true]){
    const expected=JSON.stringify(reference(c,s,d,b,f,duplicate));
    const actual=JSON.stringify(normalize(c,s,d,b,f,duplicate,"none"));
    checked++;
    if(expected!==actual)throw Error("normalization mismatch");
    if(expected!=="null")admitted++;
    for(const m of mutations)if(JSON.stringify(normalize(c,s,d,b,f,duplicate,m))!==expected)counts[m]++;
  }
  if(Object.values(counts).some(n=>n===0))throw Error("surviving mutation");
  return {checked,admitted,rejected:checked-admitted,mutationCounts:counts};
}
console.log(JSON.stringify(verifyResultClauseModel()));
