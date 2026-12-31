// Bounded host-only reference, not runtime/guest or consensus certification.
function checkShardFence() {
  // Model: a linearizable durable authority atomically fences writes and deduplicates
  // a single logical command; two nodes may retain stale activation tokens.
  const initial = {owner:0,epoch:1,tokens:[1,0],quorum:true,committed:false,effects:0};
  const key = s => JSON.stringify(s);
  function explore(mutant) {
    const todo=[initial], seen=new Set([key(initial)]);
    let edges=0, admitted=0, denied=0;
    for(let i=0;i<todo.length;i++){
      const s=todo[i];
      const enqueue=(t)=>{edges++; const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}};
      enqueue({...s,quorum:!s.quorum});
      if(s.quorum && s.epoch<4) {
        const owner=1-s.owner,epoch=s.epoch+1,tokens=[...s.tokens];
        tokens[owner]=epoch;
        enqueue({...s,owner,epoch,tokens});
      }
      for(let node=0;node<2;node++){
        const current=node===s.owner && s.tokens[node]===s.epoch;
        const token=s.tokens[node]>0;
        const allow=token && (mutant==="no-quorum" || s.quorum) &&
          (mutant==="no-fence" || current) &&
          (mutant==="no-dedup" || !s.committed);
        if(!allow){denied++;continue;}
        admitted++;
        const t={...s,committed:true,effects:s.effects+1};
        if(!s.quorum || !current || s.committed || t.effects>1)
          return {violation:true,mutant,state:s,node,edges,states:seen.size};
        enqueue(t);
      }
    }
    return {violation:false,states:seen.size,edges,admitted,denied};
  }
  const good=explore("none");
  if(good.violation || !good.admitted || !good.denied) throw Error("safe model failed");
  const controls=["no-quorum","no-fence","no-dedup"].map(explore);
  if(controls.some(c=>!c.violation)) throw Error("mutation survived");
  return {good,controls};
}
console.log(JSON.stringify(checkShardFence()));
