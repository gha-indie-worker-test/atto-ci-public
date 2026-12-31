// Bounded structural refinement check, fresh ledger, successful reserve/free only. No allocator authenticity or complete instrumentation claim. Rollback and failed physical operations are outside this profile.
function reconcilePhysical(c,physical,checkCapture,limit=100000){
  const invalid=reason=>({status:"INVALID",reason});
  const inconclusive=reason=>({status:"INCONCLUSIVE",reason});
  const nat=x=>Number.isSafeInteger(x)&&x>=0;
  const id=x=>typeof x==="string"&&x.length>0&&x.length<=128;
  const original=checkCapture(c,limit);
  if(original.status!=="LINEARIZABLE")return original;
  if(!physical||physical.schema!=="atto.physical-allocator-observation.v1"||physical.ledger!==c.ledger||!Array.isArray(physical.events)||!physical.before||!physical.after)return invalid("physical envelope");
  if(physical.sealed!==true)return inconclusive("unsealed physical stream");
  if(physical.events.length>16)return inconclusive("physical event bound");
  function snapshot(s){
    return s&&nat(s.allocations)&&nat(s.frees)&&nat(s.liveCharge)&&Array.isArray(s.live)&&s.live.every(x=>x&&id(x.allocation)&&id(x.slot)&&id(x.owner)&&nat(x.generation)&&nat(x.charge)&&x.charge>0);
  }
  if(!snapshot(physical.before)||!snapshot(physical.after))return invalid("allocator snapshot");
  if(physical.before.live.length||physical.before.liveCharge||physical.before.allocations!==physical.before.frees)return inconclusive("nonempty initial allocator");
  const ops=new Map();
  for(const e of c.events){
    if(e.type==="invoke")ops.set(e.op,{...e});
    else Object.assign(ops.get(e.op),{end:e.seq,ok:e.ok});
  }
  const expected=new Map([...ops].filter(([,o])=>o.ok&&["reserve","release"].includes(o.kind)));
  const matched=new Set(),seen=new Set(),live=new Map(),points=new Map();
  let totalAlloc=physical.before.allocations,totalFree=physical.before.frees,charge=0,previous=0;
  for(let i=0;i<physical.events.length;i++){
    const e=physical.events[i];
    if(!e||e.seq!==i+1||e.ledger!==c.ledger||!id(e.op)||!id(e.allocation)||!nat(e.afterSeq)||e.afterSeq<previous||!["alloc","free"].includes(e.kind))return invalid("physical sequence");
    previous=e.afterSeq;
    const o=expected.get(e.op);
    if(!o||matched.has(e.op)||e.kind!==(o.kind==="reserve"?"alloc":"free")||e.afterSeq<o.seq||e.afterSeq>=o.end)return invalid("physical event correlation");
    if(e.slot!==o.slot||e.owner!==o.owner||e.generation!==o.generation||e.charge!==o.charge)return invalid("physical identity mismatch");
    matched.add(e.op);
    if(e.kind==="alloc"){
      if(seen.has(e.allocation)||[...live.values()].some(a=>a.slot===e.slot)||e.charge>c.capacity-charge)return invalid("duplicate or excessive physical allocation");
      seen.add(e.allocation);
      live.set(e.allocation,{allocation:e.allocation,slot:e.slot,owner:e.owner,generation:e.generation,charge:e.charge});
      charge+=e.charge;
      if(totalAlloc===Number.MAX_SAFE_INTEGER)return invalid("allocation counter overflow");
      totalAlloc++;
    }else{
      const a=live.get(e.allocation);
      if(!a||a.slot!==e.slot||a.owner!==e.owner||a.generation!==e.generation||a.charge!==e.charge)return invalid("unknown or mismatched physical free");
      live.delete(e.allocation);charge-=a.charge;
      if(totalFree===Number.MAX_SAFE_INTEGER)return invalid("free counter overflow");
      totalFree++;
    }
    const list=points.get(e.afterSeq)??[];list.push(o);points.set(e.afterSeq,list);
  }
  if(matched.size!==expected.size)return invalid("missing physical event");
  const after=physical.after;
  const canonical=xs=>JSON.stringify(xs.map(({allocation,slot,owner,generation,charge})=>[allocation,slot,owner,generation,charge]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0));
  if(totalAlloc!==after.allocations||totalFree!==after.frees||charge!==after.liveCharge||canonical([...live.values()])!==canonical(after.live))return invalid("allocator counter or live-set mismatch");
  // Narrow reserve/release to the actual observation point, preserving other
  // operation intervals. Distinct allocator events in the same gap retain order.
  const events=[];
  for(const e of c.events){
    if(!matched.has(e.op))events.push({...e});
    for(const o of points.get(e.seq)??[]){
      const {end,ok,...inv}=o;events.push({...inv,type:"invoke"});events.push({type:"return",ledger:c.ledger,op:o.op,ok});
    }
  }
  events.forEach((e,i)=>e.seq=i+1);
  const anchored=checkCapture({...c,events,eventCount:events.length},limit);
  if(anchored.status!=="LINEARIZABLE")return {...anchored,reason:anchored.reason??"no witness at observed physical boundaries"};
  return {status:"LINEARIZABLE",witness:anchored.witness,physicalEvents:physical.events.length,liveCharge:charge,scope:"structural reconciliation only; independent observation authenticity not established"};
}
export { reconcilePhysical };
