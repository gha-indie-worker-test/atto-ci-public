function verifyNominalCoverage() {
  // Three variants in each of two distinct nominal enums. Guard truth values
  // are unconstrained and independent. No payload, unreachable-arm, or
  // compiler-refinement claim. Wildcard has enum=-1.
  const arms=[];
  for (const guarded of [false,true]) {
    arms.push({owner:-1,tag:-1,guarded});
    for(const owner of [0,1]) for(let tag=0;tag<3;tag++) arms.push({owner,tag,guarded});
  }
  function coverage(seq, mutation=0) {
    if (mutation!==2 && seq.some(a=>a.owner===1)) return false;
    let bits=0;
    for(const a of seq) {
      if(a.guarded && mutation!==1) continue;
      if(a.owner===-1) bits=7;
      else if(a.owner===0 || mutation===2) bits|=1<<a.tag;
    }
    return bits===7;
  }
  function oracle(seq) {
    if(seq.some(a=>a.owner!==0 && a.owner!==-1)) return false;
    for(let subject=0;subject<3;subject++)
      for(let mask=0;mask<(1<<seq.length);mask++) {
        let chosen=false;
        for(let i=0;i<seq.length;i++) {
          const a=seq[i];
          if((a.owner===-1 || a.tag===subject) && (!a.guarded || (mask&(1<<i)))) { chosen=true; break; }
        }
        if(!chosen) return false;
      }
    return true;
  }
  let cases=0,accepted=0,guardMutant=0,nominalMutant=0;
  function visit(seq) {
    cases++;
    const expected=oracle(seq),got=coverage(seq);
    if(got!==expected) throw new Error(JSON.stringify(seq));
    if(got) accepted++;
    if(coverage(seq,1)!==expected) guardMutant++;
    if(coverage(seq,2)!==expected) nominalMutant++;
    if(seq.length<4) for(const a of arms) visit([...seq,a]);
  }
  visit([]);
  if(cases!==41371 || accepted!==2018 || guardMutant!==1732 || nominalMutant!==10380) throw new Error("incomplete coverage");
  return {cases,accepted,rejected:cases-accepted,guardMutant,nominalMutant};
}
console.log(JSON.stringify(verifyNominalCoverage()));
