// Two shards, one shared callback owner, one slot per shard, two generations.
// Atomic serialized transitions. No fairness, weak-memory or runtime refinement claim.
const key=JSON.stringify,clone=x=>JSON.parse(key(x));
const init={s:[{g:0,p:0,sealed:false},{g:0,p:0,sealed:false}]};
const ops=[{k:"drain"}];
for(let i=0;i<2;i++){
 for(const k of ["reserve","seal","dispatch"])ops.push({k,i});
 for(let origin=0;origin<2;origin++)for(let g=1;g<=2;g++)
  for(const k of ["complete","cancel","finish"])ops.push({k,i,origin,g});
}
const retired=s=>s.s.every(x=>x.sealed&&(x.p===0||x.p===4));
function explore(fault=""){
 const seen=new Set([key(init)]),todo=[init],w=new Set();let edges=0,denied=0,foreign=0;
 const assert=(v,m)=>{if(!v)throw Error(m)};
 function step(s,o){
  const t=clone(s),a=t.s[o.i];let ok=false;
  if(o.k==="drain")return [t,fault==="false-drain"?t.s.every(x=>x.sealed&&x.p!==1&&x.p!==2):retired(t)];
  const exact=(o.origin===o.i||fault==="foreign")&&(a.g===o.g||fault==="stale");
  const refund=()=>{a.p=a.g===2?4:0};
  switch(o.k){
   case "reserve":if(!a.sealed&&a.p===0){a.g++;a.p=1;ok=true}break;
   case "seal":a.sealed=true;ok=true;if(fault==="sibling-seal")t.s[1-o.i].sealed=true;break;
   case "complete":if(exact&&a.p===1){a.p=2;ok=true}break;
   case "cancel":if(exact&&a.p===1){refund();ok=true}break;
   case "dispatch":if(a.p===2&&(fault==="no-owner-gate"||!t.s.some(x=>x.p===3))){a.p=3;ok=true;if(fault==="early-refund")refund()}break;
   case "finish":if(exact&&a.p===3){refund();ok=true}break;
  }
  return [t,ok];
 }
 for(let j=0;j<todo.length;j++)for(const o of ops){
  const s=todo[j],[t,ok]=step(s,o),same=key(s)===key(t);edges++;if(!ok)denied++;
  if(o.k==="drain"){assert(same&&ok===retired(s),"false shared drain");if(ok)w.add("drained");}
  else {
   const a=s.s[o.i],b=t.s[o.i],other=s.s[1-o.i];
   assert(key(other)===key(t.s[1-o.i]),"sibling mutation");
   if(o.origin!==undefined&&(o.origin!==o.i||a.g!==o.g)){
    assert(!ok&&same,"foreign or stale receipt admitted");
    if(o.origin!==o.i){
     foreign++;
     if(o.g===a.g&&a.g===other.g&&a.p===1&&other.p===1&&o.k==="complete")w.add("live-sibling-completion");
     if(o.g===a.g&&a.g===other.g&&a.p===3&&other.p===1&&o.k==="finish")w.add("live-sibling-settlement");
    }
   }
   if(o.k==="dispatch"&&ok){assert(b.p===3,"dispatch lost physical credit");w.add("dispatch")}
   if(o.k==="dispatch"&&a.p===2&&other.p===3){assert(!ok&&same,"shared owner exclusion");w.add("sibling-active-denial")}
   if(o.k==="complete"&&ok&&a.sealed)w.add("accepted-after-seal");
   if(o.k==="finish"&&ok&&b.p===4)w.add("terminal-exhaustion");
   if(o.k==="reserve"&&a.sealed)assert(!ok&&same,"sealed admission");
   if(a.p===3&&b.p!==3)assert(o.k==="finish"&&ok&&o.origin===o.i&&o.g===a.g,"active debt lost");
   if(a.p===4)assert(a.g===b.g&&b.p===4,"exhaustion recycled");
   assert(b.g>=a.g&&b.g<=2,"generation bound");
  }
  assert(t.s.filter(x=>x.p===3).length<=1,"shared owner exclusion");
  const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t)}
 }
 const required=["drained","dispatch","sibling-active-denial","accepted-after-seal","terminal-exhaustion","live-sibling-completion","live-sibling-settlement"];
 assert(required.every(x=>w.has(x))&&w.size===required.length,"coverage");
 return {states:seen.size,edges,denied,foreign,witness:[...w].sort()};
}
const positive=explore(),negative={};
for(const [f,expected] of Object.entries({"foreign":"foreign or stale receipt admitted","stale":"foreign or stale receipt admitted","no-owner-gate":"shared owner exclusion","early-refund":"dispatch lost physical credit","false-drain":"false shared drain","sibling-seal":"sibling mutation"})){
 let msg="";try{explore(f)}catch(e){msg=e.message}
 if(msg!==expected)throw Error(f+": "+msg);negative[f]=msg;
}
console.log(JSON.stringify({positive,negative,scope:"bounded serialized shared-owner reference"}));
