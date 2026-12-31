// Finite retirement ranking proof under explicit progress fairness.
// A nonterminal stutter may repeat forever without fairness; no unconditional liveness claim.
function verifyRetirementRank() {
  // Abstract bounded close/drain/reclaim protocol. No implementation refinement.
  // Each accepted lease has an identity; pending admissions are cancelled on close.
  const actions=["admit0","admit1","admit2","claim0","claim1","claim2","cancel0","cancel1","cancel2","release0","release1","release2","close","reclaim"];
  const count=(a,v)=>a.filter(x=>x===v).length;
  const key=s=>`${s.phase}:${s.slots.join("")}`;
  // phase: open, draining, reclaimed. slots: unused, pending, held, settled.
  function next(s,a,mutant){
    const t={phase:s.phase,slots:s.slots.slice()};
    if(a==="close"){
      if(s.phase===0){t.phase=1;t.slots=t.slots.map(x=>x===1?3:x);}
      return t;
    }
    if(a==="reclaim"){
      if(s.phase===1&&(count(s.slots,2)===0||mutant==="early"))t.phase=2;
      return t;
    }
    const i=Number(a.at(-1));
    if(a.startsWith("admit")&&s.slots[i]===0&&(s.phase===0||mutant==="late")&&count(s.slots,1)+count(s.slots,2)<2)t.slots[i]=1;
    if(a.startsWith("claim")&&s.phase===0&&s.slots[i]===1)t.slots[i]=2;
    if(a.startsWith("cancel")&&s.slots[i]===1)t.slots[i]=3;
    if(a.startsWith("release")&&s.slots[i]===2&&mutant!=="stall")t.slots[i]=3;
    return t;
  }
  // Under closure, rank is retained physical leases plus one reclaim obligation.
  const rank=s=>s.phase===2?0:1+count(s.slots,2);
  function audit(mutant){
    const initial={phase:0,slots:[0,0,0]},queue=[initial],seen=new Set([key(initial)]);
    let edges=0,closed=0,progress=0,stutter=0,unfair=0;
    for(let i=0;i<queue.length;i++){
      const s=queue[i];let enabled=0;
      if(s.phase!==0)closed++;
      for(const a of actions){
        const t=next(s,a,mutant);edges++;
        if(t.phase!==0&&count(t.slots,1)>0)return {bad:"closed-pending"};
        if(t.phase===2&&count(t.slots,2)>0)return {bad:"premature-reclaim"};
        if(s.phase!==0){
          if(t.phase<s.phase||rank(t)>rank(s))return {bad:"rank-increase"};
          const required=s.phase===1&&((a.startsWith("release")&&s.slots[Number(a.at(-1))]===2)||(a==="reclaim"&&count(s.slots,2)===0));
          if(required){
            if(rank(t)>=rank(s))return {bad:"progress-stall"};
            enabled++;progress++;
          }else{
            if(key(s)!==key(t))return {bad:"non-progress-mutation"};
            stutter++;
            if(s.phase===1)unfair++;
          }
        }
        const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
      }
      if(s.phase===1&&enabled===0)return {bad:"deadlock"};
    }
    return {states:seen.size,edges,closed,progress,stutter,unfair};
  }
  const baseline=audit(null);
  if(baseline.bad||!baseline.unfair)throw Error("baseline or unfair witness missing");
  const mutations=["early","late","stall"].map(m=>({mutation:m,...audit(m)}));
  if(mutations.some(x=>!x.bad))throw Error("mutation survived");
  return {baseline,mutations};
}
console.log(JSON.stringify(verifyRetirementRank()));
