// Host-only bounded explicit-state model; no runtime, transport or storage implementation.
function explore() {
  const N = 2, E = 3, G = 4;
  const init = {epoch:0, owner:-1, generation:0, phase:"EMPTY", links:3, quorum:true};
  const id = s => JSON.stringify(s);
  const connected = (s,n) => n>=0 && (s.links & (1<<n))!==0;
  const admission = (s,t) => s.quorum && connected(s,t.node) &&
    s.phase==="ACTIVE" && s.owner===t.node && s.epoch===t.epoch && s.generation===t.generation;
  const change = (s,p) => ({...s,...p});
  function steps(s) {
    const out=[];
    for(let links=0;links<4;links++) if(links!==s.links) out.push(["network",change(s,{links})]);
    out.push(["quorum",change(s,{quorum:!s.quorum})]);
    if(s.quorum && s.epoch<E) for(let n=0;n<N;n++) if(n!==s.owner && connected(s,n))
      out.push(["placement",change(s,{epoch:s.epoch+1,owner:n,phase:"EMPTY"})]);
    if(s.quorum && connected(s,s.owner)) {
      if(s.phase==="EMPTY" && s.generation<G) out.push(["reserve",change(s,{generation:s.generation+1,phase:"STARTING"})]);
      if(s.phase==="STARTING") {
        out.push(["ready",change(s,{phase:"ACTIVE"})]);
        out.push(["abort",change(s,{phase:"DRAINING"})]);
      }
      if(s.phase==="ACTIVE") out.push(["seal",change(s,{phase:"DRAINING"})]);
      if(s.phase==="DRAINING") out.push(["retire",change(s,{phase:"EMPTY"})]);
    }
    return out;
  }
  const seen=new Map([[id(init),init]]), queue=[init];
  let transitions=0, probes=0, accepts=0, negatives=0;
  const killed={withoutEpoch:0,withoutGeneration:0,withoutQuorum:0,withoutOwner:0,withoutPhase:0,withoutConnectivity:0};
  const fail = m => {throw Error(m)};
  for(let i=0;i<queue.length;i++) {
    const s=queue[i];
    // Independent set-valued oracle: either no valid authority or exactly one tuple.
    const allowed=new Set();
    if(s.phase==="ACTIVE" && s.quorum && s.owner>=0 && ((s.links>>s.owner)&1)===1)
      allowed.add(`${s.owner}/${s.epoch}/${s.generation}`);
    let admitted=0;
    for(let node=0;node<N;node++) for(let epoch=0;epoch<=E;epoch++) for(let generation=0;generation<=G;generation++) {
      const t={node,epoch,generation};
      const expected=allowed.has(`${node}/${epoch}/${generation}`);
      const actual=admission(s,t); probes++;
      if(actual!==expected) fail("authority mismatch");
      if(actual) {admitted++;accepts++;} else negatives++;
      const checks={withoutEpoch:s.quorum&&connected(s,node)&&s.phase==="ACTIVE"&&s.owner===node&&s.generation===generation,
        withoutGeneration:s.quorum&&connected(s,node)&&s.phase==="ACTIVE"&&s.owner===node&&s.epoch===epoch,
        withoutQuorum:connected(s,node)&&s.phase==="ACTIVE"&&s.owner===node&&s.epoch===epoch&&s.generation===generation,
        withoutOwner:s.quorum&&connected(s,node)&&s.phase==="ACTIVE"&&s.epoch===epoch&&s.generation===generation,
        withoutPhase:s.quorum&&connected(s,node)&&s.owner===node&&s.epoch===epoch&&s.generation===generation,
        withoutConnectivity:s.quorum&&s.phase==="ACTIVE"&&s.owner===node&&s.epoch===epoch&&s.generation===generation};
      for(const [k,v] of Object.entries(checks)) if(v&&!expected) killed[k]++;
    }
    if(admitted>1) fail("multiple authorities");
    for(const [event,t] of steps(s)) {
      transitions++;
      if(t.epoch<s.epoch||t.generation<s.generation) fail("counter rollback");
      if(event==="placement"&&(t.epoch!==s.epoch+1||t.phase!=="EMPTY"||t.owner===s.owner)) fail("bad placement");
      if(event==="reserve"&&(t.generation!==s.generation+1||t.phase!=="STARTING")) fail("bad reservation");
      if(event!=="placement"&&t.epoch!==s.epoch) fail("unexpected epoch");
      if(event!=="reserve"&&t.generation!==s.generation) fail("unexpected generation");
      if(s.phase==="ACTIVE"&&(event==="seal"||event==="placement")&&admission(t,{node:s.owner,epoch:s.epoch,generation:s.generation})) fail("old authority survived fence");
      const key=id(t);if(!seen.has(key)){seen.set(key,t);queue.push(t);}
    }
  }
  for(const [k,v] of Object.entries(killed)) if(v===0) fail("undetected omission: "+k);
  return {states:seen.size,transitions,probes,accepts,negatives,omissionWitnesses:killed};
}
const result = explore();
console.log(JSON.stringify(result, null, 2));
