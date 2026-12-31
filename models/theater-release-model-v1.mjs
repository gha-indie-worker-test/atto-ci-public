// Bounded abstract model, NOT an implementation proof. Run with node theater-release-model-v1.mjs.
// No network, time, consensus, concurrent mailbox, crash storage or liveness model.
function checkReleaseModel() {
  const initial={epoch:0,owner:0,candidate:0,restored:false,authority:true,schema:1,committed:false,writes:0};
  function edges(s,mutant) {
    const out=[]; const emit=(action,patch)=>out.push([action,{...s,...patch}]);
    if(s.authority) emit("lose_authority",{authority:false}); else emit("restore_authority",{authority:true});
    if(s.authority && s.owner===0 && s.candidate===0 && s.epoch<3)
      for(const n of [1,2]) emit("reserve_"+n,{epoch:s.epoch+1,candidate:n,restored:false});
    if(s.candidate && !s.restored) emit("restore_candidate",{restored:true});
    if(s.candidate) emit("abort_candidate",{candidate:0,restored:false});
    if(s.candidate && (s.restored||mutant==="publish_without_restore") && s.authority && s.owner===0)
      emit("publish",{owner:s.candidate,candidate:0,restored:false});
    if(s.owner) emit("fence_owner",{owner:0});
    if(s.owner && s.authority && s.schema===1) emit("migrate_schema",{schema:2});
    // A v1 binary cannot be re-admitted after irreversible schema v2.
    if(s.owner && s.authority && (s.schema===1||mutant==="unsafe_rollback"))
      emit("rollback_v1",{});
    for(const n of [1,2]) for(let g=1;g<=3;g++){
      const valid=s.authority && s.owner===n && s.epoch===g;
      if((valid || (mutant==="ignore_epoch"&&s.authority&&s.owner===n)) && (!s.committed||mutant==="duplicate_commit"))
        emit("commit_"+n+"_"+g,{committed:true,writes:s.writes+1});
    }
    return out;
  }
  function violation(s,a,t){
    if(a==="publish"&&(!s.restored||!s.authority||s.owner!==0)) return "unrestored or unauthorized publication";
    if(a==="rollback_v1"&&s.schema!==1) return "incompatible rollback";
    if(a.startsWith("commit_")){
      const [,n,g]=a.split("_").map(Number);
      if(!s.authority||s.owner!==n||s.epoch!==g) return "stale or unauthorized commit";
      if(s.committed||t.writes!==1) return "duplicate durable commit";
    }
    if(t.owner&&t.candidate) return "simultaneous publication and reservation";
    if(t.epoch<s.epoch) return "generation regression";
    return null;
  }
  function explore(mutant) {
    const key=s=>JSON.stringify(s);
    const seen=new Set([key(initial)]); const queue=[[initial,[]]]; let transitions=0;
    for(let i=0;i<queue.length;i++){
      const [s,trace]=queue[i];
      for(const [a,t] of edges(s,mutant)){
        transitions++;
        const why=violation(s,a,t);
        if(why) return {states:seen.size,transitions,violation:why,trace:[...trace,a]};
        if(!seen.has(key(t))){seen.add(key(t));queue.push([t,[...trace,a]]);}
      }
    }
    return {states:seen.size,transitions,violation:null};
  }
  const safe=explore(null);
  if(safe.violation) throw Error("safe model: "+JSON.stringify(safe));
  const mutants={};
  for(const m of ["publish_without_restore","ignore_epoch","duplicate_commit","unsafe_rollback"]){
    const r=explore(m); if(!r.violation) throw Error("mutant survived: "+m); mutants[m]=r;
  }
  return {bounds:{nodes:2,generations:3,operations:1,schema_versions:2},safe,mutants};
}
console.log(JSON.stringify(checkReleaseModel(), null, 2));
