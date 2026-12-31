// Finite synthetic exact suite-pair qualification reference; not crypto or runtime proof.
function run(){
  // Qualified exact suite pairs, not independent lists that imply a Cartesian product.
  // Synthetic identities and abstract verified facts, no protocol or provider implementation.
  const qualified=[["A","v1","b1","hybrid","hybrid"],["A","v1","b1","pq","pq"],["A","v2","b2","hybrid","pq"],["B","v1","b2","pq","hybrid"]];
  const profiles=["hybrid","post_quantum","unknown"];
  const mutants=["pair","provider","version","build","policy","receipt","connection"];
  const good=new Set(["hybrid|A|v1|b1|hybrid|hybrid","post_quantum|A|v1|b1|hybrid|hybrid","post_quantum|A|v1|b1|pq|pq","post_quantum|A|v2|b2|hybrid|pq","post_quantum|B|v1|b2|pq|hybrid"]);
  function accept(p,e,m){
    if(!profiles.slice(0,2).includes(p))return false;
    if(m!=="receipt"&&e.receipt!==true)return false;
    if(m!=="connection"&&e.connection!==true)return false;
    if(m!=="policy"&&p==="hybrid"&&(e.kem!=="hybrid"||e.auth!=="hybrid"))return false;
    const rows=qualified.filter(r=>[e.provider,e.version,e.build].every((v,i)=>v===r[i]||m===["provider","version","build"][i]));
    if(m==="pair")return rows.some(r=>r[3]===e.kem)&&rows.some(r=>r[4]===e.auth);
    return rows.some(r=>r[3]===e.kem&&r[4]===e.auth);
  }
  let cases=0,allowed=0;const killed=Object.fromEntries(mutants.map(m=>[m,0]));
  for(const p of profiles)for(const provider of ["A","B","C"])for(const version of ["v1","v2"])for(const build of ["b1","b2"])for(const kem of ["hybrid","pq","classical"])for(const auth of ["hybrid","pq","classical"])for(const receipt of [false,true])for(const connection of [false,true]){
    const e={provider,version,build,kem,auth,receipt,connection};
    const expected=receipt&&connection&&good.has([p,provider,version,build,kem,auth].join("|"));
    if(accept(p,e,null)!==expected)throw Error("oracle mismatch");
    cases++;allowed+=Number(expected);
    for(const m of mutants)if(accept(p,e,m)!==expected)killed[m]++;
  }
  if(cases!==1296||allowed!==5||Object.values(killed).some(n=>n===0))throw Error("coverage failure");
  return {cases,allowed,denied:cases-allowed,killed};
}
console.log(JSON.stringify(run()));
