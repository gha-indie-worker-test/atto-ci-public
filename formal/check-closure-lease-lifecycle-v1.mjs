// Bounded transition-system model, not production runtime refinement.
function verifyClosureLeases() {
  // Two actors, one reusable slot per actor, two generations (no wrap).
  // A token is immutable {actor,generation}; release is actor-authenticated.
  const init = { slots:[0,1].map(()=>({gen:0,live:false,retiring:false,lease:false,stopped:false})) };
  const modes=["correct","foreign","stale","early_free","wrap","duplicate"];
  function step(s,a,mode) {
    const t=s.slots[a.actor], token=a.token;
    const valid=token && (mode==="foreign" || token.actor===a.actor)
      && (mode==="stale" || token.gen===t.gen);
    const n=JSON.parse(JSON.stringify(s)), u=n.slots[a.actor];
    switch(a.kind) {
      case "allocate":
        if(t.live||t.stopped||t.retiring||(t.gen===2&&mode!=="wrap"))return null;
        u.gen=t.gen===2?1:t.gen+1;u.live=true;break;
      case "enter":
        if(!valid||!t.live||t.retiring||t.stopped||(t.lease&&mode!=="duplicate"))return null;
        u.lease=true;break;
      case "leave":
        if(!valid||!t.lease)return null;
        u.lease=false;break;
      case "retire":
        if(!valid||!t.live||t.retiring)return null;
        u.retiring=true;break;
      case "stop":
        if(t.stopped)return null;
        u.stopped=true;u.retiring=t.live;break;
      case "reclaim":
        if(!t.live||!t.retiring||(t.lease&&mode!=="early_free"))return null;
        u.live=false;u.retiring=false;break;
      default:throw Error("bad action");
    }
    return n;
  }
  const actions=[];
  for(const actor of [0,1]){
    for(const kind of ["allocate","stop","reclaim"])actions.push({actor,kind});
    for(const kind of ["enter","leave","retire"])
      for(const owner of [0,1])for(const gen of [0,1,2])
        actions.push({actor,kind,token:{actor:owner,gen}});
  }
  // Independently check pre/post obligations, not the implementation's guard.
  function violation(s,a,n) {
    const before=s.slots[a.actor],after=n.slots[a.actor];
    if(JSON.stringify(s.slots[1-a.actor])!==JSON.stringify(n.slots[1-a.actor]))return "other_slot";
    if(after.lease&&!after.live)return "lease_without_storage";
    if(after.gen<before.gen)return "generation_reused";
    if(before.stopped&&!after.stopped)return "stop_reversed";
    if(a.kind==="allocate"&&(before.live||before.stopped||after.gen!==before.gen+1))return "allocation";
    if(["enter","leave","retire"].includes(a.kind)&&
      (a.token.actor!==a.actor||a.token.gen!==before.gen))return "foreign_or_stale_authority";
    if(a.kind==="enter"&&(before.lease||before.stopped||before.retiring||!before.live))return "duplicate_or_late_admission";
    if(a.kind==="reclaim"&&before.lease)return "premature_reclaim";
    return null;
  }
  function explore(mode) {
    const seen=new Set([JSON.stringify(init)]), queue=[{s:init,trace:[]}];
    let attempts=0,admitted=0;
    for(let i=0;i<queue.length;i++){
      const {s,trace}=queue[i];
      for(const a of actions){
        attempts++;
        const n=step(s,a,mode);if(!n)continue;admitted++;
        const why=violation(s,a,n);
        if(why)return {states:seen.size,attempts,admitted,why,trace:[...trace,a]};
        const key=JSON.stringify(n);
        if(!seen.has(key)){seen.add(key);queue.push({s:n,trace:[...trace,a]});}
      }
    }
    return {states:seen.size,attempts,admitted};
  }
  const correct=explore("correct");
  if(correct.why)throw Error(JSON.stringify(correct));
  const mutants={};
  for(const mode of modes.slice(1)){
    const result=explore(mode);if(!result.why)throw Error("surviving mutant "+mode);
    mutants[mode]=result;
  }
  return {correct,mutants};
}
console.log(JSON.stringify(verifyClosureLeases()));
