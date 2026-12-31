// Abstract domain rotation, payload pin and ticket lifetime model; bounded serial transitions only.
console.log(JSON.stringify((function verify(){
 const init={domain:1,epoch:0,phase:0,closed:false,payload:0,pin:0};
 const key=JSON.stringify;
 const actions=[{op:"close"},{op:"rotate"}];
 for(let p=1;p<=2;p++)actions.push({op:"reserve",p});
 for(let d=1;d<=2;d++)for(let e=1;e<=2;e++)for(const op of ["commit","cancel","acquire","release","discard"])actions.push({op,d,e});
 function step(s,a,m){
  let t={...s},r="REJECTED";
  if(a.op==="close"){if(!s.closed){t.closed=true;r="CLOSED";}}
  else if(a.op==="rotate"){
   if(s.closed&&s.domain<2&&(s.phase===0||m==="rotate-live")){t={...init,domain:s.domain+1};r="ROTATED";}
  }else if(a.op==="reserve"){
   if((!s.closed||m==="post-close")&&s.phase===0&&(s.epoch<2||m==="wrap")){
    t.epoch=s.epoch===2?1:s.epoch+1;t.phase=1;t.payload=a.p;r="RESERVED";
   }
  }else if((s.domain===a.d||m==="omit-domain")&&s.epoch===a.e){
   const clear=()=>{t.phase=0;t.payload=0;t.pin=0;};
   if(a.op==="commit"&&s.phase===1&&!s.closed){t.phase=2;r="COMMITTED";}
   if(a.op==="cancel"&&s.phase===1){clear();r="CANCELLED";}
   if(a.op==="acquire"&&s.phase===2&&!s.closed){t.phase=3;t.pin=s.payload;r="ACQUIRED:"+s.payload;}
   if(a.op==="release"&&s.phase===3){clear();r="RELEASED";}
   if(a.op==="discard"&&s.closed&&(s.phase===2||m==="reclaim-pinned"&&s.phase===3)){clear();r="DISCARDED";}
  }
  return {t,r};
 }
 function check(s,a,t,r){
  if(r==="REJECTED"&&key(s)!==key(t))throw Error("failure-atomicity");
  if(r==="ROTATED"&&(s.phase!==0||s.pin!==0||!s.closed))throw Error("rotation-with-live-debt");
  if(a.d!==undefined&&r!=="REJECTED"&&(s.domain!==a.d||s.epoch!==a.e))throw Error("stale-ticket");
  if(r==="RESERVED"&&s.closed)throw Error("closed-admission");
  if(t.domain===s.domain&&t.epoch<s.epoch)throw Error("epoch-wrap");
  if(s.pin&&r!=="RELEASED"&&(t.pin!==s.pin||t.payload!==s.payload||t.domain!==s.domain))throw Error("pinned-payload");
  if((t.phase===0)!==(t.payload===0)||(t.phase===3)!==(t.pin!==0)||t.pin&&t.pin!==t.payload)throw Error("payload-invariant");
  if(t.domain<s.domain||t.domain>2||t.epoch>2)throw Error("identity-bound");
  if(r==="ROTATED"&&(t.domain!==s.domain+1||t.epoch!==0||t.closed))throw Error("rotation-contract");
 }
 function walk(m){
  let todo=[init],seen=new Set([key(init)]),transitions=0,rotations=0,staleRejections=0,pinnedRejections=0,reads=0,exhausted=0;
  for(let i=0;i<todo.length;i++){const s=todo[i];for(const a of actions){const {t,r}=step(s,a,m);check(s,a,t,r);transitions++;if(r==="ROTATED")rotations++;if(r.startsWith("ACQUIRED:"))reads++;if(r==="REJECTED"&&a.d!==undefined&&a.d!==s.domain)staleRejections++;if(r==="REJECTED"&&s.pin&&["discard","rotate","reserve"].includes(a.op))pinnedRejections++;if(r==="REJECTED"&&s.epoch===2&&s.phase===0&&!s.closed&&a.op==="reserve")exhausted++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}}}
  return {states:seen.size,transitions,rotations,staleRejections,pinnedRejections,reads,exhausted};
 }
 const positive=walk(null),negative={};
 for(const [m,want] of Object.entries({"rotate-live":"rotation-with-live-debt","omit-domain":"stale-ticket","post-close":"closed-admission","wrap":"epoch-wrap","reclaim-pinned":"pinned-payload"})){
  let got="";try{walk(m)}catch(e){got=e.message}if(got!==want)throw Error(m+": "+got+" != "+want);negative[m]=got;
 }
 for(const v of Object.values(positive))if(!v)throw Error("vacuous coverage");
 return {bounds:{domains:2,epochsPerDomain:2,payloadValues:2,slots:1,readers:1},positive,negative,scope:"abstract serialized lifecycle; no weak-memory or payload runtime claim"};
})(),null,2));
