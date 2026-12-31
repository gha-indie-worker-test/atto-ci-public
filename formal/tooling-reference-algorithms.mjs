// Abstract bounded reference algorithms; not a Rust implementation or compiler refinement proof.
// Seven integers, all nonempty intervals, three graph vertices (all directed edges), one four-node mutant witness.
// Independent exhaustive enumeration and Floyd-Warshall shortest-distance oracle.
// Run: node formal/tooling-reference-algorithms.mjs
function verifyToolingAlgorithms(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const vals=Array.from({length:7},(_,i)=>i-3);
 const intervals=vals.flatMap(a=>vals.filter(b=>b>=a).map(b=>[a,b]));
 let intervalCases=0, endpointMutants=0, boundaryCases=0, missingCutoffMutants=0, graphCases=0, startMutants=0;
 for(const [a,b] of intervals)for(const [c,d] of intervals)for(const [e,f] of intervals){
   const expected=vals.filter(x=>a<=x&&x<=b).every(x=>vals.filter(y=>c<=y&&y<=d).every(y=>e<=x+y&&x+y<=f));
   const endpoints=e<=a+c&&b+d<=f;
   assert(expected===endpoints,"interval equivalence");
   if((e<=a+c&&a+c<=f)!==expected)endpointMutants++;
   intervalCases++;
 }
 for(const [lo,hi] of intervals)for(const t of vals){
   const domain=vals.filter(x=>lo<=x&&x<=hi);
   const sample=[...new Set([lo,hi,t-1,t,t+1])].filter(x=>lo<=x&&x<=hi);
   const variants=[x=>x<=t,x=>x>=t,x=>false];
   for(const v of variants){
     const killed=xs=>xs.some(x=>v(x)!==(x<t));
     assert(killed(domain)===killed(sample),"boundary mutation completeness");
     if(killed(domain)!==killed(sample.filter(x=>x!==t)))missingCutoffMutants++;
     boundaryCases++;
   }
 }
 function search(adj,root,unsafe,mode){
   const q=[[root]],seen=new Set([root]);
   while(q.length){
     const path=mode==="dfs"?q.pop():q.shift(),v=path[path.length-1];
     if((unsafe&(1<<v))&&!(mode==="skip-root"&&path.length===1))return path;
     for(const w of adj[v])if(!seen.has(w)){seen.add(w);q.push([...path,w])}
   }
   return null;
 }
 const n=3;
 for(let mask=0;mask<1<<(n*n);mask++){
   const adj=Array.from({length:n},(_,a)=>Array.from({length:n},(_,b)=>b).filter(b=>mask&(1<<(a*n+b))));
   const dist=adj.map((xs,a)=>Array.from({length:n},(_,b)=>a===b?0:xs.includes(b)?1:Infinity));
   for(let k=0;k<n;k++)for(let a=0;a<n;a++)for(let b=0;b<n;b++)dist[a][b]=Math.min(dist[a][b],dist[a][k]+dist[k][b]);
   for(let root=0;root<n;root++)for(let unsafe=0;unsafe<1<<n;unsafe++){
     const want=Math.min(Infinity,...dist[root].filter((_,v)=>unsafe&(1<<v)));
     const check=path=>path===null?want===Infinity:path[0]===root&&(unsafe&(1<<path[path.length-1]))!==0&&path.length-1===want&&path.slice(1).every((v,i)=>adj[path[i]].includes(v));
     assert(check(search(adj,root,unsafe,"bfs")),"shortest witness equivalence");
     if(!check(search(adj,root,unsafe,"skip-root")))startMutants++;
     graphCases++;
   }
 }
 const witnessGraph=[[1,2],[],[3],[]],unsafe=(1<<1)|(1<<3);
 const shortest=search(witnessGraph,0,unsafe,"bfs"),longer=search(witnessGraph,0,unsafe,"dfs");
 assert(JSON.stringify(shortest)==="[0,1]"&&JSON.stringify(longer)==="[0,2,3]","DFS witness absent");
 const r={intervalCases,boundaryCases,graphCases,endpointMutants,missingCutoffMutants,startMutants,dfsCounterexample:{shortest,longer}};
 assert([intervalCases,boundaryCases,graphCases,endpointMutants,missingCutoffMutants,startMutants].every(x=>x>0),"missing coverage or mutant");return r;
}
console.log(JSON.stringify(verifyToolingAlgorithms()));
