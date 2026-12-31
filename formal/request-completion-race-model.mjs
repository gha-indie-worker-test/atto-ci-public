// Abstract atomic cancellation/completion model, not runtime concurrency proof.
function run(mut="none"){
 // A single request has two independently identified asynchronous operations.
 // Status: 0 pending, 1 completed, 2 cancelled. Physical pins end only by acknowledgement.
 const start={phase:0,op:[0,0],pins:[1,1],delivered:[0,0],retire:0};
 const actions=[{kind:"cancel"},...["complete","ack"].flatMap(kind=>[0,1].map(id=>({kind,id})))];
 const key=JSON.stringify,q=[start],seen=new Set([key(start)]),controls=new Set();let edges=0;
 for(let k=0;k<q.length;k++)for(const a of actions){
  const s=q[k],n=JSON.parse(key(s));let ok=false;
  if(a.kind==="cancel"&&s.phase===0){n.phase=1;for(let i=0;i<2;i++)if(n.op[i]===0)n.op[i]=2;ok=true}
  if(a.kind==="complete"&&s.pins[a.id]&&(s.op[a.id]===0||(mut==="late"&&s.op[a.id]===2))){
   n.op[a.id]=1;n.delivered[a.id]++;ok=true;
  }
  if(a.kind==="ack"&&s.pins[a.id]&&(s.op[a.id]!==0||mut==="pending_ack")){
   n.pins[a.id]=0;ok=true;
  }else if(a.kind==="ack"&&mut==="duplicate"&&!s.pins[a.id]&&s.pins[1-a.id]){n.pins[1-a.id]=0;ok=true}
  if(ok&&n.phase===1&&(!n.pins.some(Boolean)||mut==="early")){n.phase=2;n.retire++}
  edges++;
  const admit=a.kind==="cancel"?s.phase===0:a.kind==="complete"?s.phase===0&&s.op[a.id]===0&&s.pins[a.id]===1:s.pins[a.id]===1&&s.op[a.id]!==0;
  if(admit!==ok||(!ok&&key(s)!==key(n))||n.retire!==(n.phase===2?1:0)||(n.phase===2&&n.pins.some(Boolean))||n.delivered.some((d,i)=>d>1||(n.op[i]===2&&d!==0))||(a.kind==="ack"&&ok&&n.pins[1-a.id]!==s.pins[1-a.id]))return {mut,error:"invariant or admission",state:s,action:a};
  if(a.kind==="cancel"&&ok&&s.delivered.some(Boolean))controls.add("complete_before_cancel");
  if(a.kind==="complete"&&!ok&&s.op[a.id]===2&&s.pins[a.id])controls.add("cancel_before_complete");
  if(a.kind==="ack"&&ok&&s.phase===1&&n.phase===1)controls.add("partial_drain");
  if(a.kind==="ack"&&ok&&s.phase===1&&n.phase===2)controls.add("final_drain");
  if(a.kind==="ack"&&!ok&&!s.pins[a.id]&&s.pins[1-a.id])controls.add("duplicate_ack");
  if(!seen.has(key(n))){seen.add(key(n));q.push(n)}
 }
 return {mut,states:seen.size,edges,controls:[...controls].sort()};
}
const baseline=run(),mutations=['late','pending_ack','duplicate','early'].map(run);
if(baseline.error||baseline.controls.length!==5||mutations.some(x=>!x.error))throw Error(JSON.stringify({baseline,mutations}));
console.log(JSON.stringify({baseline,mutations,classification:'HOST_ABSTRACT_ONLY'},null,2));
