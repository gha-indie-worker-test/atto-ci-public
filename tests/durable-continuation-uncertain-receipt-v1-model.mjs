// Candidate host-only finite safety model; not a runtime or liveness proof.
// Complements theatre durable outbox/timer models. No external I/O.
function verifyDurableContinuation() {
  // Finite abstraction: two ordered operations, two possible payloads,
  // three activation epochs, atomic local persistence, idempotent provider.
  const initial={epoch:1,active:true,step:0,phase:[0,0],effects:[0,0],binding:[-1,-1],receipt:[-1,-1],acked:false};
  // phase: 0 absent, 1 durable intent, 2 durable receipt, 3 committed checkpoint
  const modes=["lostIntent","duplicateEffect","wrongPayload","staleReceipt","earlyAdvance","lostCheckpoint","earlyAck","staleCheckpoint"];
  const put=(xs,i,v)=>xs.map((x,j)=>j===i?v:x);
  function edges(s,mode="normal"){
    const out=[];
    const add=(op,t,i=-1,epoch=s.epoch)=>out.push({op,t,i,epoch});
    if(s.active) add("crash",{...s,active:false,
      phase:mode==="lostIntent"?s.phase.map(x=>x===1?0:x):mode==="lostCheckpoint"?s.phase.map(x=>x===3?2:x):s.phase});
    else if(s.epoch<3) add("recover",{...s,active:true,epoch:s.epoch+1});
    for(let i=0;i<2;i++){
      const p=s.phase[i];
      if(s.active&&s.step===i&&p===0)
        add("intent",{...s,phase:put(s.phase,i,1)},i);
      // A delayed provider request can execute after the actor crashes.
      // The provider binds the stable operation identity to payload i.
      if(p>=1){
        if(s.effects[i]===0)
          add("provider",{...s,effects:put(s.effects,i,1),binding:put(s.binding,i,i)},i);
        else {
          add("retry",mode==="duplicateEffect"?{...s,effects:put(s.effects,i,2)}:s,i);
          add("conflict",mode==="wrongPayload"?{...s,binding:put(s.binding,i,1-i)}:s,i);
        }
      }
      for(let e=1;e<=s.epoch;e++){
        const authorized=s.active&&e===s.epoch;
        if(p===1&&s.effects[i]===1&&(authorized||mode==="staleReceipt"))
          add("receipt",{...s,phase:put(s.phase,i,2),receipt:put(s.receipt,i,s.binding[i])},i,e);
        if((p===2||(mode==="earlyAdvance"&&p===1))&&s.step===i&&(authorized||mode==="staleCheckpoint"))
          add("checkpoint",{...s,phase:put(s.phase,i,3),step:i+1},i,e);
      }
    }
    if(s.active&&!s.acked&&(s.step===2||mode==="earlyAck"))
      add("ack",{...s,acked:true});
    return out;
  }
  function valid(s,e){
    const t=e.t;
    if(t.step!==t.phase.filter(p=>p===3).length||t.phase[1]>0&&t.phase[0]!==3) return false;
    if(t.acked&&t.step!==2||s.acked&&!t.acked||t.step<s.step||t.epoch<s.epoch) return false;
    if(["intent","receipt","checkpoint","ack"].includes(e.op)&&(!s.active||e.epoch!==s.epoch))return false;
    for(let i=0;i<2;i++){
      if(t.phase[i]<s.phase[i]||t.effects[i]<s.effects[i]||t.effects[i]>1) return false;
      if(t.effects[i]===1&&(t.phase[i]<1||t.binding[i]!==i))return false;
      if(t.phase[i]>=2&&(t.effects[i]!==1||t.receipt[i]!==i))return false;
      if(s.binding[i]!==-1&&t.binding[i]!==s.binding[i])return false;
      if(s.receipt[i]!==-1&&t.receipt[i]!==s.receipt[i])return false;
    }
    return true;
  }
  const key=s=>JSON.stringify(s);
  const queue=[initial],seen=new Set([key(initial)]);
  const witnesses=Object.fromEntries(modes.map(m=>[m,0]));
  const coverage={uncertainCrash:0,recoveredUncertain:0,completed:0,lateProvider:0,conflict:0};
  let transitions=0;
  for(let n=0;n<queue.length;n++){
    const s=queue[n];
    if(s.acked) coverage.completed++;
    const uncertain=s.phase.some((p,i)=>p===1&&s.effects[i]===1);
    for(const e of edges(s)){
      if(!valid(s,e))throw Error("invariant "+JSON.stringify({s,e}));
      transitions++;
      if(e.op==="crash"&&uncertain) coverage.uncertainCrash++;
      if(e.op==="recover"&&uncertain) coverage.recoveredUncertain++;
      if(e.op==="provider"&&!s.active) coverage.lateProvider++;
      if(e.op==="conflict") coverage.conflict++;
      const k=key(e.t); if(!seen.has(k)){seen.add(k);queue.push(e.t);}
    }
    for(const m of modes)for(const e of edges(s,m))if(!valid(s,e))witnesses[m]++;
  }
  for(const [m,n] of Object.entries(witnesses))if(!n)throw Error("undetected mutation "+m);
  for(const [c,n] of Object.entries(coverage))if(!n)throw Error("missing coverage "+c);
  return {states:queue.length,transitions,coverage,mutationWitnesses:witnesses};
}
console.log(JSON.stringify(verifyDurableContinuation(), null, 2));

