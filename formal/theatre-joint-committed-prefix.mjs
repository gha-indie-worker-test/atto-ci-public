// MODEL ONLY: restricted five-to-three membership log grammar. No consensus, storage, cryptography or implementation refinement claim.
function model(){
  const alphabet=["N","J","F","B","X"];
  const mutants=["apply-uncommitted","exit-before-enter","duplicate-enter","ignore-unknown","restore-fixed-old","ignore-bootstrap"];
  const witnesses={};let cases=0,accepted=0;
  function oracle(log,c,bootstrap){
    if(!bootstrap)return -1;
    const s=log.slice(0,c).join("");
    if(!/^N*(?:JN*(?:FN*)?)?$/.test(s))return -1;
    return s.includes("F")?2:s.includes("J")?1:0;
  }
  function recover(log,c,bootstrap,mutant){
    if(!bootstrap&&mutant!=="ignore-bootstrap")return -1;
    let phase=0;
    for(let i=0;i<(mutant==="apply-uncommitted"?log.length:c);i++){
      const token=log[i];
      if(token==="N")continue;
      if(token==="J"&&(phase===0||mutant==="duplicate-enter"))phase=1;
      else if(token==="F"&&(phase===1||mutant==="exit-before-enter"))phase=2;
      else if(mutant!=="ignore-unknown")return -1;
    }
    return mutant==="restore-fixed-old"?0:phase;
  }
  function visit(log){
    for(let c=0;c<=log.length;c++)for(const bootstrap of [true,false]){
      const expected=oracle(log,c,bootstrap),actual=recover(log,c,bootstrap,"none");
      cases++;if(expected!==actual)throw Error("prefix disagreement "+JSON.stringify({log,c,bootstrap}));
      if(actual>=0)accepted++;
      for(const m of mutants)if(!witnesses[m]&&recover(log,c,bootstrap,m)!==expected)witnesses[m]={log,c,bootstrap,expected};
      // Independently evaluate every permitted truncation of the uncommitted suffix.
      for(let n=c;n<=log.length;n++)if(recover(log.slice(0,n),c,bootstrap,"none")!==actual)throw Error("suffix trim changed committed phase");
    }
    if(log.length<6)for(const x of alphabet)visit([...log,x]);
  }
  visit([]);
  if(Object.keys(witnesses).length!==mutants.length||accepted===0)throw Error("missing mutation witness");
  return {cases,accepted,rejected:cases-accepted,mutations:Object.keys(witnesses).sort(),guestExecuted:0};
}
console.log('THEATRE_JOINT_COMMITTED_PREFIX_PASS '+JSON.stringify(model()));
