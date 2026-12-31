// Bounded, source-free control-flow abstraction; not production compiler extraction.
// Reachability precedes removing effective checkpoints; syntactic awaits are not automatically effective.
function verifyCheckpointGraphs(){
 const n=3,N=1<<n;let cases=0,accepted=0,rejected=0,maxGap=0;
 function check(adj,checkpoint){
   let reachable=1,prior=0;
   while(reachable!==prior){prior=reachable;for(let i=0;i<n;i++)if(prior&(1<<i))reachable|=adj[i];}
   const ordinary=reachable&~checkpoint;
   const closure=adj.map((a,i)=>ordinary&(1<<i)?a&ordinary:0);
   for(let k=0;k<n;k++)for(let i=0;i<n;i++)if(closure[i]&(1<<k))closure[i]|=closure[k];
   const cyclic=closure.some((x,i)=>x&(1<<i));
   let frontier=ordinary,gap=0;
   while(frontier&&gap<=n){gap++;let next=0;for(let i=0;i<n;i++)if(frontier&(1<<i))next|=adj[i]&ordinary;frontier=next;}
   if(cyclic!==(gap>n))throw Error("independent path/closure mismatch");
   return {cyclic,gap};
 }
 for(let g=0;g<(1<<(n*n));g++){
   const adj=Array.from({length:n},(_,i)=>(g>>(i*n))&(N-1));
   for(let checkpoint=0;checkpoint<N;checkpoint++){
     const r=check(adj,checkpoint);cases++;if(r.cyclic)rejected++;else{accepted++;maxGap=Math.max(maxGap,r.gap);}
   }
 }
 const controls=[
  ["reachable loop after effective checkpoint",[2,4,4],1,true],
  ["always-ready await is not a checkpoint",[2,2,0],0,true],
  ["unreachable cycle",[0,2,0],0,false],
  ["actual budget checkpoint breaks loop",[2,1,0],2,false],
  ["recursive self-loop without checkpoint",[1,0,0],0,true],
  ["cycle bypassing checkpoint",[6,1,4],2,true]
 ];
 for(const [name,adj,mask,expected] of controls)if(check(adj,mask).cyclic!==expected)throw Error(name);
 return {cases,accepted,rejected,maxGap,controls:controls.length};
}
const result=verifyCheckpointGraphs();
if(JSON.stringify(result)!==JSON.stringify({"cases":4096,"accepted":2077,"rejected":2019,"maxGap":3,"controls":6}))throw Error('receipt changed');
console.log(JSON.stringify(result));
