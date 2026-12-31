// Finite host reference model, not production authority, transport or durable storage.
const LIMIT=3;
const initial=()=>({phase:"pending",used:0,target:"parent",epoch:1,attempt:0,effects:0,held:1});
const origin="tenant/runtime/child#1/event#1";
const ticket=s=>({origin,target:s.target,epoch:s.epoch,attempt:s.attempt});
const matches=(s,t)=>s.attempt!==0&&t.origin===origin&&t.target===s.target&&t.epoch===s.epoch&&t.attempt===s.attempt;
// All actions represent trusted internal evidence unless explicitly unauthenticated.
// An effect may have committed before transport failed: uncertainty cannot be refunded.
function step(s,a,mutant=""){
  const same=matches(s,a.ticket||{});
  const auth=a.auth===true;
  switch(a.kind){
    case "offer":
      if(s.phase!=="pending"||s.used===LIMIT)return s;
      return {...s,phase:"offered",used:s.used+1,attempt:s.used+1};
    case "transport_receipt":
      if(mutant==="transport_ack"&&auth&&same&&s.phase==="offered")
        return {...s,phase:"settled",held:0,attempt:0};
      return s;
    case "start_effect":
      if(!auth||!same||s.phase!=="offered")return s;
      return {...s,phase:"uncertain"};
    case "reconcile_applied":
      if(!auth||!same||s.phase!=="uncertain")return s;
      return {...s,phase:"committed",effects:s.effects+1};
    case "reconcile_not_applied":
      if(!auth||!same||s.phase!=="uncertain"||a.fenced!==true)return s;
      if(mutant==="reuse_attempt")return {...s,phase:"offered"};
      return {...s,phase:"pending",attempt:0};
    case "retry":
      if(!auth||!same||(a.fenced!==true&&mutant!=="ignore_fence")||(s.phase!=="offered"&&!(mutant==="retry_uncertain"&&s.phase==="uncertain")))return s;
      // Requires affirmative authoritative nonexecution/fencing proof; never a timeout.
      return {...s,phase:"pending",attempt:0};
    case "transfer":
      if(!auth||!same||a.fenced!==true||s.phase!=="offered"||s.target==="root")return s;
      return {...s,phase:"pending",target:"root",epoch:2,attempt:0};
    case "ack":
      if(!auth||(!same&&!(mutant==="ignore_attempt"&&a.ticket?.origin===origin))||
         (s.phase!=="committed"&&!(mutant==="ack_before_commit"&&s.phase==="offered")))return s;
      return {...s,phase:"settled",attempt:0,held:0};
    case "timeout":
      return s; // ambiguous, retain reserved escrow, never replay effects
    default: throw Error("bad action");
  }
}
function invariant(s){
  if(s.used<0||s.used>LIMIT||s.effects<0||s.effects>1)throw Error("boundedness/effect duplication");
  if(s.held!==(s.phase==="settled"?0:1))throw Error("escrow conservation");
  if((s.phase==="committed"||s.phase==="settled")!==(s.effects===1))throw Error("effect evidence");
  if((s.phase==="pending"||s.phase==="settled")!==(s.attempt===0))throw Error("attempt lifetime");
  if(s.attempt!==0&&s.attempt!==s.used)throw Error("attempt monotonicity");
  if((s.target==="root")!==(s.epoch===2))throw Error("recipient epoch");
}
const kinds=["transport_receipt","start_effect","reconcile_applied","reconcile_not_applied","retry","transfer","ack","timeout"];
function* actions(s){
  yield {kind:"offer"};
  const t=ticket(s);
  const tickets=[t,{...t,origin:"other"}, {...t,target:s.target==="root"?"parent":"root"},
    {...t,epoch:s.epoch===1?2:1}, {...t,attempt:Math.max(0,s.attempt-1)}, {...t,attempt:s.attempt+1}];
  for(const kind of kinds)for(const auth of [false,true])for(const fenced of [false,true])for(const ticket of tickets)yield {kind,auth,fenced,ticket};
}
function audit(mutant=""){
  const q=[initial()],seen=new Set([JSON.stringify(q[0])]);
  let edges=0,denied=0;
  for(let i=0;i<q.length;i++){
    const s=q[i];invariant(s);
    for(const a of actions(s)){
      const n=step(s,a,mutant);edges++;invariant(n);
      if(n===s)denied++;
      if(a.kind!=="offer"&&(!a.auth||!matches(s,a.ticket))&&n!==s)throw Error("wrong authority changed state");
      if(["retry","transfer","reconcile_not_applied"].includes(a.kind)&&a.fenced!==true&&n!==s)throw Error("missing fencing evidence");
      if(a.kind==="reconcile_not_applied"&&n!==s&&(n.phase!=="pending"||n.attempt!==0))throw Error("reused effect attempt");
      if((a.kind==="timeout"||a.kind==="transport_receipt")&&n!==s)throw Error("transport result changed settlement");
      if(s.phase==="uncertain"&&["retry","transfer","offer","ack"].includes(a.kind)&&n!==s)throw Error("uncertain effect replay/settlement");
      if(s.phase==="settled"&&n!==s)throw Error("settled receipt reopened");
      if(n.used<s.used||n.effects<s.effects)throw Error("nonmonotonic counter");
      const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);q.push(n)}
    }
  }
  // Explicit retry, transfer, stale ACK and counter-exhaustion scenario.
  let s=initial();const offer=()=>{s=step(s,{kind:"offer"})};
  const send=(kind,t=ticket(s),auth=true,fenced=true)=>{s=step(s,{kind,ticket:t,auth,fenced})};
  offer();const old=ticket(s);send("retry");offer();send("transfer");offer();
  const current=ticket(s);
  send("start_effect");send("timeout");send("retry");
  if(s.phase!=="uncertain"||s.held!==1)throw Error("lost uncertainty");
  send("reconcile_applied");send("ack",old);
  if(s.phase!=="committed")throw Error("stale ACK settled");
  send("ack",current);if(s.phase!=="settled"||s.effects!==1||s.held!==0)throw Error("valid ACK failed");
  s=initial();for(let i=0;i<LIMIT;i++){offer();send("retry")}
  offer();if(s.phase!=="pending"||s.used!==LIMIT||s.held!==1)throw Error("exhaustion lost escrow");
  // Late evidence for a reconciled-not-applied invocation cannot commit its replacement.
  s=initial();offer();const first=ticket(s);send("start_effect");
  send("reconcile_not_applied",first,true,false);
  if(s.phase!=="uncertain")throw Error("nonexecution needs fence");
  send("reconcile_not_applied",first);offer();const second=ticket(s);
  if(second.attempt===first.attempt)throw Error("attempt reused");
  send("start_effect");send("reconcile_applied",first);
  if(s.phase!=="uncertain"||s.effects!==0)throw Error("late first effect evidence committed replacement");
  send("reconcile_applied",second);send("ack",first);
  if(s.phase!=="committed")throw Error("stale first ACK");
  send("ack",second);if(s.phase!=="settled"||s.effects!==1)throw Error("replacement did not settle");
  return {states:q.length,edges,denied};
}
const result=audit();
let caught=0;for(const mutant of ["transport_ack","retry_uncertain","ignore_attempt","ack_before_commit","reuse_attempt","ignore_fence"]){
  let failed=false;try{audit(mutant)}catch{failed=true}
  if(!failed)throw Error("undetected mutant "+mutant);caught++;
}
console.log(JSON.stringify({...result,mutantsRejected:caught,scope:"HOST_REFERENCE_ONLY"}));
