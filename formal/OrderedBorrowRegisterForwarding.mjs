// Abstract ordered register forwarding, not compiler refinement.
function verify(){
  const counts={mappings:0,identityMappings:0,nonidentityMappings:0,aliasStates:0,equivalentAliasStates:0,unsafeAliasStates:0,distinctWitnesses:0};
  const eq=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
  // All source-index maps, not merely permutations: duplicates are legal reads.
  for(let n=1;n<=6;n++){
    const map=Array(n).fill(0);
    function visit(i){
      if(i<n){for(let j=0;j<n;j++){map[i]=j;visit(i+1);}return;}
      counts.mappings++;
      const admitted=map.every((v,j)=>v===j);
      counts[admitted?"identityMappings":"nonidentityMappings"]++;
      // Distinct values can be represented by distinct aligned, in-range u32 offsets.
      const distinct=Array.from({length:n},(_,j)=>8*(j+1));
      const baseline=map.map(j=>distinct[j]);
      const optimized=distinct.slice();
      if(admitted!==eq(baseline,optimized))throw Error("positional identity completeness");
      if(!admitted)counts.distinctWitnesses++;
      // Enumerate every alias pattern over two objects. Equality in a sampled
      // alias state does NOT justify globally erasing a nonidentity mapping.
      for(let mask=0;mask<1<<n;mask++){
        const incoming=Array.from({length:n},(_,j)=>(mask&(1<<j))?16:8);
        const expected=map.map(j=>incoming[j]);
        const forwarded=incoming.slice();
        const equal=eq(expected,forwarded);
        counts.aliasStates++;
        counts[equal?"equivalentAliasStates":"unsafeAliasStates"]++;
        if(admitted&&!equal)throw Error("unsound zero-move mapping");
      }
    }
    visit(0);
  }
  if(counts.mappings!==50069||counts.identityMappings!==6||counts.distinctWitnesses!==50063||counts.unsafeAliasStates===0)throw Error("coverage");
  // Separate frame and ABI assumptions. Physical identity never grants authority.
  const checks=["live","sameDomain","sameAbi","frameFree","cleanupFree","noClobber","locationIdentity"];
  const valid=p=>checks.every(k=>p[k]===true);
  const good=Object.fromEntries(checks.map(k=>[k,true]));
  if(!valid(good)||checks.some(k=>valid({...good,[k]:false})))throw Error("missing guard");
  return counts;
}
console.log(JSON.stringify(verify()));
