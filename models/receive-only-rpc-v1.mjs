// Host-only finite abstract model; not a compiler/runtime proof.
// One physical reference at generation 1, one request, two generations; no network, crash, persistence, queue or liveness model.
// Run: node models/receive-only-rpc-v1.mjs
function runModel() {
  const actions = ["admit","undeclared","internal","control","wrong_schema","revoke","advance","receive","reply","wrong_reply","timeout"];
  const start = {authorized:true,generation:1,admitted:0,received:false,settled:false,timed_out:false};
  function step(s,a,mutant="none") {
    const t={...s};
    switch(a) {
      case "revoke": t.authorized=false; break;
      case "advance": t.generation=Math.min(2,s.generation+1); break;
      case "admit": if ((s.authorized||mutant==="ignore_revocation")&&s.generation===1&&!s.admitted&&!s.timed_out) t.admitted=s.generation; break;
      case "internal": if(mutant==="direct_method") t.received=true; break;
      case "control": if(mutant==="control_admission") t.admitted=s.generation; break;
      case "receive": if(s.admitted&&s.admitted===s.generation&&!s.received) t.received=true; break;
      case "reply": if(s.received&&s.admitted===s.generation&&!s.settled&&!s.timed_out) t.settled=true; break;
      case "wrong_reply": if(mutant==="wrong_reply"&&s.received) t.settled=true; break;
      case "timeout": if(!s.settled) t.timed_out=true; break;
      default: break;
    }
    return t;
  }
  function check(s,a,t) {
    if(!s.admitted&&t.admitted && (a!=="admit"||!s.authorized||s.generation!==1||s.timed_out||t.admitted!==s.generation)) return "invalid admission";
    if(!s.received&&t.received && (a!=="receive"||!s.admitted||s.admitted!==s.generation)) return "receive bypass";
    if(!s.settled&&t.settled && (a!=="reply"||!s.received||s.admitted!==s.generation||s.timed_out)) return "invalid settlement";
    if(["internal","undeclared","control","wrong_schema","wrong_reply"].includes(a)&&JSON.stringify(s)!==JSON.stringify(t)) return "rejection changed state";
    if(s.admitted&&s.admitted!==t.admitted) return "admission overwritten";
    if(s.settled&&!t.settled) return "settlement lost";
    if(s.timed_out&&!t.timed_out) return "timeout lost";
    return null;
  }
  function explore(mutant) {
    const seen=new Set([JSON.stringify(start)]), queue=[{s:start,trace:[]}];
    let transitions=0;
    for(let i=0;i<queue.length;i++){
      const {s,trace}=queue[i];
      for(const a of actions){
        const t=step(s,a,mutant), reason=check(s,a,t); transitions++;
        if(reason)return {reason,trace:[...trace,a],states:seen.size,transitions};
        const k=JSON.stringify(t);
        if(!seen.has(k)){seen.add(k);queue.push({s:t,trace:[...trace,a]});}
      }
    }
    return {reason:null,states:seen.size,transitions};
  }
  const baseline=explore("none");
  if(baseline.reason)throw Error(JSON.stringify(baseline));
  const mutations={};
  for(const m of ["ignore_revocation","direct_method","control_admission","wrong_reply"]){
    const result=explore(m);
    if(!result.reason)throw Error("undetected mutation: "+m);
    mutations[m]=result;
  }
  const positive=["admit","receive","reply"].reduce((s,a)=>step(s,a),start);
  if(!positive.settled)throw Error("positive path not reachable");
  return {baseline,mutations,positive_settlement:positive.settled};
}
console.log(JSON.stringify(runModel(), null, 2));
