// Finite reference for candidate PQC actor admission policy v1.
// No cryptographic implementation, network protocol, runtime refinement or liveness claim.
// Unknown/unsupported policy rejects. Hybrid requires both classical and PQ key establishment and authentication.
// Evidence must originate inside a trusted provider/authorization boundary; never accept flags from a peer.
// Freshness, generation, and policy-epoch evidence must be checked at atomic admission, not cached across revocation.
// Run: node models/pqc-actor-admission-v1.mjs
function run() {
  // Abstract evidence flags: not untrusted wire booleans. Each represents an independently verified runtime fact.
  const names = ["pqKem","pqAuth","classicalKem","classicalAuth","providerQualified","transcriptBound","peerBound","capabilityValid","targetBound","generationCurrent","receiveOnly","requestFresh","policyEpochCurrent","earlyDataDisabled"];
  const common = names.filter(n=>n!=="classicalKem"&&n!=="classicalAuth");
  const profiles = ["hybrid","post_quantum","unknown"];
  const admit = (profile,e,omit=null) => {
    if(profile!=="hybrid"&&profile!=="post_quantum") return false;
    for(const k of common) if(k!==omit&&e[k]!==true) return false;
    if(profile==="hybrid") for(const k of ["classicalKem","classicalAuth"]) if(k!==omit&&e[k]!==true) return false;
    return true;
  };
  let cases=0, accepted=0, rejected=0;
  const killed={};
  for(const profile of profiles) {
    const needed = profile==="hybrid" ? names : common;
    const requiredMask=needed.reduce((m,n)=>m|(1<<names.indexOf(n)),0);
    for(let mask=0;mask<(1<<names.length);mask++) {
      const e=Object.fromEntries(names.map((n,i)=>[n,!!(mask&(1<<i))]));
      const expected=profile!=="unknown"&&(mask&requiredMask)===requiredMask;
      const actual=admit(profile,e);
      if(actual!==expected) throw Error(`oracle mismatch ${profile} ${mask}`);
      cases++; if(actual) accepted++; else rejected++;
      if(!expected&&profile!=="unknown") for(const name of needed) {
        if(admit(profile,e,name)) killed[name]=(killed[name]||0)+1;
      }
    }
  }
  if(cases!==49152||accepted!==5||rejected!==49147||Object.keys(killed).length!==14) throw Error("incomplete coverage");
  // Runtime evidence must be a literal verified true, not truthy or missing.
  let malformed=0;
  for(const name of names) for(const bad of [undefined,null,0,1,"true",{},[]]){
    const e=Object.fromEntries(names.map(n=>[n,true])); e[name]=bad;
    if(admit("hybrid",e)) throw Error(`malformed evidence admitted: ${name}`);
    malformed++;
  }
  return {cases,accepted,rejected,malformed,mutationsKilled:Object.keys(killed).length,mutationWitnessCounts:killed};
}
console.log(JSON.stringify(run()));
