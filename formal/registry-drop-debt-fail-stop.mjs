// Abstract experimental fail-stop policy only. No physical completion or Rust destructor guarantee.
const verify = function verify() {
  // Four independent debt bits per root: queued, claimed, external, corrupt.
  // Every set bit forbids ordinary release. The terminal outcome is an abstract
  // process outcome, not a physical I/O settlement or Rust destructor proof.
  const actions=["close","settle-queue","settle-claim","settle-external","drop","panic-drop","forget","exit"];
  const start=[];
  for(let a=0;a<16;a++)for(let b=0;b<16;b++)start.push({debt:[a,b],closed:false,outcome:"live"});
  const bit=(n,b)=>(n&b)!==0;
  function step(s,a,root,mut) {
    if(s.outcome!=="live")return null;
    let n={debt:s.debt.slice(),closed:s.closed,outcome:s.outcome};
    if(a==="close"){n.closed=true;return n;}
    if(a==="settle-queue"){if(!bit(s.debt[root],1))return null;n.debt[root]&=~1;return n;}
    if(a==="settle-claim"){if(!bit(s.debt[root],2))return null;n.debt[root]&=~2;return n;}
    if(a==="settle-external"){if(!bit(s.debt[root],4))return null;n.debt[root]&=~4;return n;}
    if(a==="forget"){n.outcome="leaked";return n;}
    if(a==="exit"){n.outcome="process-exit";return n;}
    if(a==="drop"||a==="panic-drop"){
      n.closed=true;
      let debts=mut==="first-tenant-only"?s.debt.slice(0,1):s.debt;
      let mask=mut==="omit-external"?11:mut==="omit-claimed"?13:mut==="omit-waiting"?14:mut==="omit-corrupt"?7:15;
      let dirty=debts.some(d=>(d&mask)!==0);
      if(mut==="panic-bypasses-guard"&&a==="panic-drop")dirty=false;
      n.outcome=dirty?"fail-stop":"returned";
      if(mut==="erase-debt-on-fail-stop"&&dirty)n.debt=[0,0];
      return n;
    }
    throw Error("bad action");
  }
  function inv(s,n,a){
    if(a==="drop"||a==="panic-drop"){
      const dirty=s.debt.some(Boolean);
      if(dirty&&n.outcome!=="fail-stop")return "premature-normal-return";
      if(!dirty&&n.outcome!=="returned")return "idle-drop-denied";
      if(!n.closed)return "admission-not-closed";
      if(JSON.stringify(s.debt)!==JSON.stringify(n.debt))return "invented-settlement";
    }
    if((a==="exit"||a==="forget")&&JSON.stringify(s.debt)!==JSON.stringify(n.debt))return "invented-settlement";
    return null;
  }
  function explore(mut){
    const nodes=start.slice(),seen=new Set(nodes.map(s=>JSON.stringify(s)));
    let attempts=0,edges=0,failStop=0,clean=0,forget=0,exit=0,panic=0;
    for(let j=0;j<nodes.length;j++){
      let s=nodes[j];
      for(let a of actions)for(let root=0;root<(a.startsWith("settle")?2:1);root++){
        attempts++;let n=step(s,a,root,mut);if(!n)continue;edges++;
        let err=inv(s,n,a);if(err)return {mut,violation:err,state:s,action:a,successor:n};
        if(n.outcome==="fail-stop"){failStop++;if(a==="panic-drop")panic++;}
        if(n.outcome==="returned")clean++;
        if(n.outcome==="leaked")forget++;
        if(n.outcome==="process-exit")exit++;
        let k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);nodes.push(n);}
      }
    }
    return {mut,states:nodes.length,attempts,edges,failStop,clean,forget,exit,panic};
  }
  let baseline=explore("none");if(baseline.violation||!baseline.failStop||!baseline.clean||!baseline.forget||!baseline.exit||!baseline.panic)throw Error("baseline witness failure");
  let expected={"first-tenant-only":"premature-normal-return","omit-external":"premature-normal-return","omit-claimed":"premature-normal-return","omit-waiting":"premature-normal-return","omit-corrupt":"premature-normal-return","panic-bypasses-guard":"premature-normal-return","erase-debt-on-fail-stop":"invented-settlement"};
  let controls=Object.entries(expected).map(([m,v])=>{let x=explore(m);if(x.violation!==v)throw Error(JSON.stringify(x));return x;});
  return {scope:{roots:2,debtBits:4,initialStates:start.length},baseline,controls};
};
console.log(JSON.stringify(verify()));
