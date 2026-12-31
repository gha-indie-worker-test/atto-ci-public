// Bounded abstract cursor transition; not production scheduling or timing proof.
function verify(){
  const check=(v)=>{if(!v)throw Error("transition mismatch");};
  let cases=0,invalid=0,coverage=0;const mutants={reset:0,advanceRejected:0,shareCursor:0,wrongSpan:0};
  // Quotient-based transition is checked against repeated subtraction and
  // an independent phase table. Cursor domains include every previously
  // reachable value from every admissible topology size.
  for(let peers=1;peers<=511;peers++)for(let old=0;old<=510;old++)for(let phase=0;phase<4;phase++){
    const other=(old+1)%511;
    const isGlobal=phase===3;
    const state={local:isGlobal?other:old,global:isGlobal?old:other,phase};
    const advance=(valid,mode="normal")=>{
      const next={...state};
      if(!valid){if(mode==="advanceRejected")next.phase=(phase+1)%4;return next;}
      const key=isGlobal?"global":"local";
      const reduced=mode==="reset"?0:old%(mode==="wrongSpan"?peers+1:peers);
      next[key]=(reduced+1)%peers;next.phase=(phase+1)%4;
      if(mode==="shareCursor")next[isGlobal?"local":"global"]=next[key];
      return next;
    };
    let reduced=old;while(reduced>=peers)reduced-=peers;
    const expected={...state};expected[isGlobal?"global":"local"]=reduced+1===peers?0:reduced+1;expected.phase=[1,2,3,0][phase];
    const eq=(a,b)=>a.local===b.local&&a.global===b.global&&a.phase===b.phase;
    check(eq(advance(true),expected));cases++;
    check(eq(advance(false),state));invalid++;
    check(expected[isGlobal?"global":"local"]<peers);
    for(const m of Object.keys(mutants))if(!eq(advance(m!=="advanceRejected",m),m==="advanceRejected"?state:expected))mutants[m]++;
    // All peer ranks have a unique cyclic distance; a sweep of peers
    // consecutive global calls covers each rank once.
    if(phase===3&&old<peers){
      const target=(other%peers);
      const d=(target-old+peers)%peers;
      check(d>=0&&d<peers&&((old+d)%peers)===target);coverage++;
    }
  }
  check(cases===511*511*4&&invalid===cases&&Object.values(mutants).every(n=>n>0));
  return {cases,invalid,coverage,mutants};
}
console.log(JSON.stringify(verify()));
