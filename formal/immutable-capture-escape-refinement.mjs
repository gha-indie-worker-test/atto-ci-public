// Finite abstract escape reachability model. All alias/value-flow edges and sink annotations must be supplied soundly by a compiler. Not a production escape-analysis proof.
const report=(function escapeRefinement(){
 const n=4,edges=[];
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(i!==j)edges.push([i,j]);
 let checks=0,escaping=0,local=0;
 const mutations=new Map([["direct-only",null],["reversed-edge",null],["ignore-suspend",null],["ignore-unknown",null]]);
 for(let bits=0;bits<(1<<edges.length);bits++){
  const adj=Array.from({length:n},()=>[]);
  const reach=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j));
  for(let k=0;k<edges.length;k++)if(bits&(1<<k)){const [a,b]=edges[k];adj[a].push(b);reach[a][b]=true;}
  for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)reach[i][j] ||= reach[i][k]&&reach[k][j];
  for(const sinkKind of ["return/store","suspend","unknown-call"]){
   for(let mask=0;mask<(1<<n);mask++){
    // Reverse fixed point: a value escapes if any flow successor escapes.
    const work=[...Array(n).keys()].filter(i=>mask&(1<<i)),marked=new Set(work);
    for(let i=0;i<work.length;i++)for(let predecessor=0;predecessor<n;predecessor++){
      if(!marked.has(predecessor)&&adj[predecessor].includes(work[i])){marked.add(predecessor);work.push(predecessor);}
    }
    for(let root=0;root<n;root++){
      const expected=reach[root].some((v,i)=>v&&!!(mask&(1<<i)));
      if(marked.has(root)!==expected)throw Error("escape reachability mismatch");
      checks++;if(expected)escaping++;else local++;
      const altered={
       "direct-only":!!(mask&(1<<root))||adj[root].some(v=>!!(mask&(1<<v))),
       "reversed-edge":reach.some((r,i)=>r[root]&&!!(mask&(1<<i))),
       "ignore-suspend":sinkKind==="suspend"?false:marked.has(root),
       "ignore-unknown":sinkKind==="unknown-call"?false:marked.has(root)
      };
      for(const [m,c] of mutations)if(!c&&altered[m]!==expected)mutations.set(m,{bits,root,mask,sinkKind,expected,actual:altered[m]});
    }
   }
  }
 }
 if([...mutations.values()].some(c=>!c))throw Error("undetected mutation");
 return {nodes:n,graphs:1<<edges.length,checks,escaping,local,mutations:[...mutations].map(([rule,counterexample])=>({rule,counterexample}))};
})();
console.log(JSON.stringify(report,null,2));
