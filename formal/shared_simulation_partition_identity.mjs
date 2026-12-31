// Finite sequential reference only; authentic issued tokens and single slot assumed.
function verifyPartitionIdentity(){
  // Single allocation slot, two actors, two generations, four elements.
  // Loan token = (generation, actor, ticket, lo, hi). Ticket monotonic within generation.
  const initial={gen:0,phase:"open",next:0,loans:[],old:[]};
  const key=s=>JSON.stringify(s);
  const overlap=(a,b)=>a.lo<b.hi&&b.lo<a.hi;
  function successors(s,mutant){
    const out=[];
    function add(action,t,token){out.push({action,t,token});}
    if(s.phase==="open"&&s.next<2){
      for(let actor=0;actor<2;actor++)for(let lo=0;lo<4;lo++)for(let hi=lo+1;hi<=4;hi++){
        const token={gen:s.gen,actor,ticket:s.next,lo,hi};
        if(mutant!=="overlap"&&s.loans.some(l=>overlap(l,token)))continue;
        add("grant",{...s,next:s.next+1,loans:[...s.loans,token]},token);
      }
    }
    if(s.phase==="open")add("close",{...s,phase:"closing"});
    for(const token of [...s.loans,...s.old]){
      for(let actor=0;actor<2;actor++){
        const presented={...token,actor};
        const i=s.loans.findIndex(l=>(mutant==="stale_generation"||l.gen===presented.gen)&&
          (mutant==="wrong_actor"||l.actor===presented.actor)&&l.ticket===presented.ticket&&l.lo===presented.lo&&l.hi===presented.hi);
        if(i>=0)add("release",{...s,loans:s.loans.filter((_,j)=>j!==i),old:[...s.old,s.loans[i]]},presented);
      }
    }
    if(s.phase==="closing"&&!s.loans.length)add("reclaim",{...s,phase:"reclaimed"});
    if(s.phase==="reclaimed"&&s.gen===0)add("reuse",{...s,gen:1,phase:"open",next:0});
    return out;
  }
  function violation(s,e){
    const t=e.t;
    for(let i=0;i<t.loans.length;i++){
      const a=t.loans[i];
      if(a.gen!==t.gen)return "wrong generation";
      for(let j=i+1;j<t.loans.length;j++)if(overlap(a,t.loans[j]))return "overlapping exclusive loans";
    }
    if(e.action==="release"&&!s.loans.some(l=>key(l)===key(e.token)))return "unauthenticated release";
    if(t.phase==="reclaimed"&&t.loans.length)return "reclaimed live loan";
    return null;
  }
  function explore(mutant){
    const states=[initial],seen=new Set([key(initial)]),traces=[[]];let edges=0;
    for(let i=0;i<states.length;i++)for(const e of successors(states[i],mutant)){
      edges++;const trace=[...traces[i],e.action+(e.token?":"+key(e.token):"")],error=violation(states[i],e);
      if(error)return {states:seen.size,edges,error,trace};
      const k=key(e.t);if(!seen.has(k)){seen.add(k);states.push(e.t);traces.push(trace);}
    }
    return {states:seen.size,edges,error:null,reused:states.some(s=>s.gen===1&&s.loans.length>0)};
  }
  const normal=explore(null),mutants=Object.fromEntries(["overlap","wrong_actor","stale_generation"].map(m=>[m,explore(m)]));
  if(normal.error||!normal.reused||Object.values(mutants).some(m=>!m.error))throw Error(JSON.stringify({normal,mutants}));
  return {normal,mutants};
}
console.log(JSON.stringify(verifyPartitionIdentity()));
