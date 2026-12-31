// Compiler/index evidence boundary reference, NOT a producer, runtime or guest test.
// Catch candidates never certify dynamic reachability or proof of handling.
// A task join records causal provenance of a separate receiving-context origin;
// this model deliberately does not specify which child outcomes convert to which channels.
// All compiler lanes remain NOT_EXECUTED.
function verify(){
  const states=["YES","NO","UNKNOWN"], channels=["THROW","RAISE","PANIC","ERR","NONE","CANCEL","HOST_FATAL"];
  const edges=["LOCAL","DIRECT","TRAP","TASK_SPAWN","TASK_JOIN","UNKNOWN"];
  const backends=["java","llvm","rs","net","forge","wasm","cranelift","js","hdl"];
  function catchCandidate(edge,channel,snapshot,domain,nominal,active,mutant=""){
    if(snapshot!=="YES")return "UNKNOWN";
    if(channel!=="THROW"&&mutant!=="ignore_channel")return "EXCLUDED";
    if(edge==="UNKNOWN")return "UNKNOWN";
    if(!["LOCAL","DIRECT"].includes(edge)&&!(mutant==="join_as_call"&&edge==="TASK_JOIN"))return "EXCLUDED";
    const evidence=[domain,nominal,active];
    if(evidence.includes("NO"))return "EXCLUDED";
    if(evidence.includes("UNKNOWN")&&mutant!=="unknown_yes")return "UNKNOWN";
    return "CANDIDATE";
  }
  // Independent table: classify evidence sets, then select by snapshot,
  // channel and edge; do not reconstruct names or infer a parent frame.
  const facts={"YES,YES,YES":"CANDIDATE"};
  for(const d of states)for(const n of states)for(const a of states){
    const k=[d,n,a].join(",");
    if(k!=="YES,YES,YES")facts[k]=[d,n,a].every(x=>x!=="NO")?"UNKNOWN":"EXCLUDED";
  }
  const catchOracle=(e,c,s,d,n,a)=>s!=="YES"?"UNKNOWN":c!=="THROW"?"EXCLUDED":
    ({LOCAL:facts[[d,n,a].join(",")],DIRECT:facts[[d,n,a].join(",")],TRAP:"EXCLUDED",TASK_SPAWN:"EXCLUDED",TASK_JOIN:"EXCLUDED",UNKNOWN:"UNKNOWN"})[e];
  function joinLink(snapshot,child,receiver,fresh,mapping,mutant=""){
    const evidence=[snapshot,child,receiver,fresh,mapping];
    if(evidence.includes("NO"))return mutant==="reuse_origin"&&fresh==="NO"&&evidence.filter(x=>x==="NO").length===1?"LINK_CANDIDATE":"REJECTED";
    if(evidence.includes("UNKNOWN")&&mutant!=="unknown_join")return "UNKNOWN";
    return "LINK_CANDIDATE";
  }
  const joinOracle=(...x)=>x.every(v=>v==="YES")?"LINK_CANDIDATE":x.some(v=>v==="NO")?"REJECTED":"UNKNOWN";
  const mutants={ignore_channel:0,join_as_call:0,unknown_yes:0,reuse_origin:0,unknown_join:0};
  const counts={CANDIDATE:0,EXCLUDED:0,UNKNOWN:0};
  const joins={LINK_CANDIDATE:0,REJECTED:0,UNKNOWN:0};
  let catchCases=0,joinCases=0;
  for(const e of edges)for(const c of channels)for(const s of states)for(const d of states)for(const n of states)for(const a of states){
    const want=catchOracle(e,c,s,d,n,a),got=catchCandidate(e,c,s,d,n,a);
    if(got!==want)throw Error("catch disagreement");catchCases++;counts[got]++;
    for(const m of ["ignore_channel","join_as_call","unknown_yes"])if(catchCandidate(e,c,s,d,n,a,m)!==want)mutants[m]++;
  }
  for(const s of states)for(const c of states)for(const r of states)for(const f of states)for(const m of states){
    const want=joinOracle(s,c,r,f,m),got=joinLink(s,c,r,f,m);
    if(got!==want)throw Error("join disagreement");joinCases++;joins[got]++;
    for(const bad of ["reuse_origin","unknown_join"])if(joinLink(s,c,r,f,m,bad)!==want)mutants[bad]++;
  }
  if(Object.values(mutants).some(n=>n===0))throw Error("undetected mutation");
  if(catchCases!==3402||joinCases!==243||counts.CANDIDATE!==2||joins.LINK_CANDIDATE!==1)throw Error("coverage");
  const lanes=backends.map(backend=>({backend,scope:backend==="hdl"?"SYNTHESIZABLE_SUBSET_ONLY":"COMPILER",status:"NOT_EXECUTED"}));
  return {catchCases,joinCases,counts,joins,mutants,lanes};
}
console.log(JSON.stringify(verify()));
