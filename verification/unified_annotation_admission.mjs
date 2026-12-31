// Bounded host reference model; NOT compiler/guest parity.
function verify(){
  // Finite policy model; no parser, real sandbox, solver, or backend is modeled.
  function run(i,mutation){
    const trace=[];
    const result={trace,artifact:false,metadata:false,authority:i.granted,proof:"UNPROVEN"};
    if(!i.syntax)return result;
    const active=i.parent===true&&i.local===true;
    if(mutation==="eager"&&i.macro)trace.push("expand");
    if(i.parent==="unknown"||i.local==="unknown"){
      if(mutation!=="unknown_active")return result;
    }else if(!active&&!(mutation==="ignore_parent"&&i.local===true))return result;
    trace.push("included");
    if(i.macro){
      if(mutation!=="eager")trace.push("expand");
      if(!i.granted&&mutation!=="mint")return result;
      if(mutation==="mint")result.authority=true;
      if(!i.generatedValid&&mutation!=="skip_recheck")return result;
    }
    trace.push("checked");
    result.proof=i.proof==="valid"?"PROVEN":i.proof==="runtime"?"RUNTIME_CHECKED":"UNPROVEN";
    if(i.strict&&result.proof!=="PROVEN"&&mutation!=="accept_unproven")return result;
    if(i.proof==="runtime"&&!i.runtimeAllowed)return result;
    result.artifact=true;
    result.metadata=(i.retention==="runtime"&&i.registered)||mutation==="metadata_leak";
    trace.push("emit");
    return result;
  }
  function invariant(i,r){
    const active=i.syntax&&i.parent===true&&i.local===true;
    if(!active&&(r.artifact||r.trace.includes("expand")||r.trace.includes("included")))return "inactive or invalid declaration acted";
    if(r.authority!==i.granted)return "annotation minted authority";
    if(r.artifact&&i.macro&&(!i.granted||!i.generatedValid))return "unchecked or unauthorized expansion emitted";
    if(r.artifact&&i.strict&&r.proof!=="PROVEN")return "strict obligation not proven";
    if(r.metadata&&(!r.artifact||i.retention!=="runtime"||!i.registered))return "unregistered metadata exposed";
    if(r.proof==="PROVEN"&&i.proof!=="valid")return "false proof receipt";
    return null;
  }
  const mutants=["eager","unknown_active","ignore_parent","mint","skip_recheck","accept_unproven","metadata_leak"];
  const detected={};
  let configurations=0,artifacts=0,expansions=0,excluded=0;
  for(const parent of [true,false,"unknown"])
  for(const local of [true,false,"unknown"])
  for(const syntax of [true,false])
  for(const macro of [true,false])
  for(const granted of [true,false])
  for(const generatedValid of [true,false])
  for(const strict of [true,false])
  for(const proof of ["valid","timeout","runtime"])
  for(const runtimeAllowed of [true,false])
  for(const retention of ["source","compile","binary","runtime"])
  for(const registered of [true,false]){
    const i={parent,local,syntax,macro,granted,generatedValid,strict,proof,runtimeAllowed,retention,registered};
    configurations++;
    const r=run(i,"baseline"),bad=invariant(i,r);
    if(bad)throw Error(bad+" "+JSON.stringify(i));
    if(r.artifact)artifacts++;
    if(r.trace.includes("expand"))expansions++;
    if(!r.trace.includes("included"))excluded++;
    for(const m of mutants)if(!detected[m]){
      const candidate=run(i,m),error=invariant(i,candidate);
      if(error)detected[m]={error,input:i,trace:candidate.trace};
    }
  }
  if(!artifacts||!expansions||!excluded||Object.keys(detected).length!==mutants.length)throw Error("coverage/mutation failure");
  return {configurations,artifacts,expansions,excluded,mutantsDetected:Object.keys(detected).length,counterexamples:detected};
}
console.log(JSON.stringify(verify(),null,2));
