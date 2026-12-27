// Bounded durable prepare issuance, historical key retention, and current
// incarnation recovery authority. Authentication is an abstract predicate.
// One participant, two incarnation values, one decision slot; not Raft/transport.
function explore(mode="correct"){
 // [epoch,online,durable,issued,delivered,decision,applied,retainedKey,retired]
 // decision 0 pending 1 commit 2 abort. All receipts are for epoch 1.
 const start=[1,1,0,0,0,0,0,1,0],q=[{s:start,parent:-1,label:"start"}],seen=new Set([start.join(",")]);
 let edges=0,oldReceipt=0,afterRestart=0,appliedAfterRestart=0,crashed=0,staleRejected=0;
 for(let i=0;i<q.length;i++){
  const {s}=q[i],[epoch,online,durable,issued,delivered,decision,applied,key,retired]=s;
  const fault=(why,label)=>{const trace=label?[label]:[];for(let j=i;j>0;j=q[j].parent)trace.push(q[j].label);return {mode,why,trace:trace.reverse()}};
  const add=(changes,label)=>{const t=s.slice();for(const [k,v] of changes)t[k]=v;edges++;const k=t.join(",");if(!seen.has(k)){seen.add(k);q.push({s:t,parent:i,label})}};
  if(issued&&!durable&&!retired)return fault("receipt without retained durable preparation");
  if(decision===1&&!delivered)return fault("commit without authenticated delivered receipt");
  if(applied&&decision!==1)return fault("application without committed decision");
  if(retired&&!(decision===2||decision===1&&applied))return fault("unresolved obligation retired");
  if(durable&&!retired&&!key)return fault("historical key lost before obligation settlement");
  if(epoch===2&&delivered&&!retired)oldReceipt++;
  if(epoch===2&&durable&&!retired)afterRestart++;
  if(epoch===2&&applied)appliedAfterRestart++;
  if(!online&&durable&&!retired)crashed++;
  if(online)add([[1,0],[2,mode==="lose_prepare_on_crash"?0:durable]],"crash");
  else add([[1,1]],"restart same incarnation");
  if(online&&epoch===1)add([[0,2],[7,mode==="drop_old_key"?0:key]],"rotate incarnation");
  if(!decision&&!retired&&online&&epoch===1&&!durable)add([[2,1]],"commit durable preparation");
  if(!decision&&!retired&&online&&epoch===1&&!issued&&(durable||mode==="sign_before_commit")){
   add([[3,1]],"issue historical receipt");
  }
  if(!decision&&!retired&&!delivered&&issued&&key)add([[4,1]],"deliver authenticated epoch-1 receipt");
  if(!decision&&!retired&&!delivered&&mode==="foreign_receipt")return fault("foreign receipt admitted","admit receipt from other plan");
  if(!decision){if(delivered||mode==="commit_without_receipt")add([[5,1]],"commit decision");add([[5,2]],"abort decision");}
  if(decision===1&&!applied&&online){
   // Recovery applies on behalf of the committed obligation, never on old
   // ordinary actor authority. A delayed old-epoch ordinary write is rejected.
   if(epoch===2){staleRejected++;if(mode==="stale_mutation")return fault("old incarnation mutated current resource","accept delayed epoch-1 write");}
   add([[6,1]],"apply by current recovery authority");
  }
  if(!retired&&(decision===2||decision===1&&applied||mode==="premature_retire"&&durable))add([[8,1],[2,0],[7,0]],"retire obligation and old key");
 }
 if(mode!=="correct")throw Error("undetected mutant "+mode);
 if(!oldReceipt||!afterRestart||!appliedAfterRestart||!crashed||!staleRejected)throw Error("vacuous");
 return {mode,states:q.length,edges,oldReceipt,afterRestart,appliedAfterRestart,crashed,staleRejected};
}
const modes=["sign_before_commit","lose_prepare_on_crash","drop_old_key","foreign_receipt","commit_without_receipt","stale_mutation","premature_retire"];
const result=[explore(),...modes.map(explore)];
if(result.slice(1).some(v=>!v.why))throw Error("negative control failed");
console.log(JSON.stringify(result,null,2));
