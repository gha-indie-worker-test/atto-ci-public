// Abstract contextual-summary rank reference; not compiler execution or normative recursion semantics.
function runContextRankReference(){
  const n=3, ctxs=2, nodes=n*ctxs;
  function signatureOracle(edges,limit){
    function visit(v,path){if(path.includes(v)||path.length>=limit)return false;return edges[v].every(w=>visit(w,[...path,v]));}
    return edges.every((_,v)=>visit(v,[]));
  }
  function contextualAdmission(edges,flip,order,limit,mutant=false){
    const active=new Set(), memo=new Map();
    function visit(v,c){
      if(active.has(v))throw Error("signature recursion");
      const k=ctxs*v+c;
      if(memo.has(k)){
        const h=memo.get(k);
        if(!mutant&&active.size+h>limit)throw Error("cached prefix");
        return h;
      }
      if(active.size>=limit)throw Error("height");
      active.add(v);
      try{
        let h=1;
        for(const w of edges[v]){
          const narrow=(c+((flip>>w)&1))%ctxs;
          h=Math.max(h,1+visit(w,0),1+visit(w,narrow));
        }
        memo.set(k,h);return h;
      }finally{active.delete(v);}
    }
    try{for(const k of order)visit(Math.floor(k/ctxs),k%ctxs);return true;}catch{return false;}
  }
  const orders=[];
  for(let rotation=0;rotation<nodes;rotation++)for(const reverse of [false,true]){
    const order=Array.from({length:nodes},(_,i)=>(i+rotation)%nodes);
    orders.push(reverse?order.reverse():order);
  }
  let cases=0,accepted=0,rejected=0,mutantMismatch=0;
  for(let mask=0;mask<2**(n*n);mask++){
    const edges=Array.from({length:n},(_,v)=>Array.from({length:n},(_,w)=>w).filter(w=>mask&(1<<(n*v+w))));
    for(let flip=0;flip<2**n;flip++)for(let limit=1;limit<=n;limit++){
      const expect=signatureOracle(edges,limit);
      for(const order of orders){
        cases++;
        if(expect)accepted++;else rejected++;
        if(contextualAdmission(edges,flip,order,limit)!==expect)throw Error("context/reference mismatch");
        if(contextualAdmission(edges,flip,order,limit,true)!==expect)mutantMismatch++;
      }
    }
  }
  if(!accepted||!rejected||!mutantMismatch)throw Error("vacuous controls");
  // A narrower context cannot make a self-call a nonrecursive call.
  if(contextualAdmission([[0],[],[]],1,[1,0,2,3,4,5],3))throw Error("context-changing recursion");
  return {cases,accepted,rejected,mutantMismatch,contextChangingRecursionRejected:true};
}
console.log(JSON.stringify(runContextRankReference()));
