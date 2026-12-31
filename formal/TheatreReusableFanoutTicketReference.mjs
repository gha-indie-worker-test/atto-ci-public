// Reusable multicast reservation slots, explicit credit ledger, finite epoch exhaustion and drain rank.
// Abstract host model; not a production backend implementation.
// Run: node formal/TheatreReusableFanoutTicketReference.mjs
const result=(function verify(){
 const limit=2, cap=1, fresh=()=>({closed:false,free:[cap,cap],slots:[{epoch:0,phase:0,mask:0},{epoch:0,phase:0,mask:0}]});
 const clone=x=>JSON.parse(JSON.stringify(x)),key=JSON.stringify;
 const bit=(m,i)=>Boolean(m&(1<<i)),pop=m=>Number(bit(m,0))+Number(bit(m,1));
 const rank=s=>s.slots.reduce((n,p)=>n+(p.phase===1?1+pop(p.mask):p.phase===2?pop(p.mask):0),0);
 function step(s,a,mutant){
  const t=clone(s),p=t.slots[a.slot??0];let r="REJECTED";
  const refund=m=>{for(let i=0;i<2;i++)if(bit(m,i))t.free[i]++;};
  const reset=()=>{p.phase=0;p.mask=0;};
  if(a.op==="close"){if(!s.closed){t.closed=true;r="CLOSED";}}
  else if(a.op==="reserve"){
   if((!s.closed||mutant==="post-close")&&p.phase===0&&p.epoch<limit&&[1,2,3].includes(a.mask)&&t.free.every((v,i)=>!bit(a.mask,i)||v>0)){
    p.epoch++;p.phase=1;p.mask=a.mask;for(let i=0;i<2;i++)if(bit(p.mask,i))t.free[i]--;r="RESERVED";
   }
  }else if(p.epoch===a.epoch||mutant==="stale-token"&&a.epoch<p.epoch){
   if(a.op==="commit"&&p.phase===1&&!s.closed){p.phase=2;r="COMMITTED";}
   if(a.op==="cancel"&&p.phase===1){if(mutant!=="leak-refund")refund(p.mask);reset();r="CANCELLED";}
   if(a.op==="settle"&&p.phase===2&&bit(p.mask,a.recipient)){
    refund(1<<a.recipient);p.mask&=~(1<<a.recipient);if(!p.mask)reset();r=s.closed?"DISCARDED":"DELIVERED";
   }else if(a.op==="settle"&&p.phase===2&&mutant==="double-refund"){refund(1<<a.recipient);r="DELIVERED";}
   if(a.op==="recycle"&&p.phase!==0&&mutant==="early-recycle"){reset();r="RECYCLED";}
  }
  return {t,r};
 }
 const actions=[{op:"close"}];
 for(let slot=0;slot<2;slot++){
  for(let mask=1;mask<=3;mask++)actions.push({op:"reserve",slot,mask});
  for(let epoch=1;epoch<=limit+1;epoch++){
   for(const op of ["commit","cancel","recycle"])actions.push({op,slot,epoch});
   for(let recipient=0;recipient<2;recipient++)actions.push({op:"settle",slot,epoch,recipient});
  }
 }
 function check(s,a,t,r){
  if(r==="REJECTED"&&key(s)!==key(t))throw Error("rejection-mutates");
  if(s.closed&&a.op==="reserve"&&r==="RESERVED")throw Error("post-close-admission");
  if(a.epoch!==undefined&&a.epoch!==s.slots[a.slot].epoch&&r!=="REJECTED")throw Error("stale-ticket");
  for(let i=0;i<2;i++){
   const outstanding=t.slots.reduce((v,p)=>v+Number(bit(p.mask,i)),0);
   if(t.free[i]<0||t.free[i]>cap||t.free[i]+outstanding!==cap)throw Error("credit-conservation");
  }
  for(let i=0;i<2;i++){
   const p=t.slots[i],old=s.slots[i];
   if((p.phase===0)!==(p.mask===0)||p.epoch<old.epoch||p.epoch>limit)throw Error("slot-state");
  }
  if(s.closed&&r!=="REJECTED"&&rank(t)>=rank(s))throw Error("drain-rank");
 }
 function walk(m){
  const init=fresh(),seen=new Set([key(init)]),todo=[init];let transitions=0,rejected=0,drains=0,maxRank=0;
  for(let i=0;i<todo.length;i++){
   const s=todo[i];maxRank=Math.max(maxRank,rank(s));let progress=0;
   for(const a of actions){const {t,r}=step(s,a,m);transitions++;check(s,a,t,r);
    if(r==="REJECTED")rejected++;
    if(s.closed&&r!=="REJECTED"){progress++;drains++;}
    const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);}
   }
   if(s.closed&&rank(s)>0&&!progress)throw Error("drain-deadlock");
   if(s.closed&&rank(s)===0&&s.free.some(v=>v!==cap))throw Error("terminal-debt");
  }
  return {states:seen.size,transitions,rejected,drains,maxRank};
 }
 const positive=walk(null),negative={};
 for(const [m,want] of Object.entries({"post-close":"post-close-admission","stale-token":"stale-ticket","leak-refund":"credit-conservation","double-refund":"credit-conservation","early-recycle":"credit-conservation"})){
  let got="";try{walk(m)}catch(e){got=e.message}if(got!==want)throw Error(`${m}: ${got} != ${want}`);negative[m]=got;
 }
 const cases=[
  {name:"aba-after-cancel",steps:[[{op:"reserve",slot:0,mask:3},"RESERVED"],[{op:"cancel",slot:0,epoch:1},"CANCELLED"],[{op:"reserve",slot:0,mask:1},"RESERVED"],[{op:"cancel",slot:0,epoch:1},"REJECTED"],[{op:"commit",slot:0,epoch:2},"COMMITTED"],[{op:"settle",slot:0,epoch:2,recipient:0},"DELIVERED"],[{op:"reserve",slot:0,mask:1},"REJECTED"]]},
  {name:"close-drain",steps:[[{op:"reserve",slot:0,mask:1},"RESERVED"],[{op:"commit",slot:0,epoch:1},"COMMITTED"],[{op:"reserve",slot:1,mask:2},"RESERVED"],[{op:"close"},"CLOSED"],[{op:"commit",slot:1,epoch:1},"REJECTED"],[{op:"settle",slot:0,epoch:1,recipient:0},"DISCARDED"],[{op:"cancel",slot:1,epoch:1},"CANCELLED"],[{op:"reserve",slot:1,mask:3},"REJECTED"]]},
  {name:"atomic-capacity",steps:[[{op:"reserve",slot:0,mask:1},"RESERVED"],[{op:"reserve",slot:1,mask:3},"REJECTED"],[{op:"reserve",slot:1,mask:2},"RESERVED"],[{op:"cancel",slot:0,epoch:1},"CANCELLED"],[{op:"cancel",slot:1,epoch:1},"CANCELLED"]]}
 ];
 let traceSteps=0;
 for(const c of cases){let s=fresh();for(const [a,want] of c.steps){const {t,r}=step(s,a,null);if(r!==want)throw Error(`${c.name}: ${r} != ${want}`);check(s,a,t,r);s=t;traceSteps++;}if(s.free.some(v=>v!==cap))throw Error("trace terminal debt");}
 return {bounds:{slots:2,recipients:2,capacityPerRecipient:cap,maxEpoch:limit},positive,negative,traceSteps,cases,scope:"abstract host model; rank proves existence of bounded drain and strict progress on successful cleanup, not scheduler fairness"};
})();
console.log(JSON.stringify(result,null,2));
