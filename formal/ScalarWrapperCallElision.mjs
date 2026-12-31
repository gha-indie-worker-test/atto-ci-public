function verify() {
  // Abstract scalar-only, nonrecursive wrapper-call model. Not compiler execution.
  const perms=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const domain=[-2,0,2], modes=["add","sub","trap"];
  const barriers=["unresolvedTarget","observableFrame","cleanup","handler","ownership","suspension","actorAuthority","cancellation","abiMismatch","recursive"];
  const eligible=f=>barriers.every(k=>f[k]===false);
  const clean=Object.fromEntries(barriers.map(k=>[k,false]));
  if(!eligible(clean)||eligible({})||eligible({...clean,cleanup:0}))throw Error("fail-closed admission");
  let barrierCases=0;
  for(let mask=0;mask<(1<<barriers.length);mask++){
    const facts=Object.fromEntries(barriers.map((k,i)=>[k,!!(mask&(1<<i))]));
    if(eligible(facts)!==(mask===0))throw Error("barrier mismatch");
    barrierCases++;
  }
  const names=["x","y","z"];
  function target(mode,a,b,trace){
    trace.push(["callee",mode,a,b]);
    if(mode==="trap")return ["target-trap",null,trace];
    const v=mode==="add"?a+b:a-b;
    return v< -2||v>2?["overflow",null,trace]:["ok",v,trace];
  }
  // Reference: evaluate source arguments and bind names in a separate wrapper frame.
  function original(order,values,mask,projection,mode){
    const trace=[],bindings=new Map();
    for(let i=0;i<order.length;i++){
      trace.push(["arg",i,values[i]]);
      if(mask&(1<<i))return ["arg-trap",i,trace];
      bindings.set(names[order[i]],values[i]);
    }
    const a=bindings.get(names[projection[0]]),b=bindings.get(names[projection[1]]);
    return target(mode,a,b,trace);
  }
  // Rewrite: materialize source-order scalar slots once, then map formal indices.
  function rewritten(order,values,mask,projection,mode,mutation=""){
    const trace=[],slots=[];
    const inverse=[0,1,2].map(n=>order.indexOf(n));
    let schedule=[0,1,2];
    if(mutation==="formal-order")schedule=inverse;
    if(mutation==="drop-unused")schedule=schedule.filter(i=>projection.includes(order[i]));
    if(mutation==="reevaluate")schedule=projection.map(n=>inverse[n]);
    for(const i of schedule){
      trace.push(["arg",i,values[i]]);
      if((mask&(1<<i))&&mutation!=="ignore-arg-trap")return ["arg-trap",i,trace];
      slots[i]=values[i];
    }
    let [a,b]=projection.map(n=>slots[inverse[n]]);
    if(mutation==="wrong-projection")[a,b]=[b,a];
    const result=target(mode,a,b,trace);
    if(mutation==="ignore-target-trap"&&result[0]!=="ok")return ["ok",0,trace];
    return result;
  }
  const mutants=["formal-order","drop-unused","reevaluate","ignore-arg-trap","wrong-projection","ignore-target-trap"];
  const detected=Object.fromEntries(mutants.map(m=>[m,0]));
  let cases=0,success=0,argTraps=0,targetTraps=0,overflows=0;
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  for(const order of perms)for(const a of domain)for(const b of domain)for(const c of domain)
    for(let mask=0;mask<8;mask++)for(let p=0;p<3;p++)for(let q=0;q<3;q++)for(const mode of modes){
      const values=[a,b,c],projection=[p,q],expected=original(order,values,mask,projection,mode);
      if(!eq(expected,rewritten(order,values,mask,projection,mode)))throw Error("rewrite mismatch");
      cases++;
      if(expected[0]==="ok")success++;
      else if(expected[0]==="arg-trap")argTraps++;
      else if(expected[0]==="target-trap")targetTraps++;
      else if(expected[0]==="overflow")overflows++;
      else throw Error("unknown result");
      for(const m of mutants)if(!eq(expected,rewritten(order,values,mask,projection,mode,m)))detected[m]++;
    }
  if(cases!==34992||success+argTraps+targetTraps+overflows!==cases||mutants.some(m=>!detected[m]))throw Error("coverage");
  return {cases,success,argTraps,targetTraps,overflows,barrierCases,detected};
}
console.log(JSON.stringify(verify()));
