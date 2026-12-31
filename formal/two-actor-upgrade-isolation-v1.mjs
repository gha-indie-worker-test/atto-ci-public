// Two logical actors, at most one upgrade attempt and one message per actor.
// Sequentially consistent abstract atomic steps; no runtime/compiler claim.
function model() {
  const fresh=()=>({epoch:0,phase:"live",attempted:false,staged:null,value:0,admitted:false,completed:false,pin:-1,retired:false});
  const initial=[fresh(),fresh()];
  const actions=["admit","deliver","pin","complete0","complete1","freeze","stage","abort","commit","retire"];
  const mutants=["cross_actor_publication","publish_with_pin","dispatch_while_frozen","abort_corrupts_state","commit_drops_mail","stale_completion","early_retire"];
  const key=s=>JSON.stringify(s);
  function step(s,i,a,m="") {
    const t=s.map(x=>({...x})), x=t[i], y=t[1-i];
    switch(a){
      case "admit": if(!x.admitted)x.admitted=true; break;
      case "deliver": if((x.phase==="live"||m==="dispatch_while_frozen")&&x.admitted&&!x.completed){x.completed=true;x.value++;} break;
      case "pin": if(x.phase==="live"&&x.pin===-1)x.pin=x.epoch; break;
      case "complete0": case "complete1": if(x.pin===Number(a.at(-1))||(m==="stale_completion"&&x.pin!==-1))x.pin=-1; break;
      case "freeze": if(x.phase==="live"&&!x.attempted){x.attempted=true;x.phase="frozen";} break;
      case "stage": if(x.phase==="frozen"&&(x.pin===-1||m==="publish_with_pin")){x.phase="prepared";x.staged=x.value+10;} break;
      case "abort": if(x.phase!=="live"){x.phase="live";x.staged=null;if(m==="abort_corrupts_state")x.value++;} break;
      case "commit": if(x.phase==="prepared"&&(x.pin===-1||m==="publish_with_pin")){x.epoch=1;x.value=x.staged;x.staged=null;x.phase="live";if(m==="cross_actor_publication")y.value++;if(m==="commit_drops_mail")x.admitted=false;} break;
      case "retire": if((x.epoch===1&&x.pin!==0)||m==="early_retire")x.retired=true; break;
    }
    return t;
  }
  function violation(s,t,i,a){
    const x=s[i], z=t[i];
    if(key(s[1-i])!==key(t[1-i]))return "sibling unchanged";
    if(z.epoch<x.epoch||z.epoch>1)return "epoch monotonic";
    if(z.epoch!==x.epoch&&(a!=="commit"||x.phase!=="prepared"||x.pin!==-1||z.value!==x.staged))return "atomic quiescent publication";
    if(z.retired&&(z.epoch!==1||z.pin===0))return "no premature retirement";
    if(x.admitted&&!z.admitted||x.completed&&!z.completed||z.completed&&!z.admitted)return "mail conservation";
    if(!x.completed&&z.completed&&(x.phase!=="live"||a!=="deliver"))return "dispatch only live";
    if(a==="abort"&&(z.value!==x.value||z.epoch!==x.epoch||z.staged!==null))return "abort preserves old state";
    if(a==="complete0"&&x.pin===1&&z.pin!==1||a==="complete1"&&x.pin===0&&z.pin!==0)return "stale completion cannot release";
    if(z.value!==x.value&&a!=="deliver"&&a!=="commit")return "no other state writes";
    if(z.phase==="prepared"&&(z.pin!==-1||z.staged!==z.value+10))return "prepared migration is quiescent and private";
    return null;
  }
  const seen=new Map([[key(initial),{s:initial,trace:[]}]]), queue=[key(initial)], killed={}, coverage={simultaneousFreeze:false,mixedEpochs:false,queuedAcrossCommit:false,abortPrepared:false,retireOld:false,staleCompletion:false};
  let edges=0;
  for(let h=0;h<queue.length;h++){
    const {s,trace}=seen.get(queue[h]);
    for(let i=0;i<2;i++)for(const a of actions){
      edges++;
      const t=step(s,i,a), v=violation(s,t,i,a);
      if(v)throw Error(JSON.stringify({v,trace,i,a}));
      const x=s[i],z=t[i];
      coverage.simultaneousFreeze ||= t.every(q=>q.phase!=="live");
      coverage.mixedEpochs ||= t[0].epoch!==t[1].epoch;
      coverage.queuedAcrossCommit ||= a==="commit"&&x.epoch===0&&z.epoch===1&&z.admitted&&!z.completed;
      coverage.abortPrepared ||= a==="abort"&&x.phase==="prepared"&&z.phase==="live";
      coverage.retireOld ||= !x.retired&&z.retired;
      coverage.staleCompletion ||= a==="complete0"&&x.pin===1&&z.pin===1;
      for(const m of mutants)if(!killed[m]){
        const bad=step(s,i,a,m), why=violation(s,bad,i,a);
        if(why)killed[m]={invariant:why,trace:[...trace,[i,a]]};
      }
      const k=key(t);if(!seen.has(k)){seen.set(k,{s:t,trace:[...trace,[i,a]]});queue.push(k);}
    }
  }
  if(Object.keys(killed).length!==mutants.length||!Object.values(coverage).every(Boolean))throw Error("vacuous model");
  return {classification:"BOUNDED_ABSTRACT_TWO_ACTOR_ONLY",states:seen.size,edges,mutationsKilled:Object.keys(killed).length,coverage,killed};
}
console.log(JSON.stringify(model(), null, 2));
