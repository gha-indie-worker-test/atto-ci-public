// Timed wait extension: finite SC model, one slot, explicit timer ref acknowledgment.
// Deadline makes timeout eligible, not the unique winner; actual arbitration selects the outcome.
function exploreTimedWait(limit, mutant="none"){
 const initial={now:0,value:0,g:0,serial:0,phase:"idle",timer:"none",deadline:-1,resumed:false,winners:[],retired:0};
 const key=JSON.stringify,q=[{s:initial,p:-1,op:"start"}],seen=new Set([key(initial)]);
 let edges=0,timeout=0,late=0,stale=0,exhausted=0,prepark=0,acks=0,terminal=0;
 const pending=s=>s.phase==="registered"||s.phase==="parked";
 const settle=(s,outcome)=>{s.winners.push([s.serial,outcome]);s.phase="ready";};
 for(let k=0;k<q.length;k++){
  const s=q[k].s, next=[];
  const add=(op,meta,fn)=>{const t=JSON.parse(key(s));fn(t);next.push([op,meta,t]);};
  if(s.now<4)add("tick",{},t=>{t.now++;});
  add("store",{},t=>{t.value^=1;});
  if(s.phase==="idle"||s.phase==="retired"){
   if(s.g===limit&&mutant!=="wrap")add("exhausted admission",{kind:"exhausted"},()=>{});
   else if(s.serial<=limit)for(const expected of [0,1])for(const duration of [1,2])add("begin expected "+expected+" duration "+duration,{kind:"begin"},t=>{
    t.serial++;t.g=t.g===limit?1:t.g+1;t.resumed=false;t.deadline=t.now+duration;
    if(t.value!==expected){t.timer="none";settle(t,"mismatch");}
    else{t.phase="registered";t.timer="armed";}
   });
  }
  if(s.phase==="registered"||(mutant==="late_park"&&s.phase==="ready"&&!s.resumed))add("park",{kind:"park"},t=>{t.phase="parked";});
  for(const outcome of ["notify","cancel"])if(pending(s))add(outcome,{kind:outcome},t=>settle(t,outcome));
  if(s.timer==="armed"){
   if(s.now>=s.deadline||mutant==="early_timeout")add("timer delivery",{kind:"timer",ticket:s.g},t=>{
    t.timer="delivered";if(pending(t)||mutant==="double_settle")settle(t,"timeout");
   });
   if(s.phase==="ready")add("timer disarm acknowledgement",{kind:"ack"},t=>{t.timer="none";});
  }
  if(s.timer==="delivered")add("timer delivery acknowledgement",{kind:"ack"},t=>{t.timer="none";});
  for(let ticket=1;ticket<s.g;ticket++)add("stale timer "+ticket,{kind:"stale",ticket},t=>{
   if(mutant==="stale_timer"&&pending(t)){settle(t,"timeout");}
  });
  if(s.phase==="ready"&&!s.resumed)add("resume",{kind:"resume"},t=>{t.resumed=true;});
  if(s.phase==="ready"&&s.resumed&&(s.timer==="none"||mutant==="early_retire"))add("retire",{kind:"retire"},t=>{t.phase="retired";t.retired++;});
  if(s.phase==="retired"&&s.g===limit)terminal++;
  for(const [op,m,t] of next){
   edges++;let bad=null;
   if(m.kind==="begin"&&(s.retired!==s.serial||s.timer!=="none"||t.g!==s.g+1||t.g>limit))bad="generation reuse or wrap before proven retirement";
   if(m.kind==="timer"){
    if(s.now<s.deadline)bad="timer fired before deadline";
    if(pending(s))timeout++;else{late++;if(key(t.winners)!==key(s.winners))bad="losing timer rewrote outcome";}
   }
   if(m.kind==="stale"){stale++;if(key(t)!==key(s))bad="stale timer changed active generation";}
   if(m.kind==="exhausted"){exhausted++;if(key(s)!==key(t))bad="exhausted admission changed state";}
   if(m.kind==="ack")acks++;
   if((m.kind==="notify"||m.kind==="cancel"||m.kind==="timer")&&s.phase==="registered"&&t.phase==="ready")prepark++;
   if(m.kind==="retire"&&(!s.resumed||s.timer!=="none"))bad="retirement before continuation and timer reference ack";
   const current=t.winners.filter(w=>w[0]===t.serial);
   if(new Set(t.winners.map(w=>w[0])).size!==t.winners.length)bad="duplicate winner";
   if(pending(t)&&current.length)bad="completed wait parked again";
   if(["ready","retired"].includes(t.phase)&&current.length!==1)bad="missing or duplicate terminal winner";
   if(t.retired!==t.serial-(["registered","parked","ready"].includes(t.phase)?1:0))bad="physical retirement conservation";
   if(key(t.winners.slice(0,s.winners.length))!==key(s.winners))bad="winner history changed";
   if(bad){let trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return{limit,mutant,bad,states:q.length,edges,trace:trace.reverse()};}
   const id=key(t);if(!seen.has(id)){seen.add(id);q.push({s:t,p:k,op});if(q.length>250000)throw Error("state budget exceeded");}
  }
 }
 return{limit,mutant,states:q.length,edges,timeout,late,stale,exhausted,prepark,acks,terminal};
}
function verifyTimedWait(){
 const results=[1,2].map(n=>exploreTimedWait(n));
 for(const r of results)if(r.bad||!r.timeout||!r.late||!r.exhausted||!r.prepark||!r.acks||!r.terminal)throw Error(JSON.stringify(r));
 if(!results[1].stale)throw Error("stale timer unreachable");
 const controls=["wrap","early_timeout","double_settle","early_retire","stale_timer","late_park"].map(m=>exploreTimedWait(2,m));
 if(controls.some(r=>!r.bad))throw Error("negative control survived");
 return{results,controls,scope:"bounded abstract one-slot timer/reference retirement; discrete ticks, no real scheduler or fairness proof"};
}
console.log(JSON.stringify(verifyTimedWait()));
