// Bounded single-slot continuation gate model. Serialized owner lane, two
// valid record identities; no EOF, scheduler fairness, or memory model proof.
function explore(limit, mutant="") {
  const initial={next:1,wait:0,retired:false,abandoned:false,physical:false,
    staged:0,source:0,delivered:[],discarded:[],receipts:[],revoked:false};
  const key=JSON.stringify, clone=s=>JSON.parse(key(s));
  const invariant=s=>{
    if(!s.wait&&(s.retired||s.abandoned))return "orphan wait flags";
    if(s.revoked&&(s.staged||s.wait&&!s.abandoned))return "revoked authority";
    if(s.wait&&s.retired&&s.abandoned)return "unreclaimed abandoned slot";
    if(s.physical&&s.staged)return "overlapping record tickets";
    if(key([...s.delivered,...s.discarded,...(s.staged?[s.staged]:[])].sort())!==key([1,2].slice(0,s.source)))return "record conservation";
    if(new Set(s.receipts).size!==s.receipts.length)return "duplicate dispatch";
    return null;
  };
  const queue=[[initial,[]]],seen=new Set([key(initial)]);
  let transitions=0,stale=0,completionBeforeRetirement=0,retirementBeforeCompletion=0,abandonedLate=0;
  for(let i=0;i<queue.length;i++){
    const [s,trace]=queue[i],edges=[];
    const add=(name,fn,token=0)=>{const t=clone(s);fn(t);edges.push({name,t,token});};
    const release=t=>{t.wait=0;t.retired=false;t.abandoned=false;};
    if(!s.revoked&&!s.wait&&s.next<=limit){
      if(s.staged)add("immediate",t=>{t.next++;t.delivered.push(t.staged);t.staged=0;});
      else add("begin",t=>{t.wait=t.next++;});
    }
    if(s.wait&&!s.abandoned&&!s.physical&&!s.staged&&s.source<2&&!s.revoked)
      add("start",t=>{t.physical=true;});
    if(s.physical)add("complete",t=>{t.physical=false;if(!t.revoked)t.staged=++t.source;});
    if(s.wait&&!s.retired)add("retire",t=>{t.retired=true;if(t.abandoned)release(t);});
    if(s.wait&&!s.abandoned)add("abandon",t=>{
      t.abandoned=true;
      if(mutant==="drop-on-abandon")t.staged=0;
      if(t.retired||mutant==="free-before-retire")release(t);
    });
    if(!s.revoked)add("revoke",t=>{
      t.revoked=true;if(t.staged)t.discarded.push(t.staged);t.staged=0;
      if(t.wait){t.abandoned=true;if(t.retired)release(t);}
    });
    for(let token=1;token<s.next;token++){
      if(token!==s.wait)stale++;
      if(!s.wait||s.abandoned||!s.staged||(!s.retired&&mutant!=="early-dispatch"))continue;
      if(token!==s.wait&&mutant!=="stale-dispatch")continue;
      add("dispatch",t=>{t.receipts.push(token);t.delivered.push(t.staged);t.staged=0;release(t);},token);
    }
    for(const {name,t,token} of edges){
      transitions++;
      let error=invariant(t);
      if(name==="dispatch"&&(!s.retired||token!==s.wait||s.abandoned))error="unauthorized carrier dispatch";
      if((name==="abandon"||name==="revoke")&&s.wait&&!s.retired&&!t.wait)error="reservation freed before carrier retirement";
      if((name==="abandon"||name==="revoke")&&s.physical&&!t.physical)error="early transport retirement";
      if(name==="complete"&&s.wait&&!s.retired&&!s.abandoned)completionBeforeRetirement++;
      if(name==="complete"&&s.wait&&s.retired&&!s.abandoned)retirementBeforeCompletion++;
      if(name==="complete"&&(!s.wait||s.abandoned))abandonedLate++;
      if(error)return {error,trace:[...trace,name]};
      const k=key(t);if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,name]]);}
    }
  }
  return {states:seen.size,transitions,stale,completionBeforeRetirement,retirementBeforeCompletion,abandonedLate};
}
const profiles=[2,3,4].map(limit=>({limit,...explore(limit)}));
for(const p of profiles)if(p.error||!p.stale||!p.completionBeforeRetirement||!p.retirementBeforeCompletion||!p.abandonedLate)throw Error(JSON.stringify(p));
const controls=["early-dispatch","free-before-retire","stale-dispatch","drop-on-abandon"].map(mutant=>({mutant,...explore(4,mutant)}));
for(const c of controls)if(!c.error)throw Error("undetected mutant "+c.mutant);
console.log(JSON.stringify({profiles,controls,guestExecutions:0},null,2));
