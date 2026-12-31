// Bounded host model; abstract atomic transitions, no runtime execution.
function lifecycle() {
  // One key, two concurrent callers, two generations, one queued message slot.
  // Client states: idle, waiting for start, physical ref, queued, running, done, rejected.
  const I=0,W=1,R=2,Q=3,X=4,D=5,F=6;
  const initial={phase:"EMPTY",gen:0,clients:[[I,0],[I,0]],starts:0};
  const key=s=>JSON.stringify(s);
  const set=(s,i,state,gen=s.gen)=>({...s,clients:s.clients.map((c,j)=>i===j?[state,gen]:c)});
  const phase=(s,p)=>({...s,phase:p});
  function successors(s) {
    const out=[];
    const emit=(event,t)=>out.push([event,t]);
    for(let i=0;i<2;i++){
      const [c,g]=s.clients[i];
      if(c===I){
        if(s.phase==="EMPTY"&&s.gen<2) emit("reserve",{...set(s,i,W,s.gen+1),phase:"STARTING",gen:s.gen+1,starts:s.starts+1});
        if(s.phase==="STARTING") emit("join",set(s,i,W));
        if(s.phase==="ACTIVE") emit("resolve",set(s,i,R));
      }
      if(c===W) emit("cancel_wait",set(s,i,F,g));
      if(c===R){
        if(s.phase==="ACTIVE"&&g===s.gen&&!s.clients.some(([p])=>p===Q)) emit("admit",set(s,i,Q,g));
        if(s.phase!=="ACTIVE"||g!==s.gen) emit("reject_stale_or_sealed",set(s,i,F,g));
      }
      if(c===Q){
        if((s.phase==="ACTIVE"||s.phase==="DRAINING")&&g===s.gen&&!s.clients.some(([p])=>p===X)) emit("dispatch",set(s,i,X,g));
        emit("cancel_queue",set(s,i,F,g));
      }
      if(c===X) emit("complete",set(s,i,D,g));
      if(c===D||c===F) emit("reuse_caller",set(s,i,I,0));
    }
    if(s.phase==="STARTING"){
      emit("ready",{...phase(s,"ACTIVE"),clients:s.clients.map(([c,g])=>c===W?[R,g]:[c,g])});
      emit("abort",{...phase(s,"DRAINING"),clients:s.clients.map(([c,g])=>c===W?[F,g]:[c,g])});
    }
    if(s.phase==="ACTIVE")emit("seal",phase(s,"DRAINING"));
    if(s.phase==="DRAINING"&&!s.clients.some(([c])=>c===W||c===Q||c===X))emit("retire",phase(s,"EMPTY"));
    return out;
  }
  const counts={states:0,transitions:0,staleProbes:0,queueFullProbes:0,retirementBlocked:0,coalesced:0,exhausted:0};
  const mutants={duplicateStart:0,staleAdmission:0,overbook:0,retireEarly:0,earlyDispatch:0,reentrantDispatch:0,wrap:0};
  const seen=new Set([key(initial)]), queue=[initial];
  const assert=(p,m)=>{if(!p)throw Error(m)};
  for(let i=0;i<queue.length;i++){
    const s=queue[i];counts.states++;
    const n=c=>s.clients.filter(([p])=>p===c).length;
    assert(s.gen===s.starts&&s.gen<=2,"generation/start conservation");
    assert(n(Q)<=1&&n(X)<=1,"mailbox or turn exceeded capacity");
    assert(!n(W)||s.phase==="STARTING","waiter outside startup");
    assert(!n(Q)&&!n(X)||["ACTIVE","DRAINING"].includes(s.phase),"work outside active/draining");
    for(const [c,g] of s.clients) if([W,Q,X].includes(c))assert(g===s.gen,"work generation mismatch");
    if(s.phase==="STARTING"&&n(W)){mutants.earlyDispatch++; if(n(W)===2){counts.coalesced++;mutants.duplicateStart++;}}
    if(s.phase==="DRAINING"&&(n(Q)||n(X))){counts.retirementBlocked++;mutants.retireEarly++;}
    if(s.phase==="EMPTY"&&s.gen===2&&n(I)){counts.exhausted++;mutants.wrap++;}
    if(n(Q)&&n(X))mutants.reentrantDispatch++;
    for(const [c,g] of s.clients)if(c===R&&s.phase==="ACTIVE"){
      if(g!==s.gen){counts.staleProbes++;mutants.staleAdmission++;}
      if(g===s.gen&&n(Q)){counts.queueFullProbes++;mutants.overbook++;}
    }
    for(const [e,t] of successors(s)){
      counts.transitions++;
      assert(t.gen>=s.gen,"generation rollback");
      if(e==="reserve") assert(s.phase==="EMPTY"&&t.gen===s.gen+1,"duplicate activation");
      else assert(t.gen===s.gen&&t.starts===s.starts,"unexpected activation");
      if(e==="admit")assert(s.phase==="ACTIVE"&&n(Q)===0,"invalid admission");
      if(e==="dispatch")assert(n(X)===0&&n(Q)===1,"reentrant turn");
      if(e==="retire")assert(n(Q)===0&&n(X)===0&&n(W)===0,"premature retirement");
      const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
    }
  }
  for(const [name,n] of Object.entries(mutants))assert(n>0,"missing scenario "+name);
  return {counts,witnessScenarios:mutants};
}
console.log(JSON.stringify(lifecycle(), null, 2));
