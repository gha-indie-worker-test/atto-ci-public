// GPU device-wide quarantine and generation-fenced loans. Source-free reference only.
function verifyGpuFenceModel() {
  // Fixed two queues, one device allocation, at most two submissions per queue.
  // All transitions are atomic abstract operations; no fairness/driver/refinement theorem.
  const modes=["none","read","write"];
  const mutations=["cancel-releases","unknown-releases","foreign-event","stale-event","admit-quarantined","write-overlap","duplicate-completion"];
  const initial={quarantine:false,q:[0,1].map(()=>({gen:0,phase:"idle",loan:"none",cancel:false,wakes:0}))};
  const key=s=>JSON.stringify(s);
  function step(s,a,mut=""){
    const t={quarantine:s.quarantine,q:s.q.map(x=>({...x}))};
    const x=t.q[a.i], old=s.q[a.i], peer=s.q[1-a.i];
    const finish=()=>{x.phase="done";x.loan="none";x.wakes++;};
    switch(a.op){
      case "submit":
        if ((old.phase==="idle"||old.phase==="done")&&old.gen<2&&(!s.quarantine||mut==="admit-quarantined")&&
            (peer.loan==="none"||(a.loan==="read"&&peer.loan==="read")||mut==="write-overlap")){
          Object.assign(x,{gen:old.gen+1,phase:"live",loan:a.loan,cancel:false,wakes:0});
        }break;
      case "cancel":
        if(old.phase==="live"||old.phase==="unknown"){x.cancel=true;if(mut==="cancel-releases")finish();}break;
      case "unknown":
        if(old.phase==="live"){x.phase="unknown";t.quarantine=true;if(mut==="unknown-releases")finish();}break;
      case "event":
        if((a.origin===a.i||mut==="foreign-event")&&(a.gen===old.gen||mut==="stale-event")&&
           (old.phase==="live"||old.phase==="unknown"||(mut==="duplicate-completion"&&old.phase==="done")))finish();
        break;
      default:throw Error(a.op);
    }
    return t;
  }
  function invariant(s,t,a){
    const x=s.q[a.i],y=t.q[a.i],p=t.q[1-a.i];
    if(t.q.some(q=>((q.phase==="live"||q.phase==="unknown")!==(q.loan!=="none"))))return "loan/physical state";
    if(t.q.every(q=>q.loan!=="none")&&t.q.some(q=>q.loan==="write"))return "exclusive write";
    if(t.q.some(q=>q.wakes!==Number(q.phase==="done")))return "exactly-once completion";
    if(key(p)!==key(s.q[1-a.i]))return "cross-queue change";
    if(s.quarantine&&!t.quarantine)return "quarantine cleared without recovery";
    if(s.quarantine&&a.op==="submit"&&key(x)!==key(y))return "admission while quarantined";
    if(a.op==="cancel"&&(x.phase!==y.phase||x.loan!==y.loan||x.wakes!==y.wakes))return "cancel is not quiescence";
    if(a.op==="unknown"&&(x.loan!==y.loan||x.wakes!==y.wakes))return "unknown is not quiescence";
    if(a.op==="event"&&(a.origin!==a.i||a.gen!==x.gen)&&key(x)!==key(y))return "event identity mismatch";
    return null;
  }
  const actions=[];
  for(let i=0;i<2;i++){
    for(const loan of modes.slice(1))actions.push({i,op:"submit",loan});
    actions.push({i,op:"cancel"},{i,op:"unknown"});
    for(let origin=0;origin<2;origin++)for(let gen=0;gen<=2;gen++)actions.push({i,op:"event",origin,gen});
  }
  const states=[initial],seen=new Set([key(initial)]),witnesses={};let edges=0,readSharing=false,reuse=false,quarantined=false;
  for(let k=0;k<states.length;k++){
    const s=states[k];
    readSharing ||= s.q.every(q=>q.loan==="read");
    reuse ||= s.q.some(q=>q.gen===2&&q.phase==="live");
    quarantined ||= s.quarantine&&s.q.some(q=>q.phase==="unknown");
    for(const a of actions){
      const t=step(s,a);edges++;
      const error=invariant(s,t,a);
      if(error)throw Error(error+" "+key({s,a,t}));
      const k2=key(t);if(!seen.has(k2)){seen.add(k2);states.push(t);}
      for(const m of mutations)if(!witnesses[m]){
        const issue=invariant(s,step(s,a,m),a);
        if(issue)witnesses[m]={issue,state:s,action:a};
      }
    }
  }
  if(!readSharing||!reuse||!quarantined||mutations.some(m=>!witnesses[m]))throw Error("vacuous coverage or surviving mutation");
  return {classification:"BOUNDED_ABSTRACT_GPU_FENCE_MODEL_ONLY",states:seen.size,edges,mutationsKilled:Object.keys(witnesses).length,witnesses,readSharing,reuse,quarantined};
}
console.log(JSON.stringify(verifyGpuFenceModel()));
