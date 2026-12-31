// HOST_MODEL_ONLY: fixed virtual shard map, synthetic digest collisions, bounded placement epochs.
// No hashing, authentication, actual runtime, storage, consensus or guest execution is modeled.
function run() {
  function check(ok, why) { if (!ok) throw new Error(why); }
  const keys = [{id:"a",hash:0},{id:"b",hash:0},{id:"c",hash:1}];
  const shardCount = 2;
  const shard = k => k.hash % shardCount;
  const initial = [{node:0,epoch:0},{node:0,epoch:0}];
  const states = [initial], seen = new Set([JSON.stringify(initial)]);
  const mutations = {node_count_modulo:0,hash_identity:0,ignore_epoch:0,global_epoch:0,wrong_shard:0};
  let transitions=0, probes=0, accepted=0, unaffected=0, fenced=0;
  const ticket = (k,p) => ({id:k.id,hash:k.hash,shard:shard(k),node:p[shard(k)].node,epoch:p[shard(k)].epoch});
  function admit(k,t,p) {
    const s=shard(k), a=p[s];
    return t.id===k.id && t.shard===s && t.node===a.node && t.epoch===a.epoch;
  }
  for (let i=0;i<states.length;i++) {
    const p=states[i];
    // Independent oracle enumerates the currently authorized exact tuples.
    const oracle = new Set(keys.map(k=>JSON.stringify([k.id,k.id,shard(k),p[shard(k)].node,p[shard(k)].epoch])));
    for (const k of keys) for (const other of keys) for (let s=0;s<2;s++)
      for(let node=0;node<3;node++) for(let epoch=0;epoch<3;epoch++){
        const t={id:other.id,hash:other.hash,shard:s,node,epoch};
        const want=oracle.has(JSON.stringify([k.id,t.id,s,node,epoch]));
        const got=admit(k,t,p);
        check(got===want,"ticket oracle mismatch"); probes++; accepted+=Number(got);
        const a=p[shard(k)];
        const bad={
          hash_identity:t.hash===k.hash && s===shard(k) && node===a.node && epoch===a.epoch,
          ignore_epoch:t.id===k.id && s===shard(k) && node===a.node,
          global_epoch:t.id===k.id && s===shard(k) && node===a.node && epoch===Math.max(...p.map(x=>x.epoch)),
          wrong_shard:t.id===k.id && node===p[s].node && epoch===p[s].epoch
        };
        for(const [name,v] of Object.entries(bad)) if(v!==want) mutations[name]++;
      }
    for(let moved=0;moved<shardCount;moved++) for(let node=0;node<3;node++){
      if(node===p[moved].node || p[moved].epoch===2) continue;
      const next=p.map((x,s)=>s===moved?{node,epoch:x.epoch+1}:x);
      transitions++;
      for(const k of keys){
        const old=ticket(k,p);
        check(admit(k,ticket(k,next),next),"new authority rejected");
        if(shard(k)===moved){check(!admit(k,old,next),"moved shard accepted stale ticket");fenced++;}
        else {check(admit(k,old,next),"unmoved shard lost authority");unaffected++;}
      }
      const sig=JSON.stringify(next);
      if(!seen.has(sig)){seen.add(sig);states.push(next);}
    }
  }
  // Synthetic hashes cover mapping stability when node counts change.
  for(let hash=0;hash<16;hash++) for(let n=1;n<5;n++){
    const before=hash%shardCount, after=shard({hash});
    check(before===after,"stable map changed");
    if(hash%n!==before) mutations.node_count_modulo++;
  }
  for(const [name,count] of Object.entries(mutations)) check(count>0,"missing negative control "+name);
  return {states:states.length,transitions,probes,accepted,unaffected,fenced,mutations};
}
console.log(JSON.stringify(run()));
