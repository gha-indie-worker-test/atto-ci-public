// Bounded, linearized token lifecycle. No concurrency or cryptographic proof.
function verify(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const fresh=()=>({epoch:1,gen:0,phase:"empty",issued:0,leases:0,alloc:0,drops:0});
 const q=[fresh()],seen=new Set([JSON.stringify(q[0])]);
 let transitions=0,checks=0,valid=0,rejections={foreign:0,oldEpoch:0,oldGen:0,duplicate:0,unauthorized:0,retiredAcquire:0},drops=0;
 const retire=s=>s.leases?{...s,phase:"draining"}:{...s,phase:"empty",drops:s.drops+1};
 const contains=(s,id)=>!!(s.leases&(1<<(id-1)));
 const release=(s,t,actor=0)=>{
  if(!t.auth||t.actor!==actor||t.epoch!==s.epoch||t.gen!==s.gen||t.id<1||t.id>2||s.phase==="empty"||!contains(s,t.id))return null;
  const n={...s,leases:s.leases&~(1<<(t.id-1))};
  return n.phase==="draining"&&!n.leases?{...n,phase:"empty",drops:n.drops+1}:n;
 };
 const add=(s,t)=>{if(!t)return;transitions++;if(t.drops>s.drops)drops++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);q.push(t)}};
 for(let i=0;i<q.length;i++){
  const s=q[i];
  assert(s.alloc-s.drops===Number(s.phase!=="empty"),"exact drop accounting");
  assert(s.phase!=="empty"||!s.leases,"reclaimed live token");
  assert(s.phase!=="draining"||s.leases,"unreclaimed draining slot");
  assert(s.leases<(1<<s.issued),"unissued live token");
  const active=new Set();
  for(let id=1;id<=2;id++)if(contains(s,id))active.add(`0:${s.epoch}:${s.gen}:${id}:true`);
  for(let actor=0;actor<=1;actor++)for(let epoch=1;epoch<=2;epoch++)for(let gen=0;gen<=2;gen++)for(let id=1;id<=2;id++)for(const auth of [false,true]){
   const t={actor,epoch,gen,id,auth};
   const r=release(s,t);checks++;
   assert(Boolean(r)===active.has(`${actor}:${epoch}:${gen}:${id}:${auth}`),"identity admission disagreement");
   if(r){
    valid++;assert(!contains(r,id),"released lease retained");assert(release(r,t)===null,"duplicate release admitted");
    rejections.duplicate++;
    assert(r.drops===s.drops+Number(s.phase==="draining"&&r.leases===0),"wrong destruction transition");
    add(s,r);
   }else if(auth&&actor===1&&active.has(`0:${epoch}:${gen}:${id}:true`))rejections.foreign++;
   else if(auth&&actor===0&&epoch!==s.epoch&&active.has(`0:${s.epoch}:${gen}:${id}:true`))rejections.oldEpoch++;
   else if(auth&&actor===0&&epoch===s.epoch&&gen!==s.gen&&active.has(`0:${epoch}:${s.gen}:${id}:true`))rejections.oldGen++;
   else if(!auth&&active.has(`${actor}:${epoch}:${gen}:${id}:true`))rejections.unauthorized++;
  }
  if(s.phase==="empty"&&s.gen<2)add(s,{...s,gen:s.gen+1,phase:"live",issued:0,leases:0,alloc:s.alloc+1});
  if(s.phase==="empty"&&s.epoch<2)add(s,{...s,epoch:s.epoch+1,gen:0,issued:0,leases:0});
  if(s.phase==="live"){
   if(s.issued<2)add(s,{...s,issued:s.issued+1,leases:s.leases|(1<<s.issued)});
   add(s,retire(s));
  }
  if(s.phase==="draining"&&s.issued<2)rejections.retiredAcquire++;
 }
 assert(Object.values(rejections).every(x=>x>0),"missing negative witness");
 return {states:q.length,transitions,releaseChecks:checks,validReleases:valid,dropTransitions:drops,rejections};
}
console.log(JSON.stringify(verify()));
