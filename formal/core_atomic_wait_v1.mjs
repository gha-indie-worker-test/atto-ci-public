// Proposed wait admission/notify/cancel generation protocol. Finite SC abstraction only.
// Notify is not remembered before registration; mismatch check + registration is indivisible.
// Scheduler park/resume and real memory ordering require independent refinement.
function exploreWait(n, generations, mutant="none"){
 const initial={value:0,slots:Array.from({length:n},()=>({g:0,phase:"idle",expected:0,checked:-1,winners:[],retired:0}))};
 const key=JSON.stringify,q=[{s:initial,p:-1,op:"start"}],seen=new Set([key(initial)]);
 let edges=0,preparkWake=0,stale=0,immediate=0,terminal=0,cancellations=0,parks=0;
 for(let k=0;k<q.length;k++){
  const s=q[k].s, next=[];
  const add=(op,meta,fn)=>{const t=JSON.parse(key(s));fn(t);next.push([op,meta,t]);};
  const settle=(t,i,outcome)=>{const r=t.slots[i];r.phase="ready";r.winners.push([r.g,outcome]);};
  add("store "+(1-s.value),{},t=>{t.value=1-t.value;});
  add("notify_all",{},t=>{for(let i=0;i<n;i++)if(["registered","parked"].includes(t.slots[i].phase))settle(t,i,"notified");});
  for(let i=0;i<n;i++){
   const r=s.slots[i];
   if((r.phase==="idle"||r.phase==="retired"||mutant==="early_reuse"&&r.phase==="ready")&&r.g<generations)
    for(const expected of [0,1])add("begin "+i+" expected "+expected,{i,kind:"begin"},t=>{
      const x=t.slots[i];x.g++;x.expected=expected;x.checked=-1;
      if(mutant==="split_check"&&t.value===expected){x.phase="checking";x.checked=t.value;}
      else if(t.value!==expected)settle(t,i,"mismatch");
      else x.phase="registered";
    });
   if(r.phase==="checking")add("register after check "+i,{i,kind:"register"},t=>{t.slots[i].phase="registered";});
   if(r.phase==="registered"||mutant==="late_park"&&r.phase==="ready")
    add("park "+i,{i,kind:"park"},t=>{t.slots[i].phase="parked";});
   if(r.phase==="ready")add("resume and retire "+i,{i,kind:"retire"},t=>{t.slots[i].phase="retired";t.slots[i].retired++;});
   for(let ticket=1;ticket<=r.g;ticket++){
    add("cancel "+i+" ticket "+ticket,{i,kind:"cancel",ticket},t=>{
      const x=t.slots[i],matches=ticket===x.g||mutant==="stale_ticket";
      if(matches&&(["registered","parked"].includes(x.phase)||mutant==="double_settle"&&x.phase==="ready"))settle(t,i,"cancelled");
    });
   }
  }
  if(s.slots.every(x=>x.g===generations&&x.phase==="retired"))terminal++;
  for(const [op,m,t] of next){
   edges++;let bad=null;
   if(m.kind==="cancel"){
    if(m.ticket!==s.slots[m.i].g){stale++;if(key(s.slots[m.i])!==key(t.slots[m.i]))bad="stale cancellation changed current generation";}
    else if(t.slots[m.i].winners.length>s.slots[m.i].winners.length)cancellations++;
   }
   if(m.kind==="begin"){
    if(s.slots[m.i].retired!==s.slots[m.i].g)bad="slot reused before physical retirement";
    if(t.slots[m.i].phase==="ready")immediate++;
   }
   if(m.kind==="register"&&s.value!==s.slots[m.i].expected)bad="check/register race admitted obsolete expected value";
   if(m.kind==="park")parks++;
   for(let i=0;i<n;i++){
    const a=s.slots[i],b=t.slots[i];
    if(op==="notify_all"&&a.phase==="registered"&&b.phase==="ready")preparkWake++;
    const current=b.winners.filter(x=>x[0]===b.g);
    if(new Set(b.winners.map(x=>x[0])).size!==b.winners.length)bad="multiple logical winners for one generation";
    if(["registered","parked","checking"].includes(b.phase)&&current.length)bad="completed wait parked or registered again";
    if(["ready","retired"].includes(b.phase)&&current.length!==1)bad="terminal wait without exactly one outcome";
    if(b.retired!==b.g-(["registered","parked","checking","ready"].includes(b.phase)?1:0))bad="physical retirement conservation";
    if(b.winners.length<a.winners.length||key(b.winners.slice(0,a.winners.length))!==key(a.winners))bad="winner rewritten";
   }
   if(bad){const trace=[op];for(let j=k;j>=0;j=q[j].p)trace.push(q[j].op);return {n,generations,mutant,bad,states:q.length,edges,trace:trace.reverse()};}
   const id=key(t);if(!seen.has(id)){seen.add(id);q.push({s:t,p:k,op});if(q.length>300000)throw Error("state bound");}
  }
 }
 return {n,generations,mutant,states:q.length,edges,preparkWake,stale,immediate,terminal,cancellations,parks};
}
function verifyWait(){
 const results=[[1,2],[2,1],[2,2]].map(x=>exploreWait(...x));
 for(const r of results)if(r.bad||!r.preparkWake||!r.immediate||!r.terminal||!r.cancellations||!r.parks)throw Error(JSON.stringify(r));
 if(!results[0].stale||!results[2].stale)throw Error("no stale ticket coverage");
 const controls=["split_check","late_park","stale_ticket","double_settle","early_reuse"].map(m=>exploreWait(1,2,m));
 if(controls.some(r=>!r.bad))throw Error("negative control survived");
 return {results,controls,scope:"bounded SC abstract wait/notify/cancel and logical/physical retirement; no scheduler or liveness refinement"};
}
console.log(JSON.stringify(verifyWait()));
