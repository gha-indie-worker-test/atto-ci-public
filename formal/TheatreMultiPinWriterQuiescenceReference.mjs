// Bounded model: cancel requests do not release writer debt; pins survive closure.
console.log(JSON.stringify((function verify(){
 const init={domain:1,epoch:0,closed:false,phase:0,revoked:false,payload:0,issued:0,pins:0};
 const key=JSON.stringify,bit=(i)=>1<<i;
 const actions=[{op:"close"},{op:"rotate"}];
 for(let p=1;p<=2;p++)actions.push({op:"reserve",p});
 for(let d=1;d<=2;d++)for(let e=1;e<=2;e++){
  for(const op of ["requestCancel","finishWrite","retire"])actions.push({op,d,e});
  for(let i=0;i<2;i++)for(const op of ["pin","read","release"])actions.push({op,d,e,i});
 }
 function step(s,a,m){
  let t={...s},r="REJECTED";
  const clear=()=>{t.phase=0;t.revoked=false;t.payload=0;t.issued=0;t.pins=0;};
  if(a.op==="close"){if(!s.closed){t.closed=true;if(s.phase===1)t.revoked=true;r="CLOSED";}}
  else if(a.op==="rotate"){
   if(s.closed&&s.domain<2&&(s.phase===0||m==="rotate-live")){t={...init,domain:s.domain+1};r="ROTATED";}
  }else if(a.op==="reserve"){
   if(!s.closed&&s.phase===0&&s.epoch<2){t.epoch++;t.phase=1;t.payload=a.p;r="RESERVED";}
  }else if((s.domain===a.d||m==="omit-domain")&&s.epoch===a.e){
   if(a.op==="requestCancel"&&s.phase===1&&!s.revoked){t.revoked=true;if(m==="early-cancel")clear();r="CANCEL_REQUESTED";}
   if(a.op==="finishWrite"&&s.phase===1){
    if((s.revoked||s.closed)&&m!=="commit-revoked"){clear();r="ABORTED";}else{t.phase=2;t.revoked=false;r="PUBLISHED";}
   }
   if(a.op==="pin"&&s.phase===2&&!s.closed&&(!(s.issued&bit(a.i))||m==="reuse-pin")&&!(s.pins&bit(a.i))){t.issued|=bit(a.i);t.pins|=bit(a.i);r="PINNED";}
   if(a.op==="read"&&s.phase===2&&(s.pins&bit(a.i)))r="READ:"+s.payload;
   if(a.op==="release"&&s.phase===2&&(s.pins&bit(a.i))){t.pins&=~bit(a.i);r="RELEASED";}
   if(a.op==="retire"&&s.phase===2&&(s.pins===0||m==="reclaim-pinned")&&(s.closed||s.issued===3)){clear();r="RETIRED";}
  }
  return {t,r};
 }
 function check(s,a,t,r){
  if(r==="REJECTED"&&key(s)!==key(t))throw Error("failure-atomicity");
  if(r==="ROTATED"&&s.phase!==0)throw Error("rotate-before-quiescence");
  if(a.d!==undefined&&r!=="REJECTED"&&(s.domain!==a.d||s.epoch!==a.e))throw Error("stale-ticket");
  if(r==="CANCEL_REQUESTED"&&t.phase!==1)throw Error("writer-debt-lost");
  if(r==="PUBLISHED"&&(s.closed||s.revoked))throw Error("revoked-publication");
  if(r==="PINNED"&&(s.issued&bit(a.i)))throw Error("pin-reused");
  if(s.pins&&(t.payload!==s.payload||t.domain!==s.domain||t.epoch!==s.epoch))throw Error("pinned-payload");
  if(s.closed&&["RESERVED","PINNED","PUBLISHED"].includes(r))throw Error("closed-admission");
  if((t.phase===0)!==(t.payload===0)||t.pins&~t.issued||t.phase!==2&&t.pins!==0||t.revoked&&t.phase!==1)throw Error("state-invariant");
  if(t.domain<s.domain||t.domain===s.domain&&t.epoch<s.epoch)throw Error("identity-regression");
 }
 function walk(m){
  const todo=[init],seen=new Set([key(init)]);let transitions=0,dualPins=0,revokedWriters=0,aborts=0,retireDenials=0,rotations=0,reads=0,stale=0;
  for(let i=0;i<todo.length;i++){
   const s=todo[i];if(s.pins===3)dualPins++;if(s.phase===1&&s.revoked)revokedWriters++;
   for(const a of actions){
    const {t,r}=step(s,a,m);check(s,a,t,r);transitions++;
    if(r==="ABORTED")aborts++;if(r==="ROTATED")rotations++;if(r.startsWith("READ:"))reads++;
    if(r==="REJECTED"&&a.op==="retire"&&s.pins&&a.d===s.domain&&a.e===s.epoch)retireDenials++;
    if(r==="REJECTED"&&a.d!==undefined&&a.d!==s.domain)stale++;
    const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}
   }
  }
  return {states:seen.size,transitions,dualPins,revokedWriters,aborts,retireDenials,rotations,reads,stale};
 }
 const positive=walk(null),negative={};
 for(const [m,want] of Object.entries({"rotate-live":"rotate-before-quiescence","omit-domain":"stale-ticket","early-cancel":"writer-debt-lost","commit-revoked":"revoked-publication","reuse-pin":"pin-reused","reclaim-pinned":"pinned-payload"})){
  let got="";try{walk(m)}catch(e){got=e.message}if(got!==want)throw Error(m+": "+got+" != "+want);negative[m]=got;
 }
 for(const v of Object.values(positive))if(!v)throw Error("vacuous");
 return {bounds:{domains:2,epochs:2,readers:2,payloadValues:2,slots:1},positive,negative,scope:"abstract serialized transitions; writer completion denotes actual quiescence, no weak-memory or production runtime claim"};
})(),null,2));
