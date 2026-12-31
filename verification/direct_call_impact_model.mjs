// Finite abstract closure model; incomplete observed graph cannot justify test exclusion.
function verifyImpactModel() {
  const need=(p,m)=>{if(!p)throw Error(m)};
  const n=4, all=(1<<n)-1, pairs=[];
  for(let a=0;a<n;a++)for(let b=0;b<n;b++)if(a!==b)pairs.push([a,b]);
  let cases=0, oneHopMutants=0, reversedMutants=0, monotonicChecks=0;
  function backward(edges, changed){
    let impacted=changed;
    for(let k=0;k<n;k++){
      let next=impacted;
      for(const [a,b] of edges)if(impacted&(1<<b))next|=1<<a;
      if(next===impacted)return impacted;
      impacted=next;
    }
    return impacted;
  }
  for(let mask=0;mask<1<<pairs.length;mask++){
    const edges=pairs.filter((_,i)=>mask&(1<<i));
    const reach=Array.from({length:n},(_,i)=>1<<i);
    for(const [a,b] of edges)reach[a]|=1<<b;
    // Independent all-pairs reachability oracle.
    for(let k=0;k<n;k++)for(let i=0;i<n;i++)if(reach[i]&(1<<k))reach[i]|=reach[k];
    const rev=edges.map(([a,b])=>[b,a]);
    for(let changed=0;changed<=all;changed++){
      let expected=0, oneHop=changed;
      for(let i=0;i<n;i++)if(reach[i]&changed)expected|=1<<i;
      const result=backward(edges,changed);
      need(result===expected,"impact closure mismatch");
      need((result&changed)===changed,"lost changed node");
      need(backward(edges,result)===result,"non-idempotent closure");
      for(const [a,b] of edges)if(changed&(1<<b))oneHop|=1<<a;
      if(oneHop!==expected)oneHopMutants++;
      if(backward(rev,changed)!==expected)reversedMutants++;
      for(let i=0;i<n;i++)if(!(changed&(1<<i))){
        const extended=backward(edges,changed|1<<i);
        need((result&extended)===result,"nonmonotonic impact");
        monotonicChecks++;
      }
      cases++;
    }
  }
  need(oneHopMutants>0&&reversedMutants>0,"mutations not detected");
  return {graphs:1<<pairs.length,cases,monotonicChecks,oneHopMutants,reversedMutants};
}
console.log('IMPACT_MODEL '+JSON.stringify(verifyImpactModel()));
