// Explicit finite transition exploration; assumes atomic commits, not a concurrent runtime proof.
function explore(mode="atomic"){
  // One shared receipt, two racing requests, bounded epochs 0..1.
  // A checked request retains a cached preflight result; actual admission rechecks.
  // A receipt is valid for epoch 0 only. Changes to context revoke it.
  const initial={epoch:0,used:false,live:true,phase:[0,0],effect:0};
  const key=s=>JSON.stringify(s);
  const queue=[{s:initial,path:[]}],seen=new Set([key(initial)]);
  let edges=0,unsafe=null;
  while(queue.length){
    const {s,path}=queue.shift();
    const events=[];
    if(s.epoch===0)events.push(["rotate",null]);
    if(s.live)events.push(["revoke",null]);
    for(let i=0;i<2;i++){
      if(s.phase[i]===0)events.push(["preflight",i],["cancel",i]);
      if(s.phase[i]===1)events.push(["commit",i],["cancel",i]);
    }
    for(const [event,i] of events){
      const n={...s,phase:s.phase.slice()};
      const valid=s.live&&s.epoch===0&&!s.used;
      if(event==="rotate")n.epoch=1;
      if(event==="revoke")n.live=false;
      if(event==="preflight")n.phase[i]=valid?1:2;
      if(event==="cancel")n.phase[i]=2;
      if(event==="commit"){
        n.phase[i]=2;
        const permitted=mode==="cached"?true:mode==="no-replay"?s.live&&s.epoch===0:mode==="no-epoch"?s.live&&!s.used:mode==="no-revoke"?s.epoch===0&&!s.used:valid;
        if(permitted){
          n.used=true;n.effect++;
          if(!valid||n.effect>1){unsafe={trace:[...path,[event,i]],before:s,after:n};return {states:seen.size,edges:edges+1,unsafe};}
        }
      }
      edges++;
      const k=key(n);
      if(!seen.has(k)){seen.add(k);queue.push({s:n,path:[...path,[event,i]]});}
    }
  }
  return {states:seen.size,edges,unsafe};
}
function verify(explore){
  const good=explore();
  if(good.unsafe||good.states<10)throw Error("atomic admission invariant");
  const mutants={};
  for(const mode of ["cached","no-replay","no-epoch","no-revoke"]){
    const r=explore(mode);if(!r.unsafe)throw Error("vacuous mutation "+mode);mutants[mode]=r.unsafe.trace;
  }
  return {atomic:good,mutants};
}
console.log(JSON.stringify(verify(explore)));
