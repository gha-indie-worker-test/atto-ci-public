// Source-free finite exhaustive check of an abstract three-node call graph.
// Not a parser/typechecker proof; ignores other effects, captures, dynamic dispatch and runtime parking.
function checkColorModel(){
  const n=3,bit=(v,i)=>((v>>>i)&1)!==0;
  const edges=(g,i,j)=>bit(g,i*n+j);
  function violation(g,local,declared){
    for(let i=0;i<n;i++){
      if(bit(declared,i))continue;
      if(bit(local,i))return {kind:"explicit-await",node:i};
      for(let j=0;j<n;j++)if(edges(g,i,j)&&bit(declared,j))return {kind:"callee-color",node:i,target:j};
    }
    return null;
  }
  function reach(g,start){
    const seen=new Set([start]),queue=[start];
    for(let k=0;k<queue.length;k++)for(let j=0;j<n;j++)if(edges(g,queue[k],j)&&!seen.has(j)){seen.add(j);queue.push(j);}
    return seen;
  }
  let graphs=0,admitted=0,rejected=0,checkedRoots=0;
  for(let g=0;g<(1<<(n*n));g++)for(let l=0;l<(1<<n);l++)for(let d=0;d<(1<<n);d++){
    graphs++;
    if(violation(g,l,d)){rejected++;continue;}
    admitted++;
    for(let i=0;i<n;i++)if(!bit(d,i)){
      checkedRoots++;
      for(const v of reach(g,i))if(bit(l,v)||bit(d,v))throw Error("N admits reachable explicit suspension or S callable");
    }
  }
  // These examples deliberately distinguish declared may-suspend effect
  // from actual body effects, including an S callable with no await.
  const mutants=[
    {name:"erase-ready-await",g:0,l:1,d:0},
    {name:"infer-color-from-empty-body",g:2,l:0,d:2},
    {name:"silently-recolor-named-N",g:0,l:1,d:0}
  ];
  for(const m of mutants)if(!violation(m.g,m.l,m.d))throw Error("missed negative "+m.name);
  // Complete 2x2 join table plus monotonic widening over the two-color lattice.
  let joins=0,monotonic=0;
  for(const a of [0,1])for(const b of [0,1]){
    const j=a|b;joins++;
    if(j<a||j<b||(j!==0&&j!==1))throw Error("invalid join");
    for(const upperA of [0,1])for(const upperB of [0,1])if(a<=upperA&&b<=upperB){
      monotonic++;
      if(j>(upperA|upperB))throw Error("nonmonotone join");
    }
  }
  return {nodes:n,graphs,admitted,rejected,checkedRoots,joinCases:joins,monotonicCases:monotonic,negativeWitnesses:mutants.map(m=>({name:m.name,violation:violation(m.g,m.l,m.d)}))};
}
console.log(JSON.stringify(checkColorModel(),null,2));
