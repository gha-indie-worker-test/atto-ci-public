// Abstract bounded model; not a compiler/runtime or liveness proof.
function verifyMultiStreamOwnership() {
  // Two stream domains, two actor slots, two incarnations per slot,
  // two draws and two lease increments per stream. Atomic abstract transitions.
  const initial = {epochs:[0,0], streams:[0,1].map(domain=>({domain,phase:0,actor:-1,epoch:-1,target:-1,targetEpoch:-1,lease:0,next:0,used:0}))};
  const key = s => JSON.stringify(s);
  function invariant(s) {
    if (s.streams[0].domain===s.streams[1].domain) return 'domain-alias';
    for (const t of s.streams) {
      if (t.next<0||t.next>2||t.used!==(1<<t.next)-1) return 'counter-reuse';
      if (t.phase===1 && (t.actor<0||t.epoch!==s.epochs[t.actor])) return 'stale-owner';
      if (t.phase===2 && (t.actor!==-1||t.target<0||t.targetEpoch!==s.epochs[t.target])) return 'invalid-transfer';
      if ((t.phase===0||t.phase===3) && (t.actor!==-1||t.target!==-1)) return 'inactive-capability';
    }
    return null;
  }
  function* edges(s, mutant) {
    const patch=(i,p)=>({...s,streams:s.streams.map((t,j)=>j===i?{...t,...p}:t)});
    for (let i=0;i<2;i++) {
      const t=s.streams[i];
      if(t.phase===0) for(let a=0;a<2;a++) yield [`allocate ${i} ${a}`,patch(i,{phase:1,actor:a,epoch:s.epochs[a],domain:mutant==='alias'&&i===1?0:t.domain})];
      if(t.phase===1) {
        if(t.next<2) yield [`draw ${i}`,patch(i,{next:t.next+1,used:t.used|(1<<t.next)})];
        else if(mutant==='wrap') yield [`wrap ${i}`,patch(i,{next:0})];
        if(t.lease<2) {
          const a=1-t.actor;
          yield [`offer ${i} ${a}`,patch(i,{phase:2,actor:mutant==='copy'?t.actor:-1,epoch:-1,target:a,targetEpoch:s.epochs[a],lease:t.lease+1})];
        }
        yield [`retire ${i}`,patch(i,{phase:3,actor:-1,epoch:-1})];
      }
      if(t.phase===2) {
        yield [`accept ${i}`,patch(i,{phase:1,actor:t.target,epoch:t.targetEpoch,target:-1,targetEpoch:-1})];
        yield [`cancel ${i}`,patch(i,{phase:3,target:-1,targetEpoch:-1})];
      }
    }
    for(let a=0;a<2;a++) if(s.epochs[a]===0) {
      yield [`restart ${a}`,{epochs:s.epochs.map((e,j)=>a===j?1:e),streams:s.streams.map(t=>{
        if(t.phase===1&&t.actor===a&&mutant!=='stale-owner' || t.phase===2&&t.target===a&&mutant!=='stale-ticket') return {...t,phase:3,actor:-1,epoch:-1,target:-1,targetEpoch:-1};
        return t;
      })}];
    }
  }
  function explore(mutant) {
    const q=[initial], seen=new Map([[key(initial),0]]), parents=[null];
    let transitions=0, simultaneousOffers=false, exhausted=false, restarted=false;
    for(let i=0;i<q.length;i++) {
      const s=q[i], bad=invariant(s);
      if(bad) {const trace=[];for(let j=i;parents[j];j=parents[j][0])trace.push(parents[j][1]);return {violation:bad,trace:trace.reverse(),states:q.length,transitions};}
      simultaneousOffers ||= s.streams.every(t=>t.phase===2);
      exhausted ||= s.streams.every(t=>t.next===2);
      restarted ||= s.epochs.every(e=>e===1);
      for(const [label,n] of edges(s,mutant)) {
        transitions++;
        const k=key(n); if(!seen.has(k)){seen.set(k,q.length);q.push(n);parents.push([i,label]);}
      }
    }
    return {violation:null,states:q.length,transitions,simultaneousOffers,exhausted,restarted};
  }
  const good=explore(null);
  if(good.violation||!good.simultaneousOffers||!good.exhausted||!good.restarted) throw Error(JSON.stringify(good));
  const controls={};
  for(const [m,w] of [['alias','domain-alias'],['copy','invalid-transfer'],['wrap','counter-reuse'],['stale-owner','stale-owner'],['stale-ticket','invalid-transfer']]) {
    const r=explore(m); if(r.violation!==w) throw Error(m+JSON.stringify(r)); controls[m]=r;
  }
  return {scope:'HOST_ONLY_BOUNDED_TWO_STREAM_TWO_ACTORS_TWO_INCARNATIONS_TWO_DRAWS_TWO_LEASE_INCREMENTS',good,controls};
}
console.log(JSON.stringify(verifyMultiStreamOwnership()));
