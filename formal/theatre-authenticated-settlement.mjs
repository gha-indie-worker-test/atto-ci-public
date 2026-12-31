// Bounded composition: two participants, five abstract durable voters, one
// decision slot, one subscriber, one incarnation change per participant.
// Signatures, durable storage, and quorum uniqueness are trusted predicates.
// No election, networking, cryptographic or liveness proof.
const all=3;
const pop=n=>{let c=0;while(n){n&=n-1;c++}return c};
function explore(mode="correct"){
 // durable prepare, received authenticated receipt, new incarnation, retained key,
 // commit vote mask, decision (0 pending, 1 commit, 2 abort), applied, outbox,
 // subscriber dedup, effect count, current authority violation, foreign receipt
 const initial=[0,0,0,all,0,0,0,0,0,0,0,0];
 const q=[{s:initial,from:-1,label:"start"}],seen=new Set([initial.join(",")]);
 let edges=0,recovered=0,completed=0,partial=0;
 for(let i=0;i<q.length;i++){
  const {s}=q[i],[prep,rcpt,epoch,keys,votes,decision,applied,outbox,dedup,effects,stale,foreign]=s;
  const fail=why=>{const trace=[];for(let j=i;j>0;j=q[j].from)trace.push(q[j].label);return {mode,why,trace:trace.reverse()}};
  if(rcpt&~prep)return fail("receipt without durable prepare");
  if(foreign)return fail("foreign receipt admitted");
  if(decision===1&&(rcpt!==all||pop(votes)<3))return fail("commit without complete authenticated prepares and quorum");
  if(applied&&decision!==1)return fail("apply without commit");
  if((prep&~applied)&~keys && decision!==2)return fail("unresolved historical key lost");
  if(stale)return fail("stale incarnation mutated resource");
  if(outbox&&(decision!==1||applied!==all))return fail("publication before complete application");
  if(effects>1||effects!==dedup||effects&&!outbox)return fail("subscriber effect not atomically deduplicated");
  if(epoch&applied)recovered++;
  if(outbox&&dedup)completed++;
  if(applied&&applied!==all)partial++;
  const add=(delta,label)=>{let t=s.slice();for(const [j,v] of delta)t[j]=v;edges++;let k=t.join(",");if(!seen.has(k)){seen.add(k);q.push({s:t,from:i,label})}};
  for(const bit of [1,2]){
   if(!(epoch&bit))add([[2,epoch|bit],[3,mode==="drop_key"?keys&~bit:keys]],"rotate actor "+bit);
   if(!decision&&!(prep&bit)&&!(epoch&bit))add([[0,prep|bit]],"durably prepare "+bit);
   if(!decision&&!(rcpt&bit)&&((prep&bit)||mode==="early_receipt")&&(keys&bit))add([[1,rcpt|bit]],"deliver receipt "+bit);
   if(decision===1&&!(applied&bit)){
    add([[6,applied|bit]],"apply via recovery authority "+bit);
    if((epoch&bit)&&mode==="stale_apply")add([[10,1]],"apply via stale actor "+bit);
   }
  }
  if(!decision){
   if(mode==="foreign_receipt")add([[11,1]],"accept foreign signature");
   if(rcpt===all||mode==="early_vote"){
    for(let bit=1;bit<=16;bit*=2)if(!(votes&bit))add([[4,votes|bit]],"durable commit vote "+bit);
   }
   if((pop(votes)>=3||mode==="minority")&&(rcpt===all||mode==="early_vote"))add([[5,1]],"commit");
   // Abstract mutually exclusive authoritative abort; no vote reuse.
   add([[5,2]],"authoritative abort");
  }
  if(decision===1&&!outbox&&(applied===all||mode==="early_publish"))add([[7,1]],"publish durable outbox");
  if(outbox&&(!dedup||mode==="duplicate_effect"))add([[8,1],[9,Math.min(effects+1,2)]],"settle subscriber effect");
 }
 if(mode!=="correct")throw Error("undetected mutant "+mode);
 if(!recovered||!completed||!partial)throw Error("vacuous");
 return {mode,states:q.length,edges,recovered,completed,partial};
}
const modes=["drop_key","early_receipt","foreign_receipt","early_vote","minority","stale_apply","early_publish","duplicate_effect"];
const result=[explore(),...modes.map(explore)];
if(result.slice(1).some(r=>!r.why))throw Error("negative controls");
console.log(JSON.stringify(result,null,2));
