// Reference-only finite transition system for native wait retirement.
// Two independent slots, two nonwrapping generations per slot. The logical
// result and physical registration are separate. No real threads or timers,
// no weak-memory or liveness theorem, no backend execution claim.
function explore(mutant = "none") {
  const limit = 2, slots = 2;
  const start = Array.from({length:slots},()=>[]);
  const key = s => JSON.stringify(s);
  const live = r => r && r.phase !== "retired";
  const actions = [];
  for(let slot=0;slot<slots;slot++){
    for(const kind of ["wait","mismatch","zero"]) actions.push({kind,slot});
    for(let generation=1;generation<=limit;generation++)
      for(const kind of ["cancel","deliver"]) actions.push({kind,slot,generation});
  }
  actions.push({kind:"notify_all"});
  function step(s,a){
    const n=s.map(records=>records.map(r=>({...r})));
    if(a.kind==="notify_all"){
      for(const records of n)for(const r of records)
        if(r.phase==="pending")r.phase="signalled";
      return n;
    }
    const records=n[a.slot], latest=records.at(-1);
    if(["wait","mismatch","zero"].includes(a.kind)){
      if(live(latest)||records.length>=limit)return n;
      records.push({generation:mutant==="reuse-generation"?1:records.length+1,
        phase:a.kind==="wait"?"pending":"retired",
        result:a.kind==="wait"?null:a.kind==="mismatch"?"mismatch":"timeout"});
      return n;
    }
    const r=mutant==="accept-stale"?latest:records[a.generation-1];
    if(!live(r))return n;
    if(a.kind==="cancel"&&r.result===null){
      r.result="cancelled";
      if(mutant==="cancel-frees-native")r.phase="retired";
    }
    if(a.kind==="deliver"&&r.phase==="signalled"){
      if(r.result===null||mutant==="overwrite-cancel")r.result="notified";
      r.phase="retired";
    }
    return n;
  }
  function invariant(s,a,n){
    for(let i=0;i<slots;i++){
      const before=s[i],after=n[i];
      if(after.length>limit||after.length<before.length||
        after.filter(live).length>1||
        after.some((r,j)=>r.generation!==j+1||
          (live(r)&&j!==after.length-1)||
          (r.phase==="retired"&&r.result===null)))
        return "bounded unique physical registration and generation";
      for(let j=0;j<before.length;j++){
        const b=before[j],r=after[j],target=a.slot===i&&a.generation===b.generation;
        if(b.result!==null&&r.result!==b.result)return "stable logical result";
        if(b.phase==="retired"&&key(b)!==key(r))return "terminal receipt changed";
        if(live(b)&&!live(r)&&!(a.kind==="deliver"&&target&&b.phase==="signalled"))
          return "physical retirement without matching native acknowledgement";
        if(a.kind!=="notify_all"&&!target&&key(b)!==key(r))
          return "stale or cross-slot event changed a record";
        if(a.kind==="notify_all"&&b.result!==r.result)
          return "notification prematurely settled logical result";
      }
      if(after.length!==before.length){
        if(a.slot!==i||!["wait","mismatch","zero"].includes(a.kind)||
          live(before.at(-1))||after.length!==before.length+1)
          return "admission before physical retirement";
      }
    }
    return null;
  }
  const queue=[{s:start,trace:[]}],seen=new Set([key(start)]);
  let transitions=0,stutters=0;
  for(let i=0;i<queue.length;i++){
    const {s,trace}=queue[i];
    for(const a of actions){
      const n=step(s,a);transitions++;
      const fault=invariant(s,a,n);
      if(fault)return {fault,trace:[...trace,a],states:queue.length,transitions};
      const k=key(n);if(k===key(s))stutters++;
      if(!seen.has(k)){seen.add(k);queue.push({s:n,trace:[...trace,a]});}
    }
  }
  return {states:queue.length,transitions,stutters};
}
const baseline=explore();
const mutations=["reuse-generation","accept-stale","cancel-frees-native","overwrite-cancel"];
const mutants=Object.fromEntries(mutations.map(m=>[m,explore(m)]));
if(baseline.fault||baseline.states!==1681||baseline.transitions!==25215||baseline.stutters!==21625||mutations.some(m=>!mutants[m].fault))throw Error("reference check failed");
console.log(JSON.stringify({baseline,mutants},null,2));
