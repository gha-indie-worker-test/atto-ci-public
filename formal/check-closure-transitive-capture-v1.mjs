// Finite capture graph model. Each directed edge is a retained strong capture.
// Four nodes, root 0, arbitrary cycles; each node is owned, short-lived, or a loan.
// Placement is allowed only if every reachable node satisfies destination lifetime.
// This is not a production ownership checker or weak-reference/cycle reclamation proof.
function verify(){
 const edges=[];
 for(let a=0;a<4;a++)for(let b=0;b<4;b++)if(a!==b)edges.push([a,b]);
 const kinds=["owned","short","loan"];
 let cases=0,accepted=0,cycleGraphs=0;
 const mutants={directOnly:0,ignoreLoan:0,ignoreShort:0,rejectUnreachable:0};
 for(let mask=0;mask<1<<edges.length;mask++){
  const adj=Array.from({length:4},()=>[]);
  for(let e=0;e<edges.length;e++)if(mask&(1<<e))adj[edges[e][0]].push(edges[e][1]);
  const reachable=new Set([0]),queue=[0];
  for(let i=0;i<queue.length;i++)for(const v of adj[queue[i]])if(!reachable.has(v)){reachable.add(v);queue.push(v)}
  // Independent Boolean transitive closure, including zero-length paths.
  const closure=Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>i===j||adj[i].includes(j)));
  for(let k=0;k<4;k++)for(let i=0;i<4;i++)for(let j=0;j<4;j++)closure[i][j] ||= closure[i][k]&&closure[k][j];
  if(adj.some((a,i)=>a.some(j=>closure[j][i])))cycleGraphs++;
  for(let code=0;code<81;code++){
   let rem=code;const kind=Array.from({length:4},()=>{const k=kinds[rem%3];rem=Math.floor(rem/3);return k});
   for(const destination of ["sameInvocation","persistent"]){
    const legal=k=>destination==="sameInvocation"||k==="owned";
    const got=[...reachable].every(i=>legal(kind[i]));
    const expected=closure[0].every((r,i)=>!r||legal(kind[i]));
    if(got!==expected)throw Error(JSON.stringify({mask,code,destination}));
    cases++;if(got)accepted++;
    if([0,...adj[0]].every(i=>legal(kind[i]))!==got)mutants.directOnly++;
    if([...reachable].every(i=>kind[i]==="loan"||legal(kind[i]))!==got)mutants.ignoreLoan++;
    if([...reachable].every(i=>kind[i]==="short"||legal(kind[i]))!==got)mutants.ignoreShort++;
    if(kind.every(legal)!==got)mutants.rejectUnreachable++;
   }
  }
 }
 for(const [k,n] of Object.entries(mutants))if(!n)throw Error("surviving "+k);
 return {cases,accepted,cycleGraphs,mutants};
}
console.log(JSON.stringify(verify()));