// Non-idempotent external provider: unknown outcome is not authorization to retry.
function verifyNonIdempotentRecovery(){
  // Abstract atomic authority: cancellation is definitive only after the provider fences the old request.
  // No provider, storage engine, network or guest execution is implied.
  const initial={epoch:1,active:true,attempt:0,phase:"intent",remote:["none","none"],effects:0,receipt:false,acked:false};
  const mutants=["blindRetry","lateAfterCancel","earlyAck","staleReconcile"];
  const put=(a,i,v)=>a.map((x,j)=>i===j?v:x);
  function edges(s,mut="none"){
    const out=[],add=(op,t,epoch=s.epoch)=>out.push({op,t,epoch});
    if(s.active)add("crash",{...s,active:false});
    else if(s.epoch<3)add("recover",{...s,active:true,epoch:s.epoch+1});
    if(s.active&&s.phase==="intent")add("issue",{...s,attempt:1,phase:"unknown",remote:put(s.remote,0,"pending")});
    for(let i=0;i<2;i++){
      if(s.remote[i]==="pending"||(mut==="lateAfterCancel"&&s.remote[i]==="cancelled"))add("effect",{...s,remote:put(s.remote,i,"applied"),effects:s.effects+1});
      if(s.remote[i]==="pending")add("definitiveCancel",{...s,remote:put(s.remote,i,"cancelled")});
    }
    const current=s.attempt-1;
    if(s.phase==="unknown"&&current>=0){
      for(let e=1;e<=s.epoch;e++){
        if(!(s.active&&e===s.epoch)&&mut!=="staleReconcile")continue;
        if(s.remote[current]==="applied")add("receipt",{...s,phase:"confirmed",receipt:true},e);
        if(s.attempt<2&&(s.remote[current]==="cancelled"||mut==="blindRetry"))add("retry",{...s,attempt:2,remote:put(s.remote,1,"pending")},e);
      }
    }
    if(s.active&&!s.acked&&(s.receipt||mut==="earlyAck"))add("ack",{...s,acked:true});
    return out;
  }
  function valid(s,e){
    const t=e.t;
    if(t.effects>1||t.effects<s.effects||t.attempt<s.attempt)return false;
    if(t.acked&&(!t.receipt||t.effects!==1))return false;
    if(t.receipt&&(t.effects!==1||t.phase!=="confirmed"))return false;
    if(s.receipt&&!t.receipt||s.acked&&!t.acked)return false;
    if(["issue","retry","receipt","ack"].includes(e.op)&&(!s.active||e.epoch!==s.epoch))return false;
    if(e.op==="retry"&&s.remote[s.attempt-1]!=="cancelled")return false;
    if(s.remote.some((x,i)=>x==="cancelled"&&t.remote[i]!=="cancelled"))return false;
    return true;
  }
  const q=[initial],seen=new Set([JSON.stringify(initial)]),witnesses=Object.fromEntries(mutants.map(m=>[m,0]));
  const coverage={lostResponseCrash:0,recovery:0,lateEffect:0,definitiveRetry:0,ack:0,unresolved:0};
  let transitions=0;
  for(let i=0;i<q.length;i++){
    const s=q[i];
    if(s.phase==="unknown"&&s.remote[s.attempt-1]==="pending")coverage.unresolved++;
    for(const e of edges(s)){
      if(!valid(s,e))throw Error(JSON.stringify({s,e}));
      transitions++;
      if(e.op==="crash"&&s.phase==="unknown"&&s.effects===1)coverage.lostResponseCrash++;
      if(e.op==="recover"&&s.phase==="unknown")coverage.recovery++;
      if(e.op==="effect"&&!s.active)coverage.lateEffect++;
      if(e.op==="retry")coverage.definitiveRetry++;
      if(e.op==="ack")coverage.ack++;
      const k=JSON.stringify(e.t);if(!seen.has(k)){seen.add(k);q.push(e.t);}
    }
    for(const m of mutants)for(const e of edges(s,m))if(!valid(s,e))witnesses[m]++;
  }
  if(Object.values(witnesses).some(n=>!n)||Object.values(coverage).some(n=>!n))throw Error("missing witness or coverage");
  return {states:q.length,transitions,coverage,witnesses};
}
console.log(JSON.stringify(verifyNonIdempotentRecovery(), null, 2));
