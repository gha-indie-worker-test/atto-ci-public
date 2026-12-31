// Bounded abstract held-read and level-triggered readiness protocol.
// Owner-lane atomic transitions; observation must not consume input.
// A wake identity is advisory: dispatch must revalidate the live reservation.
// Two record identities; terminal EOF/failure; no scheduler fairness proof.
function explore(limit, mutant="") {
  const init={next:1,wait:0,retired:false,abandoned:false,active:false,
    staged:0,terminal:"",revoked:false,produced:0,delivered:[],discarded:[],receipts:[]};
  const key=JSON.stringify, clone=s=>JSON.parse(key(s));
  const ready=s=>s.staged!==0||s.terminal!=="";
  const wake=s=>s.wait&&s.retired&&!s.abandoned&&!s.revoked&&ready(s)?s.wait:0;
  const clear=s=>{s.wait=0;s.retired=false;s.abandoned=false;};
  const invariant=s=>{
    if(!s.wait&&(s.retired||s.abandoned))return "orphan reservation flags";
    if(s.wait&&s.retired&&s.abandoned)return "unreleased retired abandoned reservation";
    if(s.active&&ready(s))return "settled physical record";
    if(s.revoked&&(s.staged||s.wait&&!s.abandoned))return "revoked authority";
    if(key([...s.delivered,...s.discarded,...(s.staged?[s.staged]:[])].sort())!==key([1,2].slice(0,s.produced)))return "record conservation";
    if(new Set(s.receipts.map(r=>r[0])).size!==s.receipts.length)return "duplicate dispatch";
    return null;
  };
  const queue=[[init,[]]],seen=new Set([key(init)]);
  let transitions=0,observations=0,stale=0,abandonReady=0,terminalReady=0;
  for(let i=0;i<queue.length;i++){
    const [s,trace]=queue[i],edges=[];
    const add=(name,fn,token=0)=>{const t=clone(s);fn(t);edges.push({name,t,token});};
    if(!s.revoked&&!s.wait&&s.next<=limit)add("reserve",t=>{t.wait=t.next++;});
    if(s.wait&&!s.abandoned&&!s.revoked&&!s.active&&!ready(s))
      add("start",t=>{t.active=true;});
    if(s.active){
      if(s.revoked)add("late callback",t=>{t.active=false;});
      else{
        if(s.produced<2)add("record",t=>{t.active=false;t.staged=++t.produced;});
        for(const terminal of ["eof","failure"])add(terminal,t=>{t.active=false;t.terminal=terminal;});
      }
    }
    if(s.wait&&!s.retired)add("retire",t=>{t.retired=true;if(t.abandoned)clear(t);});
    if(s.wait&&!s.abandoned)add("abandon",t=>{
      t.abandoned=true;if(mutant==="consume-on-abandon")t.staged=0;
      if(t.retired)clear(t);
    });
    if(!s.revoked)add("revoke",t=>{
      t.revoked=true;if(t.staged)t.discarded.push(t.staged);t.staged=0;
      if(t.wait){t.abandoned=true;if(t.retired)clear(t);}
    });
    // Readiness observation is a stutter even when the record is available.
    add("observe",t=>{if(mutant==="consume-on-observe"&&wake(t))t.staged=0;});
    for(let token=1;token<s.next;token++){
      if(token!==wake(s))stale++;
      const eligible=mutant==="dispatch-before-retire"?s.wait&&!s.abandoned&&!s.revoked&&ready(s):wake(s);
      if(!eligible||token!==s.wait&&mutant!=="accept-stale-token")continue;
      add("dispatch",t=>{
        t.receipts.push([token,t.staged||t.terminal]);if(t.staged)t.delivered.push(t.staged);
        t.staged=0;clear(t);
      },token);
    }
    for(const {name,t,token} of edges){
      transitions++;
      let error=invariant(t);
      if(name==="observe"){observations++;if(key(s)!==key(t))error="readiness observation consumed state";}
      if(name==="dispatch"&&token!==wake(s))error="unauthorized dispatch";
      if(name==="abandon"&&wake(s)){abandonReady++;if(s.staged!==t.staged)error="abandonment consumed record";}
      if(name==="observe"&&wake(s)&&s.terminal)terminalReady++;
      if(error)return {error,trace:[...trace,name]};
      const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,name]]);}
    }
  }
  return {states:seen.size,transitions,observations,stale,abandonReady,terminalReady};
}
const profiles=[2,3,4].map(limit=>({limit,...explore(limit)}));
for(const p of profiles)if(p.error||!p.observations||!p.stale||!p.abandonReady||!p.terminalReady)throw Error(JSON.stringify(p));
const controls=["consume-on-observe","consume-on-abandon","dispatch-before-retire","accept-stale-token"].map(mutant=>({mutant,...explore(4,mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected mutant "+c.mutant);
console.log(JSON.stringify({profiles,controls},null,2));
