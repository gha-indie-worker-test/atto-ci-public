// Bounded sequential history model; assumes atomic transitions. Not production runtime refinement.
function verifyTicketHistory(){
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const limit=8;
  const initial={g:0,t:0,phase:"run",cleanup:0,resumed:[],retired:[]};
  const key=(g,t)=>`${g}:${t}`;
  function operations(s){
    const out=[{kind:"park"},{kind:"restart"},{kind:"return"}];
    // Every previously issued pair, plus not-yet-issued ticket controls.
    for(let g=0;g<=s.g;g++)for(let t=0;t<=3;t++)
      for(const kind of ["resume","cancel"])out.push({kind,g,t});
    return out;
  }
  function step(s,a,mutant){
    const n={...s};
    const same=(mutant==="ignoreGeneration"||a.g===s.g)&&(mutant==="ignoreTicket"||a.t===s.t);
    if(a.kind==="park"&&s.phase==="run"&&s.t<3){
      n.t=mutant==="reuseTicket"&&s.t>0?s.t:s.t+1;n.phase="park";
    }else if(a.kind==="resume"&&same&&(s.phase==="park"||(mutant==="duplicateResume"&&s.phase==="run"&&s.t>0))){
      n.phase="run";n.resumed=[...s.resumed,key(a.g,a.t)];
    }else if(a.kind==="cancel"&&same&&(s.phase!=="done"||mutant==="doubleCleanup")){
      n.phase="done";n.cleanup=s.cleanup+1;
    }else if(a.kind==="return"&&s.phase==="run"){
      n.phase="done";n.cleanup=s.cleanup+1;
    }else if(a.kind==="restart"&&s.phase==="done"&&s.g<2){
      n.g=mutant==="reuseGeneration"?s.g:s.g+1;n.t=0;n.phase="run";n.cleanup=0;
      n.retired=[...s.retired,s.g];
    }
    return n;
  }
  function check(s,a,n){
    const current=a.g===s.g&&a.t===s.t;
    const expectedResume=a.kind==="resume"&&current&&s.phase==="park";
    const expectedCancel=a.kind==="cancel"&&current&&s.phase!=="done";
    const expectedPark=a.kind==="park"&&s.phase==="run"&&s.t<3;
    const expectedRestart=a.kind==="restart"&&s.phase==="done"&&s.g<2;
    const expectedReturn=a.kind==="return"&&s.phase==="run";
    assert(n.resumed.length===s.resumed.length+Number(expectedResume),"resume admission");
    assert(new Set(n.resumed).size===n.resumed.length,"one-shot resume");
    assert(n.cleanup===(n.phase==="done"?1:0),"cleanup invariant");
    assert(n.g===s.g+Number(expectedRestart),"monotone generation");
    assert(n.t===(expectedRestart?0:s.t+Number(expectedPark)),"monotone ticket within generation");
    assert(n.phase===(expectedRestart||expectedResume?"run":expectedPark?"park":expectedCancel||expectedReturn?"done":s.phase),"phase transition");
    if(!(expectedResume||expectedCancel||expectedPark||expectedRestart||expectedReturn))
      assert(JSON.stringify(n)===JSON.stringify(s),"rejected action changes state");
  }
  function explore(mutant){
    let frontier=[initial],states=1,edges=0,accepted=0,rejected=0;
    const seen=new Set([JSON.stringify(initial)]);
    for(let d=0;d<limit;d++){
      const next=[];
      for(const s of frontier)for(const a of operations(s)){
        const n=step(s,a,mutant);edges++;check(s,a,n);
        const k=JSON.stringify(n);
        if(k===JSON.stringify(s))rejected++;else accepted++;
        if(!seen.has(k)){seen.add(k);states++;next.push(n)}
      }
      frontier=next;
    }
    return {depth:limit,states,edges,accepted,rejected};
  }
  const counts=explore(null),controls={};
  for(const m of ["ignoreGeneration","ignoreTicket","duplicateResume","doubleCleanup","reuseTicket","reuseGeneration"]){
    try{explore(m)}catch(e){controls[m]=e.message}
    assert(Object.hasOwn(controls,m),"undetected mutant "+m);
  }
  return {...counts,controls};
}
console.log(JSON.stringify(verifyTicketHistory()));
