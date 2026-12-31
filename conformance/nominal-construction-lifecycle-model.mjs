// Constructor lifecycle reference model v1 — bounded three-field abstraction.
// Run: node conformance/nominal-construction-lifecycle-model.mjs
// Scope: single construction; atomic validation/publication, nondeterministic field order/failure;
// no concurrency, scheduler implementation, actual layout, inheritance, or compiler proof.
// The negative controls deliberately corrupt transitions and must yield counterexamples.
function checkConstruction() {
  // Finite reference transition system, not compiler/runtime implementation.
  const fields=3, all=(1<<fields)-1;
  const initial={phase:"new",mask:0,stack:[],writes:[0,0,0],drops:[0,0,0],reserved:false,published:false,ran:false};
  function successors(s,mutant) {
    const out=[];
    const add=(label,patch)=>out.push([label,{...s,...patch}]);
    if(s.phase==="new") {add("reserve",{phase:"init",reserved:true});add("reserve denied",{phase:"failed"});}
    if(s.phase==="init"){
      for(let i=0;i<fields;i++) if(!(s.mask&(1<<i))||mutant==="double-write"){
        let writes=s.writes.slice();writes[i]++;
        add("initialize "+i,{mask:s.mask|(1<<i),stack:[...s.stack,i],writes});
      }
      add("constructor fails",{phase:"rollback"});
      if(s.mask===all) add("validate invariant",{phase:"validated"});
      if(mutant==="early-publish")add("publish early",{phase:"live",published:true});
    }
    if(s.phase==="validated"){add("publish",{phase:"live",published:true});add("cancel before publication",{phase:"rollback"});}
    if(s.phase==="live"&&!s.ran)add("dispatch",{ran:true});
    if(s.phase==="rollback"){
      if(s.stack.length){
        const i=mutant==="wrong-drop"?s.stack[0]:s.stack[s.stack.length-1],drops=s.drops.slice();drops[i]++;
        add("drop "+i,{stack:s.stack.slice(0,-1),drops});
      }else add("release",{phase:"failed",reserved:false});
      if(mutant==="early-release")add("release early",{phase:"failed",reserved:false});
    }
    return out;
  }
  function invariant(s) {
    if(s.writes.some(n=>n>1)||s.drops.some((n,i)=>n>s.writes[i]))return "affine initialization/drop";
    if(s.stack.some(i=>s.drops[i]!==0)||s.writes.some((n,i)=>n!==s.drops[i]+Number(s.stack.includes(i))))return "live field accounting";
    if(s.published&&(s.mask!==all||!s.reserved||s.phase!=="live"))return "publication requires complete live state";
    if(s.ran&&!s.published)return "dispatch before publication";
    if(s.phase==="failed"&&(s.reserved||s.published||s.stack.length||s.writes.some((n,i)=>n!==s.drops[i])))return "rollback completeness";
    return null;
  }
  function explore(mutant) {
    const queue=[[initial,[]]], seen=new Set();let edges=0,live=0,failed=0;
    for(let at=0;at<queue.length;at++){
      const [s,trace]=queue[at],key=JSON.stringify(s);
      if(seen.has(key))continue;seen.add(key);
      const error=invariant(s);if(error)return {error,trace};
      if(s.phase==="live")live++;
      if(s.phase==="failed")failed++;
      for(const [label,t] of successors(s,mutant)){edges++;queue.push([t,[...trace,label]]);}
    }
    return {states:seen.size,edges,live,failed};
  }
  const baseline=explore("");
  if(baseline.error||!baseline.live||!baseline.failed)throw Error("baseline failed");
  const mutants={};
  for(const m of ["early-publish","double-write","wrong-drop","early-release"]){const result=explore(m);if(!result.error)throw Error("surviving mutant "+m);mutants[m]=result;}
  return {baseline,mutants};
}
console.log(JSON.stringify(checkConstruction(), null, 2));
