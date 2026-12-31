// Finite reference: independent invocation scratch, continuation and persistent quotas.
// Two invocation slots, two epochs, byte units 1..2, actor budget 3. No concurrency refinement.
const initial={used:0,persistent:0,slots:[0,1].map(()=>({epoch:0,phase:"idle",scratch:0,frame:0}))};
const budget=3;
const actions=[{kind:"persistent",n:1},{kind:"persistent",n:2},{kind:"freePersistent",n:1},{kind:"freePersistent",n:2}];
for(const i of [0,1])for(const epoch of [1,2])for(const kind of ["start","alloc","suspend","resume","finish"])for(const n of ["alloc","suspend"].includes(kind)?[1,2]:[0])actions.push({i,epoch,kind,n});
function transition(s,a,mutation=""){
 const n=JSON.parse(JSON.stringify(s));
 if(a.kind==="persistent"){
  if(s.used+a.n>budget)return null;
  n.persistent+=a.n;n.used+=a.n;return n;
 }
 if(a.kind==="freePersistent"){
  if(s.persistent<a.n)return null;
  n.persistent-=a.n;n.used-=a.n;return n;
 }
 const old=s.slots[a.i], slot=n.slots[a.i];
 if(a.kind==="start"){
  if(old.phase!=="idle"||old.epoch===2||a.epoch!==old.epoch+1)return null;
  slot.epoch=a.epoch;slot.phase="running";return n;
 }
 if(old.phase==="idle"||(mutation!=="stale"&&old.epoch!==a.epoch))return null;
 switch(a.kind){
 case "alloc":
  if(old.phase!=="running"||s.used+a.n>budget)return null;
  slot.scratch+=a.n;n.used+=a.n;break;
 case "suspend":
  if(old.phase!=="running"||s.used+a.n>budget)return null;
  slot.phase="suspended";slot.frame+=a.n;n.used+=a.n;
  if(mutation==="dropScratch"){n.used-=slot.scratch;slot.scratch=0;}
  break;
 case "resume":
  if(old.phase!=="suspended")return null;
  slot.phase="running";n.used-=slot.frame;slot.frame=0;break;
 case "finish":
  n.used-=old.scratch+old.frame;slot.scratch=slot.frame=0;slot.phase="idle";
  if(mutation==="resetPeer"){const peer=n.slots[1-a.i];n.used-=peer.scratch;peer.scratch=0;}
  if(mutation==="refundTwice")n.used-=old.scratch;
  break;
 default:throw Error("action");
 }
 return n;
}
function invariant(s,a,n){
 if(n.used!==n.persistent+n.slots.reduce((v,t)=>v+t.scratch+t.frame,0)||n.used<0||n.used>budget)return "accounting";
 if(n.slots.some(t=>t.phase==="idle"&&(t.scratch||t.frame)||t.phase==="running"&&t.frame))return "phase";
 if(a.i===undefined){
  if(JSON.stringify(s.slots)!==JSON.stringify(n.slots))return "persistent touched invocation";
  return null;
 }
 const old=s.slots[a.i],after=n.slots[a.i];
 if(JSON.stringify(s.slots[1-a.i])!==JSON.stringify(n.slots[1-a.i]))return "peer clobber";
 if(a.kind!=="start"&&old.epoch!==a.epoch)return "stale epoch";
 if(a.kind==="suspend"&&after.scratch!==old.scratch)return "suspended scratch lost";
 if(n.persistent!==s.persistent)return "persistent clobber";
 return null;
}
function explore(mutation){
 const queue=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);let attempts=0,admitted=0;
 for(let k=0;k<queue.length;k++){
  const {s,trace}=queue[k];
  for(const a of actions){
   attempts++;const n=transition(s,a,mutation);if(!n)continue;admitted++;
   const error=invariant(s,a,n);if(error)return {error,trace:[...trace,a]};
   const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);queue.push({s:n,trace:[...trace,a]});}
  }
 }
 return {states:seen.size,attempts,admitted};
}
const result=explore("");if(result.error)throw Error(JSON.stringify(result));
const mutants={};for(const k of ["stale","dropScratch","resetPeer","refundTwice"]){mutants[k]=explore(k);if(!mutants[k].error)throw Error("surviving "+k);}
console.log(JSON.stringify({result,mutants}));
