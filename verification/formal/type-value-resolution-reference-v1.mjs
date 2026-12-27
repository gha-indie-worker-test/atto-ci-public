// Bounded abstract reference: already-resolved bindings and token roles only.
// Not a parser, generic compiler refinement, or guest execution certificate.
function runModel(){
  const kinds=["value","function","nominal","absent"];
  const roles=["type","value","member","binding","callable"];
  const replacements=["int","bool","string","float"];
  const check=(ok,label)=>{if(!ok)throw Error(label)};
  function lookup(local,global,nominal){
    if(local)return "VALUE";
    if(global==="value")return "VALUE";
    if(global==="function")return "FUNCTION_NOT_VALUE";
    if(nominal)return "TYPE_NOT_VALUE";
    return "UNBOUND";
  }
  function reference(local,global,nominal){
    const candidates=[];
    if(nominal)candidates.push([0,"TYPE_NOT_VALUE"]);
    if(global==="function")candidates.push([1,"FUNCTION_NOT_VALUE"]);
    if(global==="value")candidates.push([1,"VALUE"]);
    if(local)candidates.push([2,"VALUE"]);
    candidates.sort((a,b)=>b[0]-a[0]);
    return candidates[0]?.[1]??"UNBOUND";
  }
  function specialize(role,identifier,parameter,replacement,resolvedTypeParameter){
    if(role==="type"&&resolvedTypeParameter&&identifier===parameter)return replacement;
    return identifier;
  }
  let lookupCases=0,substitutionCases=0;
  for(const local of [false,true])for(const global of ["absent","value","function"])for(const nominal of [false,true]){
    check(lookup(local,global,nominal)===reference(local,global,nominal),"lookup disagreement");
    if(local)check(lookup(local,global,nominal)==="VALUE","local binding lost");
    if(!local&&global==="absent"&&nominal)check(lookup(local,global,nominal)==="TYPE_NOT_VALUE","nominal became value");
    lookupCases++;
  }
  for(const role of roles)for(const identifier of ["T","Other"])for(const parameter of ["T","Other"])
    for(const replacement of replacements)for(const resolved of [false,true]){
      const actual=specialize(role,identifier,parameter,replacement,resolved);
      const expected=role!=="type"||!resolved||identifier!==parameter?identifier:replacement;
      check(actual===expected,"substitution disagreement");
      if(role!=="type")check(actual===identifier,"non-type token rewritten");
      if(!resolved)check(actual===identifier,"unresolved type rewritten");
      substitutionCases++;
    }
  const mutations=[
    lookup(true,"absent",true)!=="TYPE_NOT_VALUE",
    lookup(false,"absent",true)!=="VALUE",
    lookup(false,"function",false)!=="VALUE",
    specialize("value","T","T","int",true)!=="int",
    specialize("member","T","T","int",true)!=="int",
    specialize("type","T","T","int",false)!=="int",
    specialize("type","Other","T","int",true)!=="int"
  ];
  check(mutations.every(Boolean),"mutation control lost");
  return {lookupCases,substitutionCases,mutationControls:mutations.length};
}
const result = runModel();
console.log(JSON.stringify(result));
