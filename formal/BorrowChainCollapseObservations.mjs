// Finite reference model: no production compiler or ABI proof.
function verify(){
  // Four bounded helper nodes; target 4 denotes a checked leaf. Each node
  // may have an observable entry/exit obligation or an unproven dynamic edge.
  const N=4,leaf=4;
  const kinds=["pure","trace","cleanup","dynamic"];
  const min=-(1n<<63n),max=(1n<<63n)-1n;
  function interpret(next,kind,x,y,budget) {
    const trace=[], seen=new Set();
    let n=0,depth=0;
    const cleanup=[];
    while(n!==leaf){
      if(seen.has(n))return {out:"cycle",depth,trace};
      if(depth>=budget)return {out:"budget",depth,trace};
      seen.add(n);depth++;
      if(kind[n]==="dynamic")return {out:"unresolved",depth,trace};
      if(kind[n]==="trace")trace.push("trace:"+n);
      if(kind[n]==="cleanup")cleanup.push(n);
      n=next[n];
    }
    if(depth>=budget)return {out:"budget",depth,trace};
    depth++;
    const sum=x+y;
    const out=sum<min||sum>max?"overflow":String(sum);
    for(const n of cleanup.reverse())trace.push("cleanup:"+n);
    return {out,depth,trace};
  }
  function plan(next,kind,budget,mutation=""){
    let n=0,depth=0,visited=0;
    while(n!==leaf){
      const bit=1<<n;
      if(visited&bit)return null;
      visited|=bit;
      if(kind[n]!=="pure"&&mutation!==kind[n])return null;
      depth++;n=next[n];
    }
    depth++; // logical leaf invocation must still count
    if(depth>budget&&mutation!=="budget")return null;
    return {depth};
  }
  function collapse(p,x,y){
    const sum=x+y;
    return {out:sum<min||sum>max?"overflow":String(sum),depth:p.depth,trace:[]};
  }
  const eq=(a,b)=>a.out===b.out&&a.depth===b.depth&&a.trace.join("|")===b.trace.join("|");
  const counts={graphs:0,observations:0,eligible:0,rejected:0,overflowPreserved:0,mutants:{trace:0,cleanup:0,dynamic:0,budget:0}};
  for(let g=0;g<5**N;g++){
    let a=g;const next=Array.from({length:N},()=>{const n=a%5;a=Math.floor(a/5);return n;});
    for(let k=0;k<4**N;k++){
      let a=k;const kind=Array.from({length:N},()=>{const n=a%4;a=Math.floor(a/4);return kinds[n];});
      counts.graphs++;
      for(const budget of [1,3,5])for(const [x,y] of [[20n,22n],[max,1n],[min,-1n]]){
        counts.observations++;
        const baseline=interpret(next,kind,x,y,budget);
        const candidate=plan(next,kind,budget);
        if(candidate){
          counts.eligible++;
          if(!eq(baseline,collapse(candidate,x,y)))throw Error("non-equivalent collapse");
          if(baseline.out==="overflow")counts.overflowPreserved++;
        }else counts.rejected++;
        for(const mutation of ["trace","cleanup","dynamic","budget"]){
          const bad=plan(next,kind,budget,mutation);
          if(bad&&!eq(baseline,collapse(bad,x,y)))counts.mutants[mutation]++;
        }
      }
    }
  }
  if(counts.graphs!==160000||counts.observations!==1440000||counts.eligible+counts.rejected!==counts.observations||counts.overflowPreserved===0||Object.values(counts.mutants).some(n=>n===0))throw Error("coverage");
  return counts;
}
console.log(JSON.stringify(verify()));
