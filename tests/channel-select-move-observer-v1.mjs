// Bounded compiler-analysis reference, not a production compiler test.
function selectMoveObservationModel(){
  // A branch restore is an analysis operation, not a runtime reversal.
  // Use abstract traces; this is not a Java compiler or runtime proof.
  const acts=["read","move","restore"];
  let cases=0,accepted=0,rejected=0,hidden=0,unsafeMutantAccepted=0;
  for(let len=0;len<=5;len++){
    const count=3**len;
    for(let mask=0;mask<count;mask++){
      let x=mask,trace=[],live=true,observed=false,valid=true;
      for(let i=0;i<len;i++){const act=acts[x%3];x=Math.floor(x/3);trace.push(act);
        if(act==="restore"){live=true;continue}
        if(!live){valid=false;break}
        if(act==="move"){live=false;observed=true}
      }
      if(!valid)continue;
      cases++;
      const oracle=trace.includes("move");
      if(observed!==oracle)throw Error("move witness mismatch");
      if(observed)rejected++;else accepted++;
      if(oracle&&live){hidden++;if(live)unsafeMutantAccepted++}
    }
  }
  if(!hidden||unsafeMutantAccepted!==hidden)throw Error("negative control not detected");
  return {cases,accepted,rejected,hidden,unsafeMutantAccepted,scope:"bounded trace of outer-owner moves and analysis restores; not select runtime or compiler refinement"};
}
console.log(JSON.stringify(selectMoveObservationModel(),null,2));
