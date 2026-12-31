// Portable reference: two execution contexts, bounded reentrant I/O depth <=2.
// Not a JVM lock-memory-model or transport integration proof. Progress is existential:
// external retirement can finish if admitted I/O returns. No timeout/liveness promise.
// Self-retirement of the currently executing logical holder must fail, not wait.
// Derived from historical Java #2443 isolated class execution; no spec ratification.
function explore(mode="correct"){
 const initial={depth:[0,0],pending:-1,released:false};
 // pending -1 = no revocation, 2 = independent supervisor, 0/1 = blocked self-revoker.
 const key=s=>JSON.stringify(s);
 const queue=[initial],seen=new Map([[key(initial),0]]),edges=[],parent=[null];
 let bad=null,denials=0,external=0,nested=0;
 for(let i=0;i<queue.length;i++){
  const s=queue[i],total=s.depth[0]+s.depth[1];
  const next=[];
  if(s.released&&total!==0&&!bad)bad={reason:"physical-release-with-active-io",state:s,index:i};
  if(s.released)continue;
  if(s.pending===-1){
   next.push(["external-retire",{...s,pending:2,released:mode==="premature-release"||total===0}]);external++;
  }
  for(let k=0;k<2;k++){
   if(s.depth[k]>0){
    if(s.pending===-1){
     if(mode==="self-wait")next.push(["self-retire-"+k,{...s,pending:k}]);
     else {next.push(["self-retire-denied-"+k,s]);denials++;}
    }
    if(s.pending!==k){const depth=s.depth.slice();depth[k]--;next.push(["io-end-"+k,{...s,depth,released:s.pending===2&&depth[0]+depth[1]===0}]);}
   }
   if(s.depth[k]<2&&(s.pending===-1||s.depth[k]>0&&s.pending!==k)){
    const depth=s.depth.slice();depth[k]++;next.push(["io-begin-"+k,{...s,depth}]);if(s.depth[k]>0)nested++;
   }
  }
  for(const [action,n] of next){
   const id=key(n);if(!seen.has(id)){seen.set(id,queue.length);parent.push({prev:i,action});queue.push(n);}
   edges.push([i,seen.get(id)]);
  }
 }
 const canRelease=new Set(queue.map((s,i)=>s.released?i:-1).filter(i=>i>=0));let changed=true;
 while(changed){changed=false;for(const [a,b] of edges)if(canRelease.has(b)&&!canRelease.has(a)){canRelease.add(a);changed=true;}}
 const stuck=queue.findIndex((s,i)=>s.pending!==-1&&!s.released&&!canRelease.has(i));
 if(stuck>=0&&!bad)bad={reason:"retirement-no-drain-path",state:queue[stuck],index:stuck};
 if(bad){let i=bad.index,trace=[];while(parent[i]){trace.push(parent[i].action);i=parent[i].prev;}bad.trace=trace.reverse();delete bad.index;}
 return {states:queue.length,edges:edges.length,denials,external,nested,drainable:canRelease.size,violation:bad};
}
const correct=explore(),mutants=[explore("self-wait"),explore("premature-release")];
if(correct.violation||!correct.denials||!correct.external||!correct.nested||mutants.some(x=>!x.violation))throw Error("failed controls");
console.log(JSON.stringify({correct,mutants}));
console.log("LEASE_SELF_RETIREMENT_REFERENCE_ONLY_PASS mutations=2");
