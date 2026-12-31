// Bounded owner-lane refinement for cancellation of a single stream demand.
// A cancellation clears only logical demand. The stream, outstanding transport,
// staged payload and sticky terminal outcome survive. Carrier retirement is
// independently authenticated; a queued wake is a hint. This models the
// common asynchronous path; immediate native delivery is a collapsed path.
// No implementation memory-order or scheduler fairness/liveness claim.
function explore(limit,capacity,mutant=""){
 const initial={lease:0,leaseSeq:0,op:0,opSeq:0,pending:false,retired:false,abandoned:false,
   physical:false,staged:0,terminal:"",produced:0,delivered:[],discarded:[],receipts:[],q:[],revoked:false};
 const key=JSON.stringify,clone=s=>JSON.parse(key(s));
 const eligible=s=>s.op&&s.pending&&s.lease&&!s.abandoned&&s.retired&&!s.revoked&&(s.staged||s.terminal)?s.op:0;
 const clear=s=>{s.op=0;s.pending=false;s.retired=false;s.abandoned=false;};
 const seen=new Map([[key(initial),null]]),todo=[initial];
 let transitions=0,cancel=0,cancelReady=0,cancelPhysical=0,retry=0,late=0,stale=0,terminalRetry=0,full=0;
 function fail(s,event,error){const trace=[event];let k=key(s);while(seen.get(k)){const p=seen.get(k);trace.push(p.event);k=p.prev;}
   return {error,trace:trace.reverse()};}
 for(let at=0;at<todo.length;at++){
  const s=todo[at],edges=[];
  const add=(event,fn,token=0)=>{const t=clone(s);fn(t);edges.push({event,t,token});};
  if(!s.revoked&&!s.lease&&!s.op&&s.leaseSeq<limit)add("open",t=>{t.lease=++t.leaseSeq;});
  if(!s.revoked&&s.lease&&!s.op&&s.opSeq<limit)add("next",t=>{t.op=++t.opSeq;t.pending=true;});
  if(s.pending&&!s.physical&&!s.staged&&!s.terminal)add("start",t=>{t.physical=true;});
  if(s.physical){
   if(s.revoked)add("late revoked completion",t=>{t.physical=false;});
   else {
    if(s.produced<2)add("record",t=>{t.physical=false;t.staged=++t.produced;});
    for(const x of ["eof","failure"])add(x,t=>{t.physical=false;t.terminal=x;});
   }
  }
  if(s.op&&!s.retired)add("retire",t=>{t.retired=true;if(t.abandoned)clear(t);});
  if(s.op&&s.pending&&!s.abandoned)add("abandon",t=>{
    t.pending=false;t.abandoned=true;
    if(mutant==="drop-staged")t.staged=0;
    if(mutant==="drop-lease")t.lease=0;
    if(mutant==="drop-transport")t.physical=false;
    if(t.retired||mutant==="premature-reuse")clear(t);
  });
  if(s.lease)add("close",t=>{t.lease=0;t.pending=false;if(t.op){t.abandoned=true;if(t.retired)clear(t);}});
  if(!s.revoked)add("revoke",t=>{t.revoked=true;t.lease=0;t.pending=false;if(t.staged)t.discarded.push(t.staged);t.staged=0;
     if(t.op){t.abandoned=true;if(t.retired)clear(t);}});
  if(eligible(s)){
    if(s.q.length<capacity)add("observe",t=>{t.q.push(s.op);});
    else full++;
  }
  for(let j=0;j<s.q.length;j++){
    const token=s.q[j];
    add("dequeue "+token,t=>{
      t.q.splice(j,1);
      if(!eligible(s)||(token!==eligible(s)&&mutant!=="stale-dispatch"))return;
      t.receipts.push(token);
      if(t.staged){t.delivered.push(t.staged);t.staged=0;}else t.lease=0;
      clear(t);
    },token);
  }
  for(const {event,t,token} of edges){
   transitions++;
   let error;
   if(!t.op&&(t.pending||t.retired||t.abandoned))error="orphan demand flags";
   if(t.pending&&(!t.lease||t.abandoned||t.revoked))error="invalid live demand";
   if(t.physical&&(t.staged||t.terminal))error="duplicate physical ownership";
   if(t.revoked&&(t.pending||t.staged||t.lease||eligible(t)))error="revoked authority";
   if(key([...t.delivered,...t.discarded,...(t.staged?[t.staged]:[])].sort())!==key([1,2].slice(0,t.produced)))error="record conservation";
   if(t.delivered.some((r,i)=>r!==i+1))error="FIFO";
   if(new Set(t.receipts).size!==t.receipts.length)error="duplicate dispatch";
   if(event==="abandon"){
     cancel++;if(s.staged||s.terminal)cancelReady++;if(s.physical)cancelPhysical++;
     if(t.lease!==s.lease)error="abandon surrendered stream";
     if(t.physical!==s.physical)error="abandon lost physical ticket";
     if(t.staged!==s.staged||t.terminal!==s.terminal)error="abandon lost outcome";
     if(!s.retired&&(t.op!==s.op||!t.abandoned))error="premature carrier reuse";
     if(eligible(t))error="abandoned operation still ready";
   }
   if(event==="next"&&s.opSeq>0){retry++;if(s.terminal)terminalRetry++;}
   if(event==="record"&&!s.pending)late++;
   if(event.startsWith("dequeue ")){
     const expected=token===eligible(s);
     const consumed=t.receipts.length!==s.receipts.length;
     if(!expected)stale++;
     if(consumed!==expected)error="stale or lost dispatch";
     if(!expected){const {q:_,...before}=s,{q:__,...after}=t;if(key(before)!==key(after))error="stale hint mutated state";}
   }
   if(error)return fail(s,event,error);
   const k=key(t);if(!seen.has(k)){seen.set(k,{prev:key(s),event});todo.push(t);}
  }
 }
 return {limit,capacity,states:todo.length,transitions,cancel,cancelReady,cancelPhysical,retry,late,stale,terminalRetry,full};
}
const profiles=[[2,1],[3,1],[3,2]].map(([n,q])=>explore(n,q));
for(const p of profiles)if(p.error||!p.cancelReady||!p.cancelPhysical||!p.retry||!p.late||!p.stale||!p.terminalRetry||!p.full)throw Error(JSON.stringify(p));
const controls=["drop-staged","drop-lease","drop-transport","premature-reuse","stale-dispatch"].map(mutant=>({mutant,...explore(3,2,mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected mutation "+c.mutant);
console.log(JSON.stringify({profiles,controls},null,2));
