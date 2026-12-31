// Bounded owner-lane stream refinement. A stream lease persists across
// records, but a demand identity never repeats. Two ordered record identities,
// terminal EOF/failure, close/reopen, and independent carrier/transport retirement.
function explore(limit,mutant=""){
 const initial={nextLease:1,lease:0,nextOp:1,wait:0,retired:false,abandoned:false,
   physical:false,staged:0,terminal:"",produced:0,delivered:[],discarded:[],receipts:[],revoked:false};
 const key=JSON.stringify,clone=s=>JSON.parse(key(s));
 const ready=s=>s.staged!==0||s.terminal!=="";
 const wake=s=>s.wait&&s.retired&&!s.abandoned&&!s.revoked&&ready(s)?s.wait:0;
 const clear=s=>{s.wait=0;s.retired=false;s.abandoned=false;};
 const queue=[[initial,[]]],seen=new Set([key(initial)]);
 let transitions=0,stale=0,sameLeaseNext=0,closedReady=0,late=0;
 for(let i=0;i<queue.length;i++){
  const [s,trace]=queue[i],edges=[];
  const add=(name,fn,token=0)=>{const t=clone(s);fn(t);edges.push({name,t,token});};
  if(!s.revoked&&!s.lease&&!s.wait&&s.nextLease<=limit)add("open",t=>{t.lease=t.nextLease++;});
  if(!s.revoked&&s.lease&&!s.wait&&s.nextOp<=limit)
   add("next",t=>{t.wait=mutant==="reuse-lease-token"?t.lease:t.nextOp;t.nextOp++;});
  if(s.wait&&!s.abandoned&&!s.revoked&&!s.physical&&!ready(s))
   add("start",t=>{t.physical=true;});
  if(s.physical){
   if(s.revoked)add("late callback",t=>{t.physical=false;});
   else{
    if(s.produced<2)add("record",t=>{t.physical=false;t.staged=++t.produced;});
    for(const terminal of ["eof","failure"])add(terminal,t=>{t.physical=false;t.terminal=terminal;});
   }
  }
  if(s.wait&&!s.retired)add("retire",t=>{t.retired=true;if(t.abandoned)clear(t);});
  if(s.lease)add("close",t=>{
   t.lease=0;if(mutant==="drop-on-close")t.staged=0;
   if(t.wait){t.abandoned=true;if(t.retired||mutant==="release-before-retire")clear(t);}
  });
  if(!s.revoked)add("revoke",t=>{
   t.revoked=true;t.lease=0;if(t.staged)t.discarded.push(t.staged);t.staged=0;
   if(t.wait){t.abandoned=true;if(t.retired)clear(t);}
  });
  for(let token=1;token<s.nextOp;token++){
   if(token!==wake(s))stale++;
   if(!wake(s)||token!==wake(s)&&mutant!=="stale-dispatch")continue;
   add("dispatch",t=>{
    t.receipts.push(token);
    if(t.staged){t.delivered.push(t.staged);t.staged=0;}else t.lease=0;
    clear(t);
   },token);
  }
  for(const {name,t,token} of edges){
   transitions++;let error=null;
   if(!t.wait&&(t.retired||t.abandoned))error="orphan flags";
   if(t.wait&&!t.abandoned&&!t.lease)error="live demand without stream";
   if(t.revoked&&(t.lease||t.staged||wake(t)))error="revoked authority";
   if(t.physical&&ready(t))error="physical overlap";
   if(key([...t.delivered,...t.discarded,...(t.staged?[t.staged]:[])].sort())!==key([1,2].slice(0,t.produced)))error="record conservation";
   if(t.delivered.some((r,i)=>r!==i+1))error="FIFO order";
   if(new Set(t.receipts).size!==t.receipts.length)error="operation identity reused";
   if(name==="dispatch"&&token!==wake(s))error="stale dispatch";
   if(name==="close"&&s.wait&&!s.retired&&!t.wait)error="premature carrier slot reuse";
   if(name==="next"&&s.receipts.length&&s.lease){sameLeaseNext++;if(s.receipts.includes(t.wait))error="previous demand identity reused";}
   if(name==="close"&&s.staged)closedReady++;
   if(name==="late callback")late++;
   if(error)return {error,trace:[...trace,name]};
   const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,name]]);}
  }
 }
 return {states:seen.size,transitions,stale,sameLeaseNext,closedReady,late};
}
const profiles=[2,3,4].map(limit=>({limit,...explore(limit)}));
for(const p of profiles)if(p.error||!p.sameLeaseNext||!p.closedReady||!p.late)throw Error(JSON.stringify(p));
const controls=["reuse-lease-token","drop-on-close","release-before-retire","stale-dispatch"].map(mutant=>({mutant,...explore(4,mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected "+c.mutant);
console.log(JSON.stringify({profiles,controls},null,2));
