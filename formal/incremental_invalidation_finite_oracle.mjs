// Bounded reference model, not a production compiler or an unbounded proof.
// Run: node formal/incremental_invalidation_finite_oracle.mjs
// Changed dependency edges, removed declarations, dynamic resolution, cache identity,
// and actual compiler integration are outside this model.
function verify() {
  // Finite reference model: edges caller -> dependency; edit sets include all changed declarations.
  const n=4, full=(1<<n)-1;
  const pairs=[]; for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(i!==j)pairs.push([i,j]);
  const require=(ok,msg)=>{if(!ok)throw Error(msg)};
  let graphs=0,cases=0,checks=0,mutantFailures=0;
  function closure(edges,edits,reverse=false,oneRound=false){
    let reached=edits;
    do {
      const old=reached;
      for(const [u,v] of (reverse?[...edges].reverse():edges))
        if((oneRound?edits:old)&(1<<v)) reached|=1<<u;
      if(oneRound||old===reached)return reached;
    }while(true);
  }
  for(let bits=0;bits<(1<<pairs.length);bits++){
    const edges=pairs.filter((_,i)=>bits&(1<<i));
    const reach=Array.from({length:n},(_,i)=>1<<i);
    for(const [u,v] of edges)reach[u]|=1<<v;
    // Independent all-pairs reachability oracle.
    for(let k=0;k<n;k++)for(let i=0;i<n;i++)if(reach[i]&(1<<k))reach[i]|=reach[k];
    graphs++;
    for(let edits=0;edits<=full;edits++){
      let expected=0;for(let i=0;i<n;i++)if(reach[i]&edits)expected|=1<<i;
      const actual=closure(edges,edits);
      require(actual===expected,"soundness/minimality");checks++;
      require((actual&edits)===edits,"reflexivity");checks++;
      require(closure(edges,edits,true)===actual,"edge order independence");checks++;
      require(closure(edges,actual)===actual,"idempotence");checks++;
      for(let i=0;i<n;i++){
        require((closure(edges,edits|(1<<i))&actual)===actual,"monotonicity");checks++;
      }
      if(closure(edges,edits,false,true)!==expected)mutantFailures++;
      cases++;
    }
  }
  require(mutantFailures>0,"one-round mutation was not detected");
  return {graphs,cases,checks,mutantFailures};
}
console.log(JSON.stringify(verify()));
