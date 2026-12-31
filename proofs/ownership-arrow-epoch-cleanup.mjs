// Source-free bounded reference model. Run: node proofs/ownership-arrow-epoch-cleanup.mjs
function verifyEpochCleanup() {
  const init={epoch:0,active:0,dest:0,staged:-1,created:1,drops:[0,0,0],closed:false};
  const actions=[{kind:"begin"},{kind:"close"},...["commit","cancel"].flatMap(kind=>[1,2].map(ticket=>({kind,ticket})))];
  const key=s=>JSON.stringify(s);
  function step(s,a,m){
    const t={...s,drops:[...s.drops]};
    const retire=id=>{if(id>=0)t.drops[id]++};
    if(a.kind==="begin"){
      if(s.closed||s.active||s.epoch===2)return null;
      t.epoch++;t.active=t.epoch;t.staged=t.epoch;t.created|=1<<t.epoch;
      if(m==="early_publication"){retire(t.dest);t.dest=t.staged;t.staged=-1}
    }else if(a.kind==="close"){
      if(s.closed)return t;
      retire(t.dest);retire(t.staged);t.dest=-1;t.staged=-1;t.active=0;t.closed=true;
    }else{
      if(s.closed||!s.active||(s.active!==a.ticket&&m!=="stale_ticket"))return t;
      if(a.kind==="commit"){
        if(m!=="lost_old")retire(t.dest);
        t.dest=t.staged;
      }else{
        if(m!=="lost_cancel")retire(t.staged);
        if(m==="double_cancel")retire(t.staged);
      }
      t.active=0;t.staged=-1;
    }
    return t;
  }
  function check(s,a,t){
    if(a.kind==="begin"&&t.dest!==s.dest)return "early destination publication";
    if(["commit","cancel"].includes(a.kind)){
      const admitted=!s.closed&&s.active===a.ticket;
      if(!admitted&&key(s)!==key(t))return "stale or duplicate completion changed state";
      if(admitted&&a.kind==="cancel"&&t.dest!==s.dest)return "cancel changed destination";
      if(admitted&&a.kind==="commit"&&t.dest!==s.staged)return "commit lost staged owner";
    }
    for(let i=0;i<3;i++){
      const owners=Number(t.dest===i)+Number(t.staged===i);
      if(owners+t.drops[i]!==Number(Boolean(t.created&(1<<i)))||t.drops[i]>1)return "resource conservation/exactly-once retirement";
    }
    if(Boolean(t.active)!==(t.staged>=0)||(t.active&&t.active!==t.epoch))return "active ticket/staged ownership mismatch";
    if(t.closed&&(t.active||t.dest>=0||t.staged>=0))return "closed state retains owner";
    return null;
  }
  function explore(m){
    const q=[{s:init,path:[]}],seen=new Set([key(init)]),covered=new Set();
    let edges=0,rejects=0;
    for(let i=0;i<q.length;i++){
      const {s,path}=q[i];
      for(const a of actions){
        const t=step(s,a,m);
        if(!t){rejects++;continue}
        edges++;
        const error=check(s,a,t);
        if(error)return {error,trace:[...path,a]};
        if(a.kind==="close"&&s.active)covered.add("close-active");
        if(a.kind==="commit"&&s.active===a.ticket)covered.add("commit-wins");
        if(a.kind==="cancel"&&s.active===a.ticket)covered.add("cancel-wins");
        if(a.ticket===1&&s.active===2)covered.add("old-ticket-after-reuse");
        if(a.ticket&&s.epoch===a.ticket&&!s.active&&!s.closed)covered.add("duplicate-terminal-callback");
        if(a.ticket&&s.closed)covered.add("callback-after-close");
        if(!seen.has(key(t))){seen.add(key(t));q.push({s:t,path:[...path,a]})}
      }
    }
    return {states:seen.size,edges,rejects,coverage:[...covered].sort()};
  }
  const baseline=explore("");
  if(baseline.error||baseline.coverage.length!==6)throw Error(JSON.stringify(baseline));
  const mutants={};
  for(const m of ["early_publication","stale_ticket","lost_old","lost_cancel","double_cancel"]){
    const r=explore(m);if(!r.error)throw Error("undetected mutant "+m);mutants[m]=r;
  }
  return {baseline,mutants,scope:"two nonwrapping generations; serialized abstract linearization events, nonthrowing cleanup; not a concurrent implementation, memory-model or compiler proof"};
}
console.log(JSON.stringify(verifyEpochCleanup(),null,2));
