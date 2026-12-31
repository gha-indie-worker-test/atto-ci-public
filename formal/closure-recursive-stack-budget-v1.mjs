// Model only: frame costs are assumed positive, conservative, checked layout bounds.
// Depth is independently certified maximum active frames; 0 means no certificate.
// Non-tail calls only; incomplete dispatch is UNKNOWN, not a finite bound.
// Recurrence M(v,d)=cost(v)+max(0,M(c,d-1) for each callee c), M(v,1)=cost(v).
// Induction on d proves the maximum weight over all possible bounded call paths.
// Without a certificate, any reachable cycle prevents a finite upper bound in
// this abstraction. A complete acyclic graph has at most N active frames.
// Production obligations: account for alignment, outgoing arguments, spills,
// unwind, runtime frames, recursion proof, and target stack budget independently.
// Run: node formal/closure-recursive-stack-budget-v1.mjs
function verifyRecursiveStackBounds() {
  // Abstract positive frame costs, complete checked non-tail call graph.
  // A trusted depth certificate bounds *simultaneously active frames*, not calls.
  const N=3, edge=(g,a,b)=>Boolean(g&(1<<(3*a+b)));
  function bound(g,w,root,depth,complete,mut=0) {
    if(!complete&&mut!==1)return null;
    // No depth certificate: detect any reachable cycle using DFS colors.
    if(depth===0){
      const colors=Array(N).fill(0);
      function visit(a){if(colors[a]===1)return true;if(colors[a]===2)return false;colors[a]=1;
        for(let b=0;b<N;b++)if(edge(g,a,b)&&visit(b))return true;
        colors[a]=2;return false;}
      if(visit(root)&&mut!==2)return null;
      depth=N;
    }
    let prev=w.slice();
    for(let d=1;d<depth;d++){
      const next=w.map((cost,a)=>{
        let child=0;for(let b=0;b<N;b++)if(edge(g,a,b))child=Math.max(child,prev[b]);
        return mut===3?Math.max(cost,child):cost+child;
      });
      prev=next;
    }
    return mut===4?prev[root]-1:prev[root];
  }
  function oracle(g,w,root,depth,complete){
    if(!complete)return null;
    let max=0,cycle=false;
    function walk(a,path,sum){
      if(depth===0&&path.includes(a)){cycle=true;return;}
      const p=path.concat(a),value=sum+w[a];max=Math.max(max,value);
      if(depth!==0&&p.length===depth)return;
      for(let b=0;b<N;b++)if(edge(g,a,b))walk(b,p,value);
    }
    walk(root,[],0);return cycle?null:max;
  }
  let checks=0,finite=0,unknown=0,capacityChecks=0;
  const mutants=[0,0,0,0],witnesses=[null,null,null,null];
  for(let g=0;g<512;g++)for(let mask=0;mask<27;mask++){
    const w=[1+mask%3,1+Math.floor(mask/3)%3,1+Math.floor(mask/9)%3];
    for(let root=0;root<N;root++)for(let depth=0;depth<=4;depth++)for(const complete of [false,true]){
      const want=oracle(g,w,root,depth,complete),got=bound(g,w,root,depth,complete);
      if(got!==want)throw Error(JSON.stringify({g,w,root,depth,complete,want,got}));
      checks++;if(got===null)unknown++;else finite++;
      for(let budget=0;budget<=12;budget++){
        if((got!==null&&got<=budget)!==(want!==null&&want<=budget))throw Error("capacity");
        capacityChecks++;
      }
      for(let m=1;m<=4;m++){const bad=bound(g,w,root,depth,complete,m);if(bad!==want){mutants[m-1]++;witnesses[m-1]??={g,w,root,depth,complete,want,bad};}}
    }
  }
  if(checks!==414720||mutants.some(x=>x===0))throw Error("vacuous");
  return {checks,finite,unknown,capacityChecks,mutants,witnesses};
}
console.log(JSON.stringify(verifyRecursiveStackBounds()));
