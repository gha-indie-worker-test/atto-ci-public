// Bounded durable scalar actor model; trusted serialized authority, not a database, compiler or consensus proof.
function explore(mode="correct"){
 const init={owner:0,epoch:0,phase:0,log:[],cp:0,cpValue:0,applied:0,restored:0,pending:-1};
 const q=[init],seen=new Set([JSON.stringify(init)]),traces=[[]];
 let transitions=0,crashes=0,transfers=0,replays=0,commits=0,retries=0,denied=0;
 const deltas=[3,-2];
 const sum=(log,n)=>log.slice(0,n).reduce((a,id)=>a+deltas[id],0);
 for(let i=0;i<q.length;i++){
  const s=q[i],trace=traces[i];
  const fail=reason=>({reason,trace});
  if(new Set(s.log).size!==s.log.length||s.cp>s.applied||s.applied>s.log.length||s.cpValue!==sum(s.log,s.cp)||s.restored!==sum(s.log,s.applied)||s.phase===0&&s.applied!==s.log.length)return fail("durable prefix invariant");
  const add=(event,t)=>{
   transitions++;
   const k=JSON.stringify(t);
   if(!seen.has(k)){seen.add(k);q.push(t);traces.push([...trace,event]);}
  };
  if(s.pending!==-1){
   const id=s.pending;
   add("crash",{...s,pending:-1,...(mode==="crash-leak"?{log:[...s.log,id]}:{})});crashes++;
   const log=[...s.log,id];
   add("commit",{...s,pending:-1,log,applied:log.length,restored:s.restored+deltas[id]});commits++;
   continue;
  }
  for(let node=0;node<2;node++)for(let epoch=0;epoch<=2;epoch++)for(let id=0;id<2;id++){
   const valid=s.phase===0&&node===s.owner&&epoch===s.epoch;
   const got=s.phase===0&&node===s.owner&&(mode==="stale-epoch"||epoch===s.epoch);
   if(valid!==got)return fail("stale epoch admitted");
   if(!got){denied++;continue;}
   if(s.log.includes(id)&&mode!=="duplicate-retry"){retries++;continue;}
   add("begin"+id,{...s,pending:id});
  }
  if(s.phase===0&&s.cp<s.log.length)add("checkpoint",{...s,cp:s.log.length,cpValue:s.restored});
  if(s.epoch<2){add("transfer",{...s,owner:1-s.owner,epoch:s.epoch+1,phase:1,applied:s.cp,restored:mode==="skip-checkpoint"?0:s.cpValue});transfers++;}
  if(s.phase===1){
   if(s.applied<s.log.length){const v=s.restored+deltas[s.log[s.applied]];add("replay",{...s,applied:s.applied+1,restored:mode==="bad-replay"?v+1:v});replays++;}
   if(s.applied===s.log.length||mode==="early-publication")add("publish",{...s,phase:0});
  }
 }
 return {states:q.length,transitions,crashes,transfers,replays,commits,retries,denied};
}
function verify(){
 const good=explore();if(good.reason||!good.crashes||!good.replays||!good.retries)throw Error("coverage");
 const faults={};
 for(const m of ["crash-leak","stale-epoch","duplicate-retry","skip-checkpoint","bad-replay","early-publication"]){
  const v=explore(m);if(!v.reason)throw Error("survived "+m);faults[m]=v;
 }
 return {good,faults};
}
console.log(JSON.stringify(verify()));
