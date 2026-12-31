// Bounded synthetic provider qualification reference; not a provider implementation or certification.
// Run: node models/pqc-provider-qualification-v1.mjs
function run() {
  // Synthetic qualification records only; no real provider, backend or cryptographic evidence.
  const registry=[
    {target:"T0",provider:"P0",version:"v1",build:"B0",kem:["hybrid","pq"],auth:["hybrid","pq"]},
    {target:"T1",provider:"P1",version:"v2",build:"B1",kem:["hybrid"],auth:["classical"]},
    {target:"T2",provider:"P0",version:"v2",build:"B1",kem:["pq"],auth:["pq"]}
  ];
  const mutants=["target","provider","version","build","kem-qualified","auth-qualified","kem-policy","auth-policy","receipt","identity"];
  function admit(profile,e,omit=null){
    if(profile!=="hybrid"&&profile!=="post_quantum")return false;
    if(omit!=="receipt"&&e.receipt!==true)return false;
    if(omit!=="identity"&&e.identity!==true)return false;
    const acceptedK=profile==="hybrid"?["hybrid"]:["hybrid","pq"];
    const acceptedA=profile==="hybrid"?["hybrid"]:["hybrid","pq"];
    if(omit!=="kem-policy"&&!acceptedK.includes(e.kem))return false;
    if(omit!=="auth-policy"&&!acceptedA.includes(e.auth))return false;
    return registry.some(r=>["target","provider","version","build"].every(k=>k===omit||r[k]===e[k])&&
      (omit==="kem-qualified"||r.kem.includes(e.kem))&&(omit==="auth-qualified"||r.auth.includes(e.auth)));
  }
  // Independent explicit positive table; all other finite combinations must deny.
  const good=new Set([
    "hybrid|T0|P0|v1|B0|hybrid|hybrid",
    "post_quantum|T0|P0|v1|B0|hybrid|hybrid",
    "post_quantum|T0|P0|v1|B0|hybrid|pq",
    "post_quantum|T0|P0|v1|B0|pq|hybrid",
    "post_quantum|T0|P0|v1|B0|pq|pq",
    "post_quantum|T2|P0|v2|B1|pq|pq"
  ]);
  let cases=0,accepted=0,denied=0;
  const killed=Object.fromEntries(mutants.map(m=>[m,0]));
  for(const profile of ["hybrid","post_quantum","unknown"])
  for(const target of ["T0","T1","T2","unsupported"])
  for(const provider of ["P0","P1"])
  for(const version of ["v1","v2"])
  for(const build of ["B0","B1"])
  for(const kem of ["classical","hybrid","pq","unknown"])
  for(const auth of ["classical","hybrid","pq","unknown"])
  for(const receipt of [false,true])
  for(const identity of [false,true]){
    const e={target,provider,version,build,kem,auth,receipt,identity};
    const expected=receipt&&identity&&good.has([profile,target,provider,version,build,kem,auth].join("|"));
    const actual=admit(profile,e);
    if(actual!==expected)throw Error("qualification oracle mismatch");
    cases++;if(actual)accepted++;else denied++;
    for(const m of mutants)if(admit(profile,e,m)!==expected)killed[m]++;
  }
  // Qualified classical-only operations must still not satisfy strict PQ policy.
  const baseline={target:"T0",provider:"P0",version:"v1",build:"B0",kem:"classical",auth:"hybrid",receipt:true,identity:true};
  registry[0].kem.push("classical");
  if(admit("post_quantum",baseline)||!admit("post_quantum",baseline,"kem-policy"))throw Error("classical KEM negative control failed");
  killed["kem-policy"]++;
  registry[0].auth.push("classical");
  const classicAuth={...baseline,kem:"hybrid",auth:"classical"};
  if(admit("hybrid",classicAuth)||!admit("hybrid",classicAuth,"auth-policy"))throw Error("classical auth negative control failed");
  killed["auth-policy"]++;
  let malformed=0;
  for(const field of ["receipt","identity"])for(const value of [null,undefined,1,"true",{},[]]){
    const e={...baseline,kem:"hybrid",[field]:value};
    if(admit("hybrid",e))throw Error("malformed trusted fact admitted");
    malformed++;
  }
  if(cases!==6144||accepted!==6||accepted+denied!==cases||Object.values(killed).some(n=>n===0))throw Error("coverage failure");
  return {cases,accepted,denied,malformed,additionalPolicyControls:2,mutants:killed};
}
console.log(JSON.stringify(run()));
