// Two slots, two generations, two suspension sequences, one retained event.
// Bounded transition model, not scheduler implementation or weak-memory proof.
function explore(mut="none"){
 const slot=()=>({g:1,phase:"ready",seq:0,pin:false,settled:0});
 const initial={slots:[slot(),slot()],event:null,bad:null};
 const queue=[{s:initial,t:[]}],seen=new Set([JSON.stringify(initial)]);
 let edges=0;
 for(let i=0;i<queue.length;i++){
  const {s,t}=queue[i],out=[];
  const add=(label,j,patch,event=s.event,bad=null)=>{
   const slots=s.slots.map((x,k)=>k===j?{...x,...patch}:x);
   out.push({label,s:{slots,event,bad}});
  };
  for(let j=0;j<2;j++){
   const x=s.slots[j];
   const terminal=x.phase==="done"||x.phase==="cancelled";
   if(x.phase==="ready"&&!x.pin)add(`start ${j}`,j,{phase:"running",pin:true});
   if(x.phase==="running"&&x.pin&&x.seq<2&&!s.event)add(`park ${j}`,j,{phase:"pending",pin:false,seq:x.seq+1},{slot:j,g:x.g,seq:x.seq+1});
   if(x.phase==="running"&&x.pin||mut==="double-settle"&&terminal&&x.pin)add(`complete ${j}`,j,{phase:"done",settled:x.settled+1});
   if(["ready","running","pending"].includes(x.phase)||mut==="double-settle"&&terminal)add(`cancel ${j}`,j,{phase:"cancelled",settled:x.settled+1});
   if(terminal&&x.pin)add(`release ${j}`,j,{pin:false});
   if(terminal&&(!x.pin||mut==="reclaim-pinned"))add(`retire ${j}`,j,{phase:"retired"});
   if(x.phase==="retired"&&x.g<2)add(`reuse ${j}`,j,{...slot(),g:x.g+1});
   if(s.event){
    const e=s.event;
    const sameSlot=e.slot===j,sameGen=e.g===x.g,sameSeq=e.seq===x.seq;
    const ok=(sameSlot||mut==="wrong-slot")&&(sameGen||mut==="stale-generation")&&(sameSeq||mut==="stale-sequence")&&(x.phase==="pending"||mut==="terminal-wake"&&terminal);
    if(ok)add(`deliver ${e.slot}/${e.g}/${e.seq} to ${j}`,j,{phase:"ready"},s.event,!sameSlot?"wrong-slot":!sameGen?"stale-generation":!sameSeq?"stale-sequence":x.phase!=="pending"?"terminal-wake":null);
   }
   // A second suspension may arm a new token while an old duplicate is delayed.
   if(x.phase==="running"&&x.pin&&x.seq<2&&s.event)add(`park with old event ${j}`,j,{phase:"pending",pin:false,seq:x.seq+1});
  }
  if(s.event){
   const e=s.event,x=s.slots[e.slot];
   if(x.phase==="pending"&&x.g===e.g&&x.seq===e.seq)add("consume valid event",e.slot,{phase:"ready"},null);
   add("drop event",-1,{},null);
  }
  for(const n of out){
   edges++;const trace=[...t,n.label];let error=n.s.bad;
   for(const x of n.s.slots){
    if(x.settled>1)error="double-settle";
    if(x.phase==="retired"&&x.pin)error="reclaim-pinned";
    if(["ready","pending"].includes(x.phase)&&x.pin)error="unexpected-pin";
   }
   if(error)return {mut,error,trace,states:seen.size,edges};
   const k=JSON.stringify(n.s);if(!seen.has(k)){seen.add(k);queue.push({s:n.s,t:trace});}
  }
 }
 return {mut,states:seen.size,edges};
}
const mutations=["double-settle","reclaim-pinned","wrong-slot","stale-generation","stale-sequence","terminal-wake"];
function verify(){const baseline=explore();if(baseline.error||baseline.states<100)throw Error(JSON.stringify(baseline));const controls=mutations.map(explore);controls.forEach((c,i)=>{if(c.error!==mutations[i])throw Error(JSON.stringify(c))});return {baseline,controls};}
console.log(JSON.stringify(verify(),null,2));
