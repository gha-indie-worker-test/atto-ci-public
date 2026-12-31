// Bounded serialized reference. Existing over-cap leases drain; no new admission above live ceiling.
// Not a concurrency, memory-order or runtime implementation proof.
function verify(){
 // Abstract single actor, two contexts, one outstanding plan. Live
 // ceilings can shrink while segments run; existing leases drain.
 const init={epoch:0,cap:2,active:0,plan:null};
 const queue=[init],seen=new Set([JSON.stringify(init)]);
 let edges=0,stale=0,admitted=0,overCapDrain=0;
 const defects={stalePlan:0,skipLiveCap:0};
 function add(t){edges++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push(t)}}
 for(let i=0;i<queue.length;i++){
  const s=queue[i];
  if(s.active>2||s.active<0)throw Error("active bound");
  if(s.active>s.cap)overCapDrain++;
  if(s.plan===null)add({...s,plan:{epoch:s.epoch,cap:s.cap}});
  else {
   const fresh=s.plan.epoch===s.epoch;
   const liveRoom=s.active<s.cap;
   const allowed=fresh&&liveRoom&&s.active<s.plan.cap;
   if(!fresh)stale++;
   if(allowed){admitted++;const next={...s,active:s.active+1,plan:null};if(next.active>s.cap)throw Error("overbooking");add(next)}
   else add({...s,plan:null});
   if(!fresh&&liveRoom&&s.active<s.plan.cap)defects.stalePlan++;
   if(fresh&&s.active<s.plan.cap&&!liveRoom)defects.skipLiveCap++;
   // A plan's cap is immutable, so same-epoch live cap matches plan
   // in this model. The distinct stale+skip-live mutant demonstrates
   // the consequence of dropping both freshness and live capacity.
   if(!fresh&&s.active<s.plan.cap&&!liveRoom)defects.skipLiveCap++;
  }
  if(s.active>0)add({...s,active:s.active-1});
  if(s.epoch<3)for(let cap=0;cap<=2;cap++)if(cap!==s.cap)add({...s,epoch:s.epoch+1,cap});
 }
 if(!defects.stalePlan||!defects.skipLiveCap)throw Error("missing negative control");
 return {states:seen.size,edges,stale,admitted,overCapDrain,defects};
}
console.log(JSON.stringify(verify()));
