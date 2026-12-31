// Profile-qualified fault decoding: proposed host-only reference.
// Run: node conformance/profile-qualified-fault-decoding-v1.mjs
// An unclassified terminal fault remains terminal; this model does not admit or
// authenticate guest modules, prove resource cleanup, or cover all task faults.
function qualification(){
  // DRAFT, host reference only. Observed from Rust 520acbd9d17067456a1cba768f4de6531f94b63b,
  // src/wasm.rs blob 1e4a38f646de5030f5716fafb7e5d118c0d28952.
  // Profile identity must be independently validated by the host at admission.
  // Task v1 coverage is deliberately partial: only its documented code 7 is mapped.
  // No new terminal trap identifier or grammar is allocated here. Current trap
  // expressions handle ordinary throws; historical Rust #54 must not redefine them.
  const browser = Object.freeze(["integer_overflow","quantity_division_by_zero","heap_exhaustion","invalid_generator_state","generator_budget_exhaustion","logical_stack_exhaustion","refinement_violation","invalid_shift_distance","adt_expectation_failure"]);
  const B="atto.browser.guest.v2",T="atto.task.v1";
  function decode(profile,code){
    if(!Number.isInteger(code)||code<1||code>2147483647)return "unclassified_terminal";
    if(profile===B && code<=browser.length)return browser[code-1];
    if(profile===T && code===7)return "invalid_task_state";
    return "unclassified_terminal";
  }
  function oracle(profile,code){
    if(profile===B){switch(code){case 1:return "integer_overflow";case 2:return "quantity_division_by_zero";case 3:return "heap_exhaustion";case 4:return "invalid_generator_state";case 5:return "generator_budget_exhaustion";case 6:return "logical_stack_exhaustion";case 7:return "refinement_violation";case 8:return "invalid_shift_distance";case 9:return "adt_expectation_failure";}}
    if(profile===T&&code===7)return "invalid_task_state";
    return "unclassified_terminal";
  }
  const profiles=[B,T,"atto.browser.guest.v1","atto.browser.guest.v3",null,undefined,"__proto__",""];
  const codes=[...Array.from({length:256},(_,i)=>i),-1,-2147483648,2147483647,2147483648,NaN,Infinity,0.5,"7",null,undefined];
  function compare(decoder){
    let comparisons=0,defects=0;
    for(const profile of profiles)for(const code of codes){
      comparisons++;
      if(decoder(profile,code)!==oracle(profile,code))defects++;
    }
    return {comparisons,defects};
  }
  const actual=compare(decode);
  if(actual.defects!==0)throw Error("reference differs from independent switch oracle");
  const controls=[
    compare((p,c)=>decode(B,c)),
    compare((p,c)=>p===B&&c===4?"explicit_terminal_trap":decode(p,c)),
    compare((p,c)=>decode(p,c)==="unclassified_terminal"?"normal_return":decode(p,c))
  ];
  if(controls.some(x=>x.defects===0))throw Error("mutation survived");
  if(new Set(browser).size!==browser.length)throw Error("duplicate browser identity");
  return {comparisons:actual.comparisons,defects:actual.defects,mutation_controls:controls.map(x=>x.defects),browser_ids:browser.length,task_ids:1};
}
console.log(JSON.stringify(qualification()));
