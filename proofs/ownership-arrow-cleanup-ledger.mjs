// Source-free transactional construction and cleanup reference model.
function verifyCleanup() {
  // Abstract ownership ledger: 0 old owner, 1..3 newly initialized fields.
  // A successful construction transfers the fields to the destination aggregate.
  // Failure/cancel may occur at any boundary; destruction is assumed nonthrowing.
  const old=1, full=14;
  const init={phase:"idle",dest:old,staged:0,created:old,retired:0,trace:[]};
  const key=s=>JSON.stringify(s);
  const actions=["begin","field","commit","fail","cancel","return","cleanup"];
  function step(s,a,mutant=""){
    const t={...s,trace:[...s.trace]};
    function retire(mask){
      for(let i=3;i>=0;i--) if(mask&(1<<i)){
        const b=1<<i;
        if(t.retired&b)throw Error("duplicate retirement");
        t.retired|=b;t.trace.push(i);
      }
    }
    if(a==="begin"&&s.phase==="idle"){
      t.phase="building";
      if(mutant==="early_retire"){retire(t.dest);t.dest=0}
    }else if(a==="field"&&s.phase==="building"&&s.staged!==full){
      const b=[2,4,8].find(x=>!(s.staged&x));
      t.created|=b;t.staged|=b;
      if(mutant==="partial_publish")t.dest|=b;
    }else if(a==="commit"&&s.phase==="building"&&s.staged===full){
      if(mutant!=="lost_old")retire(s.dest);
      t.dest=s.staged;t.staged=0;t.phase="committed";
    }else if(a==="fail"&&s.phase==="building"){
      if(mutant!=="lost_partial")retire(s.staged);
      t.staged=0;t.phase="failed";
    }else if((a==="cancel"||a==="return")&&["idle","building","committed","failed"].includes(s.phase)){
      if(a==="return"&&s.phase==="building")return null;
      if(mutant!=="lost_partial")retire(s.staged);
      retire(s.dest);t.staged=0;t.dest=0;t.phase="terminal";
    }else if(a==="cleanup"&&s.phase==="terminal"){
      if(mutant==="repeat_cleanup"&&s.retired)retire(s.retired);
    }else return null;
    return t;
  }
  function check(s,a,t){
    if((t.dest&t.staged)||(t.dest&t.retired)||(t.staged&t.retired))return "disjoint ownership";
    if((t.dest|t.staged|t.retired)!==t.created)return "resource conservation";
    if(new Set(t.trace).size!==t.trace.length)return "exactly once retirement";
    if(t.phase==="building"&&(t.dest!==old||t.retired!==0))return "no early publication or retirement";
    if(a==="fail"&&(t.dest!==s.dest||t.staged!==0))return "failed RHS preserves old destination";
    if(a==="commit"&&(t.dest!==full||t.staged!==0||!(t.retired&old)))return "atomic replacement";
    if(t.phase==="terminal"&&(t.dest||t.staged||t.retired!==t.created))return "terminal conservation";
    // New retirements in one action must release fields in reverse order.
    const delta=t.trace.slice(s.trace.length);
    if(delta.some((v,i)=>i>0&&v>=delta[i-1]))return "reverse cleanup order";
    if(a==="cleanup"&&key(t)!==key(s))return "terminal idempotence";
    return null;
  }
  function explore(mutant){
    const queue=[{s:init,path:[]}],seen=new Set([key(init)]),covered=new Set();
    let edges=0,rejects=0;
    for(let i=0;i<queue.length;i++){
      const {s,path}=queue[i];
      for(const a of actions){
        let t;try{t=step(s,a,mutant)}catch(e){return {error:e.message,path:[...path,a]}}
        if(!t){rejects++;continue}
        edges++;
        const error=check(s,a,t);
        if(error)return {error,path:[...path,a]};
        if(a==="fail")covered.add("failure-after-"+s.staged);
        if(a==="cancel"&&s.phase==="building")covered.add("cancel-after-"+s.staged);
        if(a==="commit")covered.add("commit");
        if(a==="cleanup")covered.add("terminal-reentry");
        const k=key(t);if(!seen.has(k)){seen.add(k);queue.push({s:t,path:[...path,a]})}
      }
    }
    return {states:seen.size,edges,rejects,coverage:[...covered].sort()};
  }
  const baseline=explore("");
  if(baseline.error||baseline.coverage.length!==10)throw Error(JSON.stringify(baseline));
  const mutants={};for(const m of ["early_retire","partial_publish","lost_old","lost_partial","repeat_cleanup"]){const x=explore(m);if(!x.error)throw Error("undetected "+m);mutants[m]=x}
  return {baseline,mutants,scope:"one destination, three sequential initialized fields, nonthrowing destructors, safe cooperative cancellation only; reference model not compiler proof"};
}
console.log(JSON.stringify(verifyCleanup(),null,2));
