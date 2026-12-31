// Bounded reference model; run with node. Not backend certification.
function verifyTaskPlacement() {
  // Single child, two possible callbacks, one cancellation request.
  // Atomic abstract actions; no claim of weak-memory or backend refinement.
  const init={phase:"queued",cancel:false,sealed:false,debt:0,admitted:0,settled:0,cleanup:0,result:"none",freed:false,work:0};
  function next(s,mutant) {
    const out=[]; const add=(op,p)=>out.push([op,{...s,...p}]);
    if(!s.cancel && !s.freed) add("cancel",{cancel:true,sealed:true});
    if(!s.sealed) add("seal",{sealed:true});
    if(s.phase==="queued") {
      if(!s.cancel) add("start",{phase:"running"});
      else add("cancel_queued",{phase:"exited",result:"cancel"});
    }
    if(s.phase==="running") {
      if(s.work<2 || mutant==="unbounded_poll") add("compute",{work:Math.min(3,s.work+1)});
      if(s.cancel) add("poll_cancel",{phase:"exited",result:"cancel",work:0});
      else {
        add("poll_continue",{work:0});
        add("suspend",{phase:"waiting",work:0});
        add("return",{phase:"exited",result:"success",work:0});
      }
      if(s.cancel && mutant==="success_after_cancel") add("bad_return",{phase:"exited",result:"success",work:0});
    }
    if(s.phase==="waiting") {
      if(s.cancel) add("wake_cancel",{phase:"exited",result:"cancel"});
      else add("wake",{phase:"running"});
    }
    if(["queued","running","waiting"].includes(s.phase) && !s.cancel && s.admitted<2)
      add("register",{debt:s.debt+1,admitted:s.admitted+1});
    if(s.debt>0) add("settle",{debt:s.debt-1,settled:s.settled+1});
    if(s.phase==="exited"&&s.cleanup===0) add("cleanup",{cleanup:1});
    if(s.sealed&&!s.freed&&s.phase==="exited"&&s.cleanup===1&&(s.debt===0||mutant==="early_free"))
      add("free",{freed:true});
    if(mutant==="double_cleanup"&&s.cleanup===1) add("bad_cleanup",{cleanup:2});
    return out;
  }
  function violation(a,op,b) {
    if(b.freed && (b.phase!=="exited" || b.cleanup!==1 || b.debt!==0)) return "early free";
    if(b.cleanup>1) return "double cleanup";
    if(b.debt!==b.admitted-b.settled) return "callback debt";
    if(a.result!=="none"&&b.result!==a.result) return "terminal changed";
    if(a.cancel&&a.result==="none"&&b.result==="success") return "success after observed cancellation";
    if(b.work>2) return "unbounded work between polls";
    return null;
  }
  function explore(mutant) {
    const key=s=>JSON.stringify(s), seen=new Set([key(init)]), q=[init]; let edges=0;
    for(let i=0;i<q.length;i++) for(const [op,b] of next(q[i],mutant)) {
      edges++; const bad=violation(q[i],op,b); if(bad)return {bad,op,states:seen.size,edges};
      const k=key(b); if(!seen.has(k)){seen.add(k);q.push(b);}
    }
    if(!q.some(s=>s.freed&&s.result==="success")||!q.some(s=>s.freed&&s.result==="cancel"))throw Error("missing terminal witnesses");
    return {states:seen.size,edges};
  }
  const baseline=explore(null); if(baseline.bad)throw Error(baseline.bad);
  const mutants={};for(const m of ["early_free","double_cleanup","success_after_cancel","unbounded_poll"]){const x=explore(m);if(!x.bad)throw Error("mutant survived: "+m);mutants[m]=x.bad;}
  // Placement is independent of purity. Exhaustive truth table for a narrow
  // policy: inline stack only for nonescaping, nonsuspending, proved layout;
  // independent child storage only if exact physical lifetime is fenced.
  function selectPlacement({known,escape,suspend,independent,pinned,physicalFence}) {
    if(!known) return "conservative";
    if(!escape&&!suspend&&!independent) return "stack";
    if(independent&&pinned&&physicalFence&&!escape) return "scope_region";
    return "continuation_or_owned";
  }
  let cases=0;for(let mask=0;mask<128;mask++){
    const [pure,known,escape,suspend,independent,pinned,physicalFence]=Array.from({length:7},(_,i)=>Boolean(mask&(1<<i)));
    const facts={pure,known,escape,suspend,independent,pinned,physicalFence};
    const placement=selectPlacement(facts);
    if(placement==="stack"&&(!known||escape||suspend||independent))throw Error("unsafe stack");
    if(placement==="scope_region"&&(!known||!independent||!pinned||!physicalFence||escape))throw Error("unsafe region");
    if(!known&&placement!=="conservative")throw Error("unknown placement proof");
    if(placement!==selectPlacement({...facts,pure:!pure}))throw Error("purity changed placement");
    cases++;
  }
  return {baseline,mutants,placementCases:cases};
}
console.log(JSON.stringify(verifyTaskPlacement(), null, 2));
