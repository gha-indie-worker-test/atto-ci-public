// Abstract event-driven owner-lane wake protocol, including terminal callbacks
// which settle a read without a subsequent Published drive. Not a scheduler
// implementation, memory model, or fairness proof.
function explore(maxClaims,mutant="") {
  const initial={next:1,wait:0,retired:false,abandoned:false,physical:false,
    chunk:0,nextChunk:1,staged:0,terminal:"",wake:0,revoked:false,
    produced:0,delivered:0,discarded:0,receipts:[]};
  const key=JSON.stringify,clone=s=>JSON.parse(key(s));
  const ready=s=>s.staged!==0||s.terminal!=="";
  const eligible=s=>s.wait!==0&&s.retired&&!s.abandoned&&!s.revoked&&ready(s);
  const signal=s=>{if(eligible(s))s.wake=s.wait;};
  const release=s=>{s.wait=0;s.retired=false;s.abandoned=false;s.wake=0;};
  const inv=s=>{
    if(s.wake!==(eligible(s)?s.wait:0))return "lost or unauthorized wake";
    if(!s.wait&&(s.retired||s.abandoned))return "orphan flags";
    if(s.wait&&s.retired&&s.abandoned)return "abandoned slot not reclaimed";
    if(s.chunk!==0&&!s.physical)return "chunk without physical record";
    if(s.physical&&ready(s))return "settled record still physical";
    if(s.revoked&&(s.staged||s.wake||s.wait&&!s.abandoned))return "revoked authority";
    if(s.produced!==s.delivered+s.discarded+Number(s.staged!==0))return "record conservation";
    if(new Set(s.receipts.map(r=>r[0])).size!==s.receipts.length)return "duplicate receipt";
    return null;
  };
  const queue=[[initial,[]]],seen=new Set([key(initial)]);
  let transitions=0,staleChecks=0,failureBeforeRetire=0,failureAfterRetire=0,
    eofBeforeRetire=0,eofAfterRetire=0,lateRetire=0;
  for(let i=0;i<queue.length;i++){
    const [s,trace]=queue[i],edges=[];
    const add=(name,fn,token=0)=>{const t=clone(s);fn(t);edges.push({name,t,token});};
    if(!s.revoked&&!s.wait&&s.next<=maxClaims){
      if(ready(s))add("immediate",t=>{
        t.receipts.push([t.next++,t.staged?"record":t.terminal]);
        if(t.staged){t.delivered++;t.staged=0;}
      });
      else add("begin",t=>{t.wait=t.next++;});
    }
    if(s.wait&&!s.abandoned&&!s.revoked&&!s.physical&&!ready(s)&&s.produced<2)
      add("start",t=>{t.physical=true;t.chunk=t.nextChunk++;});
    if(s.chunk){
      if(!s.revoked){
        add("record callback then publication",t=>{t.chunk=0;t.physical=false;t.staged=1;t.produced++;signal(t);});
        add("failure callback without publication",t=>{
          t.chunk=0;t.physical=false;t.terminal="failure";
          if(mutant!=="omit-failure-wake")signal(t);
        });
        add("EOF callback then publication",t=>{t.chunk=0;t.physical=false;t.terminal="eof";signal(t);});
      }else add("late callback",t=>{t.chunk=0;t.physical=false;});
    }
    if(s.wait&&!s.retired)add("retire",t=>{
      t.retired=true;if(t.abandoned)release(t);
      else if(mutant!=="omit-retire-recheck")signal(t);
    });
    if(s.wait&&!s.abandoned)add("abandon",t=>{
      t.abandoned=true;t.wake=0;if(t.retired)release(t);
    });
    if(!s.revoked)add("revoke",t=>{
      t.revoked=true;if(t.staged)t.discarded++;t.staged=0;t.wake=0;
      if(t.wait){t.abandoned=true;if(t.retired)release(t);}
    });
    for(let token=1;token<s.next;token++){
      if(token!==s.wake)staleChecks++;
      if(!s.wake||token!==s.wake&&mutant!=="accept-stale-wake")continue;
      add("dispatch",t=>{
        t.receipts.push([token,t.staged?"record":t.terminal]);
        if(t.staged){t.delivered++;t.staged=0;}
        release(t);
      },token);
    }
    // Simulate an old transport callback as an explicit rejected action.
    // Rejection cannot mutate any state; the mutant accepts it instead.
    for(let token=1;token<s.nextChunk;token++)if(token!==s.chunk){
      staleChecks++;
      if(mutant==="accept-stale-callback"&&s.chunk&&!s.revoked)
        add("stale callback",t=>{t.chunk=0;t.physical=false;t.terminal="failure";signal(t);},token);
    }
    for(const {name,t,token} of edges){
      transitions++;
      let error=inv(t);
      if(name==="dispatch"&&token!==s.wake)error="stale wake accepted";
      if(name==="stale callback")error="stale transport accepted";
      if(name==="failure callback without publication"&&s.wait&&!s.abandoned){
        if(s.retired)failureAfterRetire++;else failureBeforeRetire++;
      }
      if(name==="EOF callback then publication"&&s.wait&&!s.abandoned){
        if(s.retired)eofAfterRetire++;else eofBeforeRetire++;
      }
      if(name==="late callback")lateRetire++;
      if(error)return {error,trace:[...trace,name]};
      const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,name]]);}
    }
  }
  return {states:seen.size,transitions,staleChecks,failureBeforeRetire,failureAfterRetire,eofBeforeRetire,eofAfterRetire,lateRetire};
}
const profiles=[2,3,4].map(n=>({claims:n,...explore(n)}));
for(const p of profiles)if(p.error||!p.failureBeforeRetire||!p.failureAfterRetire||!p.eofBeforeRetire||!p.eofAfterRetire||!p.lateRetire)throw Error(JSON.stringify(p));
const controls=["omit-failure-wake","omit-retire-recheck","accept-stale-wake","accept-stale-callback"].map(mutant=>({mutant,...explore(4,mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected mutant "+c.mutant);
console.log(JSON.stringify({profiles,controls},null,2));
