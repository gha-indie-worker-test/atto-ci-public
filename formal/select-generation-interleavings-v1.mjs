// Bounded dynamic-select registration/generation interleaving reference.
// Two immutable key layouts, two registrations, two arms, one mutation.
// Enumerates serialized admission, cancellation, default, and commit events.
// Does not model actual thread memory ordering, readiness, physical waiter
// detachment or compiled guest lowering. No backend qualification implied.
// Companion Java PR #2446, exact head 925dc135695c01470cb30e61179fa2aab1e3f97e.
function verifyInterleavings(){
  // Two generations, two registrations, two arms. Generation 1 has a
  // different key layout. All events are coordinator-linearized.
  const initial={generation:0,cursors:[0,-1],slots:[null,null]};
  const actions=["mutate","arm0","arm1","cancel0","cancel1","default0","default1","commit00","commit01","commit10","commit11"];
  function transition(s,a,mutant){
    const n={generation:s.generation,cursors:[...s.cursors],slots:s.slots.map(x=>x&&{...x})};
    if(a==="mutate"){
      if(s.generation!==0)return null;
      n.generation=1;n.cursors[1]=s.cursors[0];return n;
    }
    const slot=Number(a.startsWith("commit")?a.at(-2):a.at(-1));
    const old=s.slots[slot];
    if(a.startsWith("arm")){
      if(old!==null)return null;
      n.slots[slot]={generation:s.generation,status:"pending",winner:-1,key:"",publications:0};return n;
    }
    if(old===null)return null;
    if(old.status!=="pending"){
      if(mutant==="duplicate-publication"&&a.startsWith("commit")){n.slots[slot].publications++;return n;}
      return null;
    }
    if(a.startsWith("cancel")||a.startsWith("default")){
      n.slots[slot].status=a.startsWith("cancel")?"cancelled":"default";
      n.slots[slot].publications=1;
      if(mutant==="cancel-spends-credit"&&a.startsWith("cancel"))n.cursors[old.generation]=1-n.cursors[old.generation];
      return n;
    }
    const winner=Number(a.at(-1));
    n.slots[slot]={...old,status:"committed",winner,key:`${mutant==="wrong-key-generation"?s.generation:old.generation}:${winner}`,publications:1};
    n.cursors[mutant==="late-winner-rotates-current"?s.generation:old.generation]=1-winner;
    return n;
  }
  function violation(s,a,n){
    if(a==="mutate"){
      if(n.cursors[0]!==s.cursors[0]||n.cursors[1]!==s.cursors[0])return "generation snapshot mismatch";
      return null;
    }
    const slot=Number(a.startsWith("commit")?a.at(-2):a.at(-1));
    const old=s.slots[slot],next=n.slots[slot];
    if(next.publications>1)return "duplicate terminal publication";
    if(old&&old.status!=="pending")return "terminal registration changed";
    if(old&&next.generation!==old.generation)return "registration generation changed";
    const expected=[...s.cursors];
    if(a.startsWith("commit")){
      const winner=Number(a.at(-1));
      expected[old.generation]=1-winner;
      if(next.key!==`${old.generation}:${winner}`)return "winner key from wrong generation";
    }
    if(JSON.stringify(expected)!==JSON.stringify(n.cursors))return "incorrect generation or noncommit cursor rotation";
    return null;
  }
  function explore(mutant){
    const q=[{s:initial,t:[]}],seen=new Set([JSON.stringify(initial)]);let edges=0;
    for(let i=0;i<q.length;i++){const {s,t}=q[i];for(const a of actions){const n=transition(s,a,mutant);if(!n)continue;edges++;const bad=violation(s,a,n);if(bad)return {states:seen.size,edges,violation:bad,witness:[...t,a]};const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push({s:n,t:[...t,a]});}}}
    return {states:seen.size,edges,violation:null};
  }
  const reference=explore("none");if(reference.violation)throw Error(JSON.stringify(reference));
  const mutants={};for(const m of ["duplicate-publication","cancel-spends-credit","wrong-key-generation","late-winner-rotates-current"]){const r=explore(m);if(!r.violation)throw Error("undetected "+m);mutants[m]=r;}
  return {reference,mutants};
}
console.log(JSON.stringify(verifyInterleavings(),null,2));
