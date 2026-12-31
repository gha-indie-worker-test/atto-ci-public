// Independent finite-state reference model. No compiler, SQLite, or distributed runtime evidence.
// Enumerates all reachable states of the declared finite domain to a fixed point.
function runEventJournalModel() {
  const initial = {epoch:1, log:[], receipts:{}, outbox:[], live:0};
  const clone = s=>JSON.parse(JSON.stringify(s));
  const key = s=>JSON.stringify(s);
  const ids = ["a","b"];
  const actions = [{kind:"rotate"},{kind:"recover"}];
  for(const epoch of [1,2,3]) for(const revision of [0,1,2,3])
    for(const id of ids) for(const delta of [-1,1,2])
      for(const outcome of ["rollback","commit","lostReply"])
        actions.push({kind:"append",epoch,revision,id,delta,outcome});
  function step(s,a,mutant) {
    const t=clone(s);
    if(a.kind==="rotate"){
      if(t.epoch<3)t.epoch++;
      return {state:t,status:"ROTATED"};
    }
    if(a.kind==="recover"){
      t.live=t.log.reduce((sum,e)=>sum+e.delta,0);
      return {state:t,status:"RECOVERED"};
    }
    if(a.epoch!==s.epoch&&mutant!=="noFence")return {state:t,status:"STALE"};
    const receipt=s.receipts[a.id];
    if(receipt){
      if(receipt.delta!==a.delta&&mutant!=="noPayloadBinding")return {state:t,status:"CONFLICT"};
      return {state:t,status:"DUPLICATE",receipt};
    }
    if(a.revision!==s.log.length&&mutant!=="noCAS")return {state:t,status:"REVISION"};
    if(a.outcome==="rollback"&&mutant!=="partialRollback")return {state:t,status:"NOT_COMMITTED"};
    const e={id:a.id,delta:a.delta,seq:s.log.length+1,epoch:a.epoch};
    t.log.push(e);
    t.live+=a.delta;
    if(mutant!=="noReceipt")t.receipts[a.id]={delta:a.delta,seq:e.seq};
    if(mutant!=="noOutbox")t.outbox.push(a.id);
    return {state:t,status:a.outcome==="lostReply"?"UNKNOWN":a.outcome==="rollback"?"NOT_COMMITTED":"COMMITTED"};
  }
  function violation(s,a,r){
    const t=r.state;
    if(t.epoch<s.epoch||t.epoch>3)return "epoch monotonic";
    if(t.log.length>ids.length)return "bounded unique operations";
    if(new Set(t.log.map(e=>e.id)).size!==t.log.length)return "duplicate domain event";
    if(t.log.some((e,i)=>e.seq!==i+1))return "noncontiguous log";
    if(t.log.slice(0,s.log.length).some((e,i)=>key(e)!==key(s.log[i])))return "rewritten prefix";
    if(t.live!==t.log.reduce((v,e)=>v+e.delta,0))return "replay mismatch";
    if(Object.keys(t.receipts).length!==t.log.length||t.log.some(e=>!t.receipts[e.id]||t.receipts[e.id].delta!==e.delta||t.receipts[e.id].seq!==e.seq))return "non-atomic receipt";
    if(key(t.outbox)!==key(t.log.map(e=>e.id)))return "non-atomic outbox";
    if(a.kind!=="append")return null;
    const unchanged=key(s)===key(t);
    if(a.epoch!==s.epoch&&(r.status!=="STALE"||!unchanged))return "stale epoch accepted";
    if(a.epoch!==s.epoch)return null;
    const prior=s.receipts[a.id];
    if(prior){
      if(!unchanged)return "retry mutated state";
      if(prior.delta!==a.delta&&r.status!=="CONFLICT")return "payload mismatch accepted";
      if(prior.delta===a.delta&&(r.status!=="DUPLICATE"||key(r.receipt)!==key(prior)))return "lost original receipt";
      return null;
    }
    if(a.revision!==s.log.length&&(r.status!=="REVISION"||!unchanged))return "revision mismatch accepted";
    if(a.revision!==s.log.length)return null;
    if(a.outcome==="rollback"&&(r.status!=="NOT_COMMITTED"||!unchanged))return "rollback mutated state";
    if(a.outcome==="rollback")return null;
    if(t.log.length!==s.log.length+1||r.status!==(a.outcome==="lostReply"?"UNKNOWN":"COMMITTED"))return "commit/ack boundary";
    return null;
  }
  function explore(mutant){
    const queue=[{state:initial,trace:[]}];
    const seen=new Set([key(initial)]);
    let transitions=0;
    for(let i=0;i<queue.length;i++){
      const {state,trace}=queue[i];
      for(const a of actions){
        const r=step(state,a,mutant);transitions++;
        const bad=violation(state,a,r);
        if(bad)return {violation:bad,trace:[...trace,a],transitions,states:seen.size};
        const k=key(r.state);
        if(!seen.has(k)){seen.add(k);queue.push({state:r.state,trace:[...trace,a]});}
      }
    }
    return {states:seen.size,transitions,violation:null};
  }
  const correct=explore(null);
  if(correct.violation)throw Error(JSON.stringify(correct));
  const mutants={};
  for(const name of ["noFence","noCAS","noReceipt","noOutbox","partialRollback","noPayloadBinding"]){
    const witness=explore(name);
    if(!witness.violation)throw Error("surviving mutant: "+name);
    mutants[name]=witness;
  }
  return {status:"PASS",bounds:{epochs:3,operationIds:2,deltas:3,atomicEventsPerAppend:1,revisionInputs:4},actions:actions.length,correct,mutants};
}
console.log(JSON.stringify(runEventJournalModel(), null, 2));
