// Abstract multi-stream historical ticket model; no runtime refinement claim.
function verifyMultiStreamTickets(){
  const initial={epochs:[0,0],streams:[0,1].map(()=>({phase:0,owner:0,lease:0,tickets:[]}))};
  const key=s=>JSON.stringify(s);
  function* edges(s,m){
    const patch=(i,p)=>({...s,streams:s.streams.map((t,j)=>i===j?{...t,...p}:t)});
    for(let i=0;i<2;i++){
      const a=s.streams[i],active=a.tickets.at(-1);
      if(a.phase===0&&a.lease<3){const to=1-a.owner;yield [`offer ${i}:${a.lease+1}`,patch(i,{phase:1,owner:-1,lease:a.lease+1,tickets:[...a.tickets,{stream:i,lease:a.lease+1,to,epoch:s.epochs[to]}]})]}
      if(a.phase===1)yield [`cancel ${i}`,patch(i,{phase:2,owner:-1})];
      for(const b of s.streams)for(const t of b.tickets){
        const stream=t.stream===i,lease=t.lease===a.lease,target=!!active&&t.to===active.to,epoch=t.epoch===s.epochs[t.to];
        const correct=a.phase===1&&stream&&lease&&target&&epoch;
        const admit=(a.phase===1||m==='phase'&&a.phase===2)&&(stream||m==='stream')&&(lease||m==='lease')&&target&&(epoch||m==='epoch');
        if(admit)yield [`accept ${i} via ${t.stream}:${t.lease}`,patch(i,{phase:0,owner:t.to}),correct];
        else yield [`reject ${i} via ${t.stream}:${t.lease}`,s,true];
      }
    }
    for(let a=0;a<2;a++)if(s.epochs[a]===0)yield [`restart ${a}`,{epochs:s.epochs.map((e,i)=>i===a?1:e),streams:s.streams.map(t=>{
      const affected=t.phase===0&&t.owner===a||t.phase===1&&t.tickets.at(-1).to===a;
      return affected&&!(m==='epoch'&&t.phase===1)?{...t,phase:2,owner:-1}:t;
    })}];
  }
  function explore(m){
    const q=[initial],seen=new Set([key(initial)]),parent=[null];
    let transitions=0,rejected=0;
    const coverage={overlap:false,crossStream:false,oldLease:false,retiredReplay:false,epochChanged:false};
    function trace(i,l){const arr=[l];while(parent[i]){arr.push(parent[i][1]);i=parent[i][0]}return arr.reverse()}
    for(let i=0;i<q.length;i++){
      const s=q[i];coverage.overlap ||= s.streams.every(t=>t.phase===1);
      for(let j=0;j<2;j++){
        const a=s.streams[j],active=a.tickets.at(-1);
        if(a.phase===0&&a.owner<0||a.phase!==0&&a.owner!==-1)throw Error("owner phase");
        if(!active)continue;
        for(const b of s.streams)for(const t of b.tickets){
          const same=t.lease===a.lease&&t.to===active.to&&t.epoch===s.epochs[t.to];
          coverage.crossStream ||= a.phase===1&&t.stream!==j&&same;
          coverage.oldLease ||= a.phase===1&&t.stream===j&&t.lease<a.lease&&t.to===active.to&&t.epoch===s.epochs[t.to];
          coverage.retiredReplay ||= a.phase===2&&t.stream===j&&same;
          coverage.epochChanged ||= t.epoch!==s.epochs[t.to];
        }
      }
      for(const [l,n,ok] of edges(s,m)){
        transitions++;if(l.startsWith("reject"))rejected++;
        if(ok===false)return {violation:"unauthorized-ticket",trace:trace(i,l),states:q.length,transitions};
        const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);parent.push([i,l])}
      }
    }
    return {violation:null,states:q.length,transitions,rejected,coverage};
  }
  const good=explore(null);
  if(good.violation||!Object.values(good.coverage).every(Boolean))throw Error(JSON.stringify(good));
  const controls={};
  for(const m of ["stream","lease","phase","epoch"]){const r=explore(m);if(r.violation!=="unauthorized-ticket")throw Error(m+JSON.stringify(r));controls[m]=r}
  return {scope:"HOST_ONLY_BOUNDED_TWO_STREAMS_TWO_ACTORS_THREE_OFFERS_ONE_RESTART_PER_SLOT",good,controls};
}
console.log(JSON.stringify(verifyMultiStreamTickets()));
