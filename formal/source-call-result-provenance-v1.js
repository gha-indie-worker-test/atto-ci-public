// Proposed model for internal task envelopes versus explicit guest Future values.
// Run: node formal/source-call-result-provenance-v1.js
function verifyResultProvenance(){
  // MODEL_ONLY: idealized tagged result boundary. The real Java implementation
  // has not yet been shown to refine this contract.
  const routes=["direct","named-value","field-value"];
  const declarations=["ordinary","future"];
  const results=["value","guest-future","task-pending","task-completed-value","task-completed-future","task-failed"];
  const decisions=["deliver-value","deliver-future","suspend-task","forward-task-future","deliver-failure","deny-guard","deny-shape"];
  const oracle={
    ordinary:{
      value:["deliver-value","deliver-value"],
      "guest-future":["deny-shape","deny-shape"],
      "task-pending":["suspend-task","deny-guard"],
      "task-completed-value":["deliver-value","deliver-value"],
      "task-completed-future":["deny-shape","deny-shape"],
      "task-failed":["deliver-failure","deliver-failure"]
    },
    future:{
      value:["deny-shape","deny-shape"],
      "guest-future":["deliver-future","deliver-future"],
      "task-pending":["forward-task-future","forward-task-future"],
      "task-completed-value":["deny-shape","deny-shape"],
      "task-completed-future":["deliver-future","deliver-future"],
      "task-failed":["forward-task-future","forward-task-future"]
    }
  };
  function classify(route,decl,result,guard,mutant=""){
    if(mutant==="field-loses-metadata"&&route==="field-value")decl="future";
    if(mutant==="auto-await-guest"&&result==="guest-future")return guard?"deny-guard":"suspend-task";
    if(mutant==="leak-internal-task"&&decl==="ordinary"&&result.startsWith("task-"))return "deliver-future";
    if(result==="value")return decl==="ordinary"?"deliver-value":"deny-shape";
    if(result==="guest-future")return decl==="future"?"deliver-future":"deny-shape";
    if(result==="task-completed-value")return decl==="ordinary"?"deliver-value":"deny-shape";
    if(result==="task-completed-future")return decl==="future"?"deliver-future":"deny-shape";
    if(result==="task-failed")return decl==="ordinary"?"deliver-failure":"forward-task-future";
    if(result==="task-pending"){
      if(decl==="future")return "forward-task-future";
      return guard&&mutant!=="guard-ignored"?"deny-guard":"suspend-task";
    }
    throw Error("unknown result kind");
  }
  let checks=0;const census=Object.fromEntries(decisions.map(x=>[x,0])),witnesses={};
  const mutants=["field-loses-metadata","auto-await-guest","leak-internal-task","guard-ignored"];
  for(const route of routes)for(const declaration of declarations)for(const result of results)for(const guard of [false,true]){
    const want=oracle[declaration][result][Number(guard)];
    const actual=classify(route,declaration,result,guard);
    checks++;census[actual]++;
    if(actual!==want)throw Error(JSON.stringify({route,declaration,result,guard,want,actual}));
    for(const mutant of mutants){if(witnesses[mutant])continue;const bad=classify(route,declaration,result,guard,mutant);if(bad!==want)witnesses[mutant]={route,declaration,result,guard,want,bad};}
  }
  if(Object.keys(witnesses).length!==mutants.length||Object.values(census).some(n=>n===0))throw Error("vacuous result provenance model");
  return {classification:"MODEL_ONLY",checks,violations:0,census,mutants:witnesses};
}
console.log(JSON.stringify(verifyResultProvenance(), null, 2));
