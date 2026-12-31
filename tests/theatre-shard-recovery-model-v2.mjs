// HOST_ONLY: three nodes, two commands, finite epochs; not a consensus implementation.
function model() {
  // Authority and dedup state are durable; activation tokens are volatile.
  // Epoch 4 is the bounded exhaustion point, not a production numeric limit.
  const initial={owner:0,epoch:1,t:[1,0,0],quorum:true,mask:0,counts:[0,0]};
  function explore(mut) {
    const q=[initial],seen=new Set([JSON.stringify(initial)]);
    let transitions=0,accepted=0,rejected=0,exhausted=0;
    function push(s){transitions++;const k=JSON.stringify(s);if(!seen.has(k)){seen.add(k);q.push(s);}}
    for(let i=0;i<q.length;i++){
      const s=q[i];
      push({...s,quorum:!s.quorum});
      for(let n=0;n<3;n++){
        const reset=[...s.t];reset[n]=0;push({...s,t:reset});
        if(s.quorum && n===s.owner){const refresh=[...s.t];refresh[n]=s.epoch;push({...s,t:refresh});}
        if(s.quorum && n!==s.owner){
          if(s.epoch===4)exhausted++;
          else {const t=[...s.t];t[n]=s.epoch+1;push({...s,owner:n,epoch:s.epoch+1,t,mask:mut==="forget-on-handoff"?0:s.mask});}
        }
        for(let c=0;c<2;c++){
          const bit=1<<c;
          const valid=s.t[n]!==0 && (mut==="no-fence" || (s.owner===n && s.t[n]===s.epoch)) && (mut==="no-quorum" || s.quorum) && !(s.mask&bit);
          if(!valid){rejected++;continue;}
          const count=[...s.counts];count[c]++;
          if(!s.quorum||s.owner!==n||s.t[n]!==s.epoch||count[c]>1)
            return {violation:true,mut,state:s,node:n,command:c};
          accepted++;push({...s,mask:s.mask|bit,counts:count});
        }
      }
    }
    return {violation:false,states:seen.size,transitions,accepted,rejected,exhausted};
  }
  const good=explore("none"),controls=["no-quorum","no-fence","forget-on-handoff"].map(explore);
  if(good.violation || !good.exhausted || !good.accepted || !good.rejected || controls.some(x=>!x.violation))throw Error("model coverage or invariant failed");
  return {good,controls};
}
console.log(JSON.stringify(model()));
