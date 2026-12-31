// Two-arm serialized select contract. Both descriptor reservations are admitted
// without consuming an already staged outcome. A selected exact retired
// demand commits once; losers retain outcomes until a later select. A bounded
// queue models stale/reordered wake hints. This is not scheduler implementation,
// multi-thread atomicity, fairness, or arbitrary-arity verification.
function explore(limit,capacity,mutant=""){
 const initial={epoch:0,phase:0,slot:[0,0],retired:[false,false],staged:[0,0],
   produced:[0,0],consumed:[0,0],live:[true,true],charge:0,receipts:[],q:[]};
 const key=JSON.stringify,copy=s=>JSON.parse(key(s));
 const ready=(s,i)=>s.phase===1&&s.slot[i]!==0&&s.retired[i]&&s.staged[i]!==0;
 const clear=(s,i)=>{s.slot[i]=0;s.retired[i]=false;};
 const finish=(s,winner)=>{
   s.phase=2;
   for(let i=0;i<2;i++)if(i===winner||s.retired[i]||mutant==="early-release")clear(s,i);
 };
 const commit=(t,i,token)=>{
   t.consumed[i]=t.staged[i];if(t.staged[i]>1)t.live[i]=false;t.staged[i]=0;
   if(mutant==="consume-loser"){const j=1-i;t.staged[j]=0;}
   t.charge++;t.receipts.push(token);finish(t,i);
 };
 const queue=[initial],seen=new Map([[key(initial),null]]);
 let transitions=0,preStaged=0,loserReady=0,stale=0,cancel=0,blocked=0,commits=0,full=0;
 function fail(s,event,error){let trace=[event],k=key(s);while(seen.get(k)){let p=seen.get(k);trace.push(p.event);k=p.prev;}return {error,trace:trace.reverse()};}
 for(let at=0;at<queue.length;at++){
  let s=queue[at],edges=[];
  const add=(event,fn,arm=-1,token=0)=>{let t=copy(s);fn(t);edges.push({event,t,arm,token});};
  if(s.phase!==1&&s.slot.every(x=>x===0)&&s.live.every(Boolean)&&s.epoch<limit){
   add("reserve both",t=>{
     t.epoch++;t.phase=1;t.slot=[2*t.epoch-1,2*t.epoch];t.retired=[false,false];
     if(mutant==="eager-admission")for(let i=0;i<2;i++)if(t.staged[i]){t.consumed[i]=t.staged[i];t.staged[i]=0;}
   });
  }else if(s.phase===2&&s.slot.some(Boolean))blocked++;
  for(let i=0;i<2;i++){
   // One produced outcome per descriptor; 1 record, 2 EOF, 3 failure.
   if(!s.produced[i]&&s.live[i])for(let v=1;v<=3;v++)add("publish "+i+" "+v,t=>{t.produced[i]=v;t.staged[i]=v;});
   if(s.slot[i]&&!s.retired[i])add("retire "+i,t=>{t.retired[i]=true;if(t.phase===2)clear(t,i);});
   if(ready(s,i)){
    if(s.q.length<capacity)add("observe "+i,t=>{t.q.push({i,token:s.slot[i]});});
    else full++;
    add("choose "+i,t=>commit(t,i,s.slot[i]),i,s.slot[i]);
   }else if(mutant==="before-retire"&&s.phase===1&&s.slot[i]&&s.staged[i]){
    add("choose "+i,t=>commit(t,i,s.slot[i]),i,s.slot[i]);
   }
  }
  if(s.phase===1)add("cancel select",t=>finish(t,-1));
  for(let j=0;j<s.q.length;j++){
   let {i,token}=s.q[j];
   add("dequeue "+token,t=>{t.q.splice(j,1);
    if(ready(s,i)&&(s.slot[i]===token||mutant==="stale-hint"))commit(t,i,token);
   },i,token);
  }
  for(const {event,t,arm,token} of edges){
   transitions++;let error;
   if(t.charge!==t.receipts.length||new Set(t.receipts).size!==t.receipts.length)error="duplicate or missing charge";
   if(t.charge>s.epoch+Number(event==="reserve both"))error="more than one commit per select";
   for(let i=0;i<2;i++){
    if(t.produced[i]!==0&&t.staged[i]!==t.produced[i]&&t.consumed[i]!==t.produced[i])error="lost outcome";
    if(t.staged[i]&&t.consumed[i])error="duplicated outcome";
    if(t.retired[i]&&!t.slot[i])error="orphan retirement";
    if(t.consumed[i]>1&&t.live[i])error="terminal lease retained after commit";
   }
   if(event==="reserve both"){
    if(s.staged.some(Boolean))preStaged++;
    if(key(s.staged)!==key(t.staged)||key(s.consumed)!==key(t.consumed)||key(s.live)!==key(t.live)||t.charge!==s.charge)error="reservation consumed an outcome";
   }
   if(event==="cancel select"){
    cancel++;
    if(key(s.staged)!==key(t.staged)||key(s.live)!==key(t.live)||t.charge!==s.charge)error="cancellation consumed outcome";
   }
   const didCommit=t.charge!==s.charge;
   if(didCommit){
    commits++;let j=1-arm;if(s.staged[j])loserReady++;
    if(!ready(s,arm)||token!==s.slot[arm])error="unauthorized commit";
    if(t.charge!==s.charge+1||t.staged[j]!==s.staged[j]||t.consumed[j]!==s.consumed[j]||t.live[j]!==s.live[j])error="loser changed or wrong charge";
   }
   if(event.startsWith("dequeue")&&(!ready(s,arm)||token!==s.slot[arm])){
    stale++;let {q:_,...a}=s,{q:__,...b}=t;if(key(a)!==key(b))error="stale hint changed authority";
   }
   if(didCommit||event==="cancel select")for(let i=0;i<2;i++)
    if(i!==(didCommit?arm:-1)&&s.slot[i]&&!s.retired[i]&&t.slot[i]!==s.slot[i])error="premature loser slot release";
   if(error)return fail(s,event,error);
   let k=key(t);if(!seen.has(k)){seen.set(k,{prev:key(s),event});queue.push(t);}
  }
 }
 return {limit,capacity,states:queue.length,transitions,preStaged,loserReady,stale,cancel,blocked,commits,full};
}
const profiles=[[1,1],[2,1],[2,2]].map(([n,q])=>explore(n,q));
for(const p of profiles)if(p.error||!p.preStaged||!p.loserReady||!p.stale||!p.cancel||!p.blocked||!p.commits||!p.full)throw Error(JSON.stringify(p));
const controls=["eager-admission","consume-loser","before-retire","early-release","stale-hint"].map(mutant=>({mutant,...explore(2,2,mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected "+c.mutant);
console.log(JSON.stringify({profiles,controls},null,2));
