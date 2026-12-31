// Bounded, linearized, two-actor one-slot-per-actor reference only.
// Not a production allocator, memory-model, concurrency or compiler refinement proof.
function verifyLifecycle(){
  const assert=(v,m)=>{if(!v)throw Error(m)};
  const empty=()=>({generation:0,phase:"vacant",leases:0,allocations:0,drops:0});
  const states=new Map(),queue=[[empty(),empty()]];
  const key=s=>JSON.stringify(s);
  states.set(key(queue[0]),queue[0]);
  let transitions=0,accessChecks=0,admissions=0,retireWaits=0,exhausted=0;
  const rejected={foreign:0,stale:0,retiring:0,prematureDrop:0};
  function reclaim(s){return {...s,phase:"vacant",drops:s.drops+1}}
  function step(s,a){
    if(a==="allocate"&&s.phase==="vacant"&&s.generation<3)return {...s,generation:s.generation+1,phase:"live",allocations:s.allocations+1};
    if(a==="acquire"&&s.phase==="live"&&s.leases<2)return {...s,leases:s.leases+1};
    if((a==="retire"||a==="cancel")&&s.phase==="live")return s.leases?{...s,phase:"retiring"}:reclaim(s);
    if(a==="release"&&s.leases>0){const t={...s,leases:s.leases-1};return t.phase==="retiring"&&!t.leases?reclaim(t):t}
    return null;
  }
  const admitted=(s,actor,owner,generation,authorized)=>authorized&&actor===owner&&s.phase==="live"&&s.generation===generation&&s.leases<2;
  for(let q=0;q<queue.length;q++){
    const pair=queue[q];
    for(let owner=0;owner<2;owner++){
      const s=pair[owner];
      assert(s.allocations===s.generation,"generation accounting");
      assert(s.allocations-s.drops===Number(s.phase!=="vacant"),"exactly-once drop accounting");
      assert(s.leases>=0&&s.leases<=2,"lease budget");
      assert(s.phase!=="vacant"||s.leases===0,"vacant with leases");
      assert(s.phase!=="retiring"||s.leases>0,"retiring without leases");
      if(s.phase==="retiring")retireWaits++;
      if(s.phase==="vacant"&&s.generation===3){assert(step(s,"allocate")===null,"generation exhaustion");exhausted++}
      for(let actor=0;actor<2;actor++)for(let generation=0;generation<=3;generation++)for(const authorized of [false,true]){
        const got=admitted(s,actor,owner,generation,authorized);
        const oracle=new Set(s.phase==="live"&&s.leases<2?[`${owner}:${s.generation}:true`]:[]);
        assert(got===oracle.has(`${actor}:${generation}:${authorized}`),"admission mismatch");
        accessChecks++;admissions+=Number(got);
        if(!got&&admitted(s,owner,owner,generation,authorized)&&actor!==owner)rejected.foreign++;
        if(!got&&admitted(s,actor,owner,s.generation,authorized)&&generation!==s.generation)rejected.stale++;
        if(!got&&s.phase==="retiring"&&admitted({...s,phase:"live"},actor,owner,generation,authorized))rejected.retiring++;
      }
      for(const a of ["allocate","acquire","retire","cancel","release"]){
        const t=step(s,a);if(!t)continue;
        transitions++;
        if((a==="retire"||a==="cancel")&&s.leases){assert(t.drops===s.drops&&t.phase==="retiring","premature destruction");if(reclaim(s).leases>0)rejected.prematureDrop++;}
        if(a==="release"&&s.phase==="retiring"&&s.leases===1)assert(t.drops===s.drops+1&&t.phase==="vacant","last release must reclaim");
        const next=pair.map((v,i)=>i===owner?t:v);const k=key(next);
        if(!states.has(k)){states.set(k,next);queue.push(next)}
      }
    }
  }
  assert(Object.values(rejected).every(n=>n>0),"missing negative witnesses");
  return {states:states.size,transitions,accessChecks,admissions,retireWaits,exhausted,rejected};
}
console.log(JSON.stringify(verifyLifecycle()));
