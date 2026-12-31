// Bounded abstract option evaluation and ownership accounting; not compiler/runtime proof.
function verify() {
  // Three field expressions; caller-side effects already performed survive denial.
  // Owned staged values are released in reverse order on failure, or transferred
  // exactly once on successful publication. Abstract sequential reference only.
  const mutants={publishEarly:0,skipCleanup:0,duplicateEval:0,cleanupAfterTransfer:0};
  let cases=0,assertions=0,denied=0,published=0;
  function run(fields,admit,mutant=""){
    const evaluated=[],staged=[],released=[],transferred=[];
    let live=false,failed=false;
    for(let i=0;i<fields.length;i++){
      evaluated.push(i);
      if(mutant==="duplicateEval")evaluated.push(i);
      if(fields[i]===0){failed=true;break}
      if(fields[i]===2)staged.push(i);
    }
    if(mutant==="publishEarly")live=true;
    if(!failed&&admit){live=true;transferred.push(...staged);if(mutant==="cleanupAfterTransfer")released.push(...staged)}
    else if(mutant!=="skipCleanup")released.push(...staged.slice().reverse());
    return {evaluated,released,transferred,live};
  }
  function valid(r,fields,admit){
    const stop=fields.indexOf(0),count=stop<0?fields.length:stop+1;
    const expected=Array.from({length:count},(_,i)=>i);
    const owned=expected.filter(i=>fields[i]===2);
    const success=stop<0&&admit;
    return JSON.stringify(r.evaluated)===JSON.stringify(expected)&&r.live===success&&
      JSON.stringify(r.released)===JSON.stringify(success?[]:owned.slice().reverse())&&
      JSON.stringify(r.transferred)===JSON.stringify(success?owned:[]);
  }
  function visit(fields){
    for(const admit of [false,true]){
      cases++;
      const result=run(fields,admit);
      if(!valid(result,fields,admit))throw Error("publication invariant");
      assertions++;
      if(result.live)published++;else denied++;
      for(const m of Object.keys(mutants)){if(!valid(run(fields,admit,m),fields,admit))mutants[m]++;assertions++}
    }
    if(fields.length<3)for(const f of [0,1,2])visit([...fields,f]);
  }
  visit([]);
  for(const count of Object.values(mutants))if(!count)throw Error("undetected control");
  return {cases,assertions,denied,published,mutants};
}
console.log(JSON.stringify(verify()));
