// Bounded reference only: single reusable slot, three generations; no implementation, liveness or timing proof.
function verify(){
  // One reusable slot; three generations, two independent cancellation sources.
  // Requesting cleanup is not the same transition as acknowledging settlement.
  const initial={g:0,p:"vacant",debt:0,settled:0,cancelled:false,published:false};
  const actions=["acquire","suspend","resume","exit","cancel-a","cancel-b","publish","ack-1","ack-2","ack-3"];
  const copy=s=>({...s});
  const isCancel=a=>a==="cancel-a"||a==="cancel-b";
  function step(s,a,mutant){
    const t=copy(s);
    if(a==="acquire"&&(s.p==="vacant"||s.p==="released"&&s.published)&&s.g<3){
      return {...t,g:s.g+1,p:"live",debt:0,cancelled:false,published:false};
    }
    if(a==="suspend"&&s.p==="live"){t.p="suspended";return t}
    if(a==="resume"&&s.p==="suspended"){t.p="live";return t}
    if(a==="exit"&&s.p==="live"){t.p="closing";t.debt=1;return t}
    if(isCancel(a)&&["live","suspended","closing","released"].includes(s.p)&&!s.published){
      t.cancelled=true;
      if(s.p==="live"||s.p==="suspended"){t.p="closing";t.debt=1}
      else if(mutant==="double-request"&&s.p==="closing"){t.debt++}
      return t
    }
    if(a.startsWith("ack-")&&s.p==="closing"&&(Number(a.slice(4))===s.g||mutant==="stale-ack")){
      t.p="released";t.debt=0;t.settled=s.g;return t;
    }
    if(a==="publish"&&((s.p==="released"&&s.debt===0)||mutant==="early-publish"&&s.p==="closing")&&!s.published){
      t.published=true;return t;
    }
    if(mutant==="reacquire-pending"&&a==="acquire"&&s.p==="closing"&&s.g<3){
      return {...t,g:s.g+1,p:"live",debt:0,cancelled:false,published:false};
    }
    return null;
  }
  function check(s,t,a){
    if(t.debt!==Number(t.p==="closing"))throw Error("one outstanding cleanup obligation");
    if(t.published&&(t.p!=="released"||t.settled!==t.g||t.debt!==0))throw Error("publication before settlement");
    if(t.p==="released"&&(t.settled!==t.g||t.debt!==0))throw Error("release identity mismatch");
    if(t.g!==s.g&&(a!=="acquire"||!(s.p==="vacant"||s.p==="released"&&s.published)))throw Error("reused capacity before settlement");
    if(t.settled!==s.settled&&(s.p!=="closing"||a!=="ack-"+s.g||t.settled!==s.g))throw Error("stale or forged cleanup acknowledgement");
    if(t.p==="closing"&&s.p==="closing"&&t.g!==s.g)throw Error("lost pending cleanup identity");
    if(isCancel(a)&&s.p==="closing"&&(t.p!==s.p||t.debt!==s.debt))throw Error("cancellation duplicated or discharged cleanup");
    if((a==="suspend"||a==="resume")&&(t.settled!==s.settled||t.debt!==s.debt))throw Error("suspension changed cleanup ownership");
  }
  function explore(mutant){
    const key=s=>JSON.stringify(s),queue=[initial],seen=new Set([key(initial)]);let accepted=0,rejected=0;
    for(let i=0;i<queue.length;i++)for(const a of actions){
      const s=queue[i],t=step(s,a,mutant);if(!t){rejected++;continue}
      accepted++;check(s,t,a);const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t)}
    }
    if(mutant==="none"&&!queue.some(s=>s.g===3&&s.published&&s.cancelled))throw Error("missing reuse witness");
    return {states:seen.size,accepted,rejected};
  }
  const result=explore("none"),controls={};
  for(const mutant of ["double-request","stale-ack","early-publish","reacquire-pending"]){
    try{explore(mutant)}catch(e){controls[mutant]=e.message}
    if(!controls[mutant])throw Error("survived mutation "+mutant);
  }
  return {...result,controls};
}
console.log(JSON.stringify(verify()));
