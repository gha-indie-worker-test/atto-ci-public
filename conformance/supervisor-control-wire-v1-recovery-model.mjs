// Finite two-party recovery refinement; no network, cryptography, disk, or guest execution.
// One notice, two session epochs, <=2 attempts; abstract trusted commit/fence operations.
const initial=()=>({source:"pending",receiver:"empty",epoch:1,live:true,fenced:false,
  attempt:0,issued:0,attemptEpoch:0,recipient:"parent",attemptRecipient:"none",commits:0,
  held:1,journal:false});
const origin="tenant/runtime/child#1/event#1";
const key=s=>({origin,attempt:s.attempt,epoch:s.attemptEpoch,recipient:s.attemptRecipient});
const eq=(s,k)=>k.origin===origin&&s.attempt!==0&&k.attempt===s.attempt&&
  k.epoch===s.attemptEpoch&&k.recipient===s.attemptRecipient;
const current=(s,a)=>a.auth&&a.session===s.epoch&&a.principal===s.recipient&&s.live;
const attemptLive=s=>s.live&&s.epoch===s.attemptEpoch&&s.recipient===s.attemptRecipient;
function step(s,a,mutant=""){
  const exact=eq(s,a.key||{}), auth=current(s,a);
  switch(a.kind){
    case "offer":
      if(!s.live||s.source!=="pending"||s.issued===2)return s;
      return {...s,source:"outstanding",receiver:"empty",attempt:s.issued+1,issued:s.issued+1,
        attemptEpoch:s.epoch,attemptRecipient:s.recipient};
    case "receive":
      if(!auth||!exact||!attemptLive(s)||s.source!=="outstanding"||s.receiver!=="empty")return s;
      return {...s,receiver:"ready"};
    case "start":
      if(!exact||(!auth&&mutant!=="start_revoked")||(!attemptLive(s)&&mutant!=="start_revoked")||
        s.fenced||s.source!=="outstanding"||s.receiver!=="ready")return s;
      return {...s,receiver:"running"};
    // Local receiver completion may happen after network revocation; revocation is not quiescence.
    case "commit":
      if(!a.local||!exact||s.receiver!=="running")return s;
      return {...s,receiver:"committed",commits:s.commits+1,journal:true};
    case "abort":
      if(!a.local||!exact||s.receiver!=="running")return s;
      return {...s,receiver:"aborted"}; // authoritative nonapplication, not arbitrary exception
    case "revoke":
      if(!a.local||!s.live||s.epoch!==1||s.source==="settled")return s;
      return {...s,live:false};
    case "fence":
      if(!a.local||s.live||s.fenced||s.source==="settled"||
         (s.receiver==="running"&&mutant!=="fence_running"))return s;
      return {...s,fenced:true};
    case "reconnect_parent":
    case "reconnect_root":
      if(!a.local||s.live||!s.fenced||s.epoch!==1||s.source==="settled")return s;
      return {...s,epoch:2,live:true,recipient:a.kind==="reconnect_root"?"root":"parent"};
    case "retry":
      if(!auth||!exact||s.source!=="outstanding"||!s.fenced||s.epoch===s.attemptEpoch||
         (s.receiver==="committed"&&mutant!=="retry_committed")||s.receiver==="running")return s;
      return {...s,source:"pending",receiver:"empty",attempt:0,attemptEpoch:0,
        attemptRecipient:"none",fenced:false,journal:false};
    case "ack":
      if((!auth&&mutant!=="ack_revoked")||!exact||(!attemptLive(s)&&mutant!=="ack_revoked")||
         s.source!=="outstanding"||!s.journal||s.receiver!=="committed")return s;
      return {...s,source:"settled",held:0};
    case "recover":
      // Fresh channel and separate authorized query of the original committed receipt.
      // No new delivery/effect attempt. Original key is immutable even after recipient changes.
      if(!auth||(!exact&&mutant!=="recover_wrong_key")||s.source!=="outstanding"||
         !s.fenced||s.epoch===s.attemptEpoch||!a.grant||
         ((!s.journal||s.receiver!=="committed")&&mutant!=="recover_without_commit"))return s;
      return {...s,source:"settled",held:0};
    case "forget":
      // Abstract trustworthy source-settlement confirmation, never just ACK transmission.
      if(!a.local||!exact||!s.journal||
         (s.source!=="settled"&&mutant!=="forget_early"))return s;
      return {...s,journal:false};
    case "timeout": case "transport_receipt": return s;
    default:throw Error("action");
  }
}
function invariant(s){
  if(s.issued>2||s.commits>1||s.held!==(s.source==="settled"?0:1))throw Error("credit or duplicate effect");
  if(s.source==="settled"&&s.commits!==1)throw Error("settlement without commit");
  if(s.fenced&&s.receiver==="running")throw Error("false physical fence");
  if(s.source==="outstanding"&&s.commits===1&&(!s.journal||s.receiver!=="committed"))
    throw Error("lost committed receipt");
  if(s.source==="pending"&&(s.attempt!==0||s.commits!==0))throw Error("pending stale attempt");
  if(s.attempt&&s.attempt!==s.issued)throw Error("attempt reuse");
  if(s.epoch===1&&s.recipient!=="parent")throw Error("routing");
}
function* actions(s){
  const k=key(s);
  yield {kind:"offer"};
  for(const kind of ["revoke","fence","reconnect_parent","reconnect_root"])
    for(const local of [false,true])yield {kind,local};
  const keys=[k,{...k,origin:"other"},{...k,attempt:k.attempt+1},
    {...k,epoch:k.epoch===1?2:1},{...k,recipient:k.recipient==="parent"?"root":"parent"}];
  for(const kind of ["commit","abort","forget"])for(const key of keys)for(const local of [false,true])yield {kind,key,local};
  for(const kind of ["receive","start","retry","ack","recover","timeout","transport_receipt"])
    for(const key of keys)for(const auth of [false,true])for(const session of [1,2])
      for(const principal of ["parent","root"])for(const grant of [false,true])
        yield {kind,key,auth,session,principal,grant};
}
function audit(mutant=""){
  const q=[initial()], seen=new Set([JSON.stringify(q[0])]);
  let edges=0,denied=0,recovered=0;
  for(let i=0;i<q.length;i++){
    const s=q[i];invariant(s);
    for(const a of actions(s)){
      const n=step(s,a,mutant);edges++;invariant(n);
      if(n===s)denied++;
      else{
        if(["receive","start","retry","ack","recover"].includes(a.kind)&&
           (!current(s,a)||!eq(s,a.key)))throw Error("wrong session or attempt");
        if(["commit","abort","forget","revoke","fence","reconnect_parent","reconnect_root"].includes(a.kind)&&!a.local)
          throw Error("untrusted local operation");
        if(a.kind==="recover"){if(!a.grant||n.commits!==s.commits||n.issued!==s.issued)throw Error("recovery effect");recovered++;}
        if(s.source==="settled"&&a.kind!=="forget")throw Error("reopened settlement");
        if(s.commits>n.commits||s.issued>n.issued)throw Error("counter rollback");
      }
      const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push(n)}
    }
  }
  // Lost ACK, revoke during active callback, no retry, commit, recover via root.
  let s=initial();
  const local=kind=>{s=step(s,{kind,local:true,key:key(s)},mutant)};
  const send=(kind,k=key(s),session=s.epoch,principal=s.recipient,grant=true)=>{
    s=step(s,{kind,key:k,session,principal,auth:true,grant},mutant);
  };
  local("offer");send("receive");send("start");const old=key(s);
  local("revoke");local("fence");if(s.fenced)throw Error("running fenced");
  local("commit");send("ack",old,1,"parent");if(s.source==="settled")throw Error("revoked ACK");
  local("fence");local("reconnect_root");send("retry");if(s.receiver!=="committed")throw Error("lost receipt");
  send("recover",old,2,"root",false);if(s.source==="settled")throw Error("missing recovery grant");
  send("recover",old,2,"root");if(s.source!=="settled"||s.commits!==1||s.issued!==1)throw Error("lost ACK recovery");
  local("forget");if(s.journal)throw Error("confirmed cleanup");
  // Revocation before start prevents late execution; after a real fence a fresh attempt can run.
  s=initial();local("offer");send("receive");const first=key(s);local("revoke");
  send("start",first,1,"parent");if(s.receiver==="running")throw Error("revoked start");
  local("fence");local("reconnect_parent");send("retry");local("offer");
  send("receive",first,2,"parent");if(s.receiver!=="empty")throw Error("stale delivery");
  send("receive");send("start");local("commit");send("ack");
  if(s.source!=="settled"||s.issued!==2||s.commits!==1)throw Error("fresh attempt");
  if(!recovered)throw Error("vacuous recovery");
  return {states:q.length,edges,denied,recovered};
}
const result=audit();
const mutants=["start_revoked","fence_running","retry_committed","ack_revoked","recover_wrong_key","recover_without_commit","forget_early"];
let caught=0;for(const m of mutants){let failed=false;try{audit(m)}catch{failed=true}if(!failed)throw Error("undetected "+m);caught++;}
console.log(JSON.stringify({...result,mutantsRejected:caught,scope:"HOST_REFERENCE_ONLY"}));
