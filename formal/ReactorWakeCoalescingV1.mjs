// Bounded wake coalescing protocol; atomic SC abstraction, not a weak-memory proof.
// One producer, one reactor, capacities 1/2/3, four or six descriptors, sticky signal.
// No wall-clock or fairness guarantee; assumes notification eventually completes.
function verifyWake(cap,total) {
  const initial={published:0,consumed:0,p:"idle",r:"poll",armed:false,signal:false};
  const key=s=>JSON.stringify(s);
  function explore(mutant=""){
    const todo=[initial], seen=new Set([key(initial)]), predecessor=new Map();
    function witness(s,n,action) {
      const trace=[{action,state:n}];
      let k=key(s);
      while(predecessor.has(k)){const edge=predecessor.get(k);trace.push({action:edge.action,state:edge.state});k=edge.parent;}
      trace.push({action:"initial",state:initial});
      return trace.reverse();
    }
    let edges=0, sleepStates=0, drained=0, coalesced=0;
    function push(s,n,action) {
      edges++;
      if(n.consumed<s.consumed || n.published<s.published || n.published>total || n.consumed>n.published || n.published-n.consumed>cap)throw Error("queue bound");
      if(n.published-s.published!==Number(action==="publish descriptor") || n.consumed-s.consumed!==Number(action==="drain descriptor"))throw Error("nonlinear descriptor accounting");
      if(n.r==="sleep" && n.published>n.consumed && !n.signal && n.p==="idle"){const error=Error("stranded work");error.trace=witness(s,n,action);throw error;}
      const k=key(n);if(!seen.has(k)){seen.add(k);predecessor.set(k,{parent:key(s),action,state:n});todo.push(n);}
    }
    for(let i=0;i<todo.length;i++){
      const s=todo[i], work=s.published>s.consumed;
      if(s.r==="sleep")sleepStates++;
      if(s.consumed===total && s.p==="idle")drained++;
      if(s.p==="idle"&&s.published<total&&s.published-s.consumed<cap)
        push(s,{...s,published:s.published+1,p:"notify"},"publish descriptor");
      if(s.p==="notify"){
        if(!s.armed)coalesced++;
        const send=s.armed && mutant!=="drop-armed-notification" && (mutant!=="nonsticky-notification"||s.r==="sleep");
        push(s,{...s,p:"idle",armed:false,signal:s.signal||send},"exchange armed and signal");
      }
      if(s.r==="poll"){
        if(s.signal)push(s,{...s,signal:false},"consume sticky signal");
        if(work)push(s,{...s,consumed:s.consumed+1},"drain descriptor");
        else push(s,{...s,r:"arm"},"observe empty");
      }
      if(s.r==="arm")push(s,{...s,r:"check",armed:true},"arm before recheck");
      if(s.r==="check"){
        if(work && mutant!=="skip-recheck")push(s,{...s,r:"poll",armed:false},"recheck found work");
        else push(s,{...s,r:"commit"},"recheck empty");
      }
      if(s.r==="commit")push(s,{...s,r:"sleep"},"enter wait");
      if(s.r==="sleep" && s.signal)push(s,{...s,r:"poll",armed:false,signal:false},"wake");
    }
    if(!sleepStates||!drained||!coalesced)throw Error("vacuous exploration");
    return {states:seen.size,edges,sleepStates,drained,coalesced};
  }
  const result=explore(),controls={};
  for(const m of ["skip-recheck","drop-armed-notification","nonsticky-notification"]){
    try {explore(m);} catch(e){if(e.message!=="stranded work")throw e;if(!Array.isArray(e.trace)||e.trace.length<2||e.trace[0].action!=="initial")throw Error("missing counterexample trace");
      const end=e.trace.at(-1).state;
      if(end.r!=="sleep"||end.published<=end.consumed||end.signal||end.p!=="idle")throw Error("invalid counterexample terminal state");
      controls[m]={reason:e.message,trace:e.trace};continue;}
    throw Error("mutant survived "+m);
  }
  return {...result,controls};
}
const results=[];
for(const cap of [1,2,3]) for(const total of [4,6]) results.push({cap,total,...verifyWake(cap,total)});
const baseline=results.find(r=>r.cap===2&&r.total===4);
if(baseline.states!==220||baseline.edges!==400||baseline.sleepStates!==40||baseline.drained!==13||baseline.coalesced!==57)throw Error("baseline census changed");
console.log(JSON.stringify(results));
