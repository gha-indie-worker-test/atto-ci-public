// Abstract portable call-rank reference; no compiler execution.
function runReference(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 function validGraph(g){
  if(!Array.isArray(g)||g.length<1||g.length>100000)return false;
  let total=0;
  for(let v=0;v<g.length;v++){
   if(!Object.hasOwn(g,v)||!Array.isArray(g[v]))return false;
   const edges=g[v];total+=edges.length;if(total>1000000)return false;
   for(let j=0;j<edges.length;j++){
    const w=edges[j];if(!Object.hasOwn(edges,j)||!Number.isSafeInteger(w)||w<0||w>=g.length)return false;
   }
  }return true;
 }
 function certificate(g){
  if(!validGraph(g))return null;
  const n=g.length,remaining=new Int32Array(n),rank=new Int32Array(n).fill(1),reverse=Array.from({length:n},()=>[]);
  for(let v=0;v<n;v++){remaining[v]=g[v].length;for(const w of g[v])reverse[w].push(v);}
  const queue=[];for(let v=0;v<n;v++)if(remaining[v]===0)queue.push(v);
  for(let i=0;i<queue.length;i++){const w=queue[i];for(const v of reverse[w]){rank[v]=Math.max(rank[v],1+rank[w]);if(--remaining[v]===0)queue.push(v);}}
  return queue.length===n?Array.from(rank):null;
 }
 function oracle(g){let cycle=false;function walk(v,seen){if(seen.has(v)){cycle=true;return 0;}const s=new Set(seen).add(v);let h=1;for(const w of g[v])h=Math.max(h,1+walk(w,s));return h;}let r=g.map((_,i)=>walk(i,new Set()));return cycle?null:r;}
 function validate(g,r,limit){
  if(!validGraph(g)||!Number.isSafeInteger(limit)||limit<1||!Array.isArray(r)||r.length!==g.length)return false;
  for(let v=0;v<r.length;v++)if(!Object.hasOwn(r,v)||!Number.isSafeInteger(r[v])||r[v]<1||r[v]>limit)return false;
  return g.every((edges,v)=>r[v]===1+edges.reduce((m,w)=>Math.max(m,r[w]),0));
 }
 let graphs=0,acyclic=0,cyclic=0,budgetChecks=0,mutants={allOne:0,ignoreUnreachable:0,omitPlusOne:0};
 for(let mask=0;mask<65536;mask++){
  const g=Array.from({length:4},(_,v)=>Array.from({length:4},(_,w)=>w).filter(w=>mask&(1<<(v*4+w))));
  const actual=certificate(g),expected=oracle(g);
  check(JSON.stringify(actual)===JSON.stringify(expected),"rank oracle mismatch");graphs++;
  if(actual){acyclic++;for(let limit=1;limit<=4;limit++){budgetChecks++;check(validate(g,actual,limit)===(Math.max(...expected)<=limit),"budget mismatch");}
   if(!validate(g,[1,1,1,1],4))mutants.allOne++;
   if(!validate(g,actual.map(x=>Math.max(1,x-1)),4))mutants.omitPlusOne++;
  } else {cyclic++;if(g[0].length===0)mutants.ignoreUnreachable++;}
 }
 // Independent verifier soundness/completeness: enumerate every possible
 // bounded certificate, not just the producer's own output.
 let forgedChecks=0,validCertificates=0;
 for(let mask=0;mask<512;mask++){
  const g=Array.from({length:3},(_,v)=>Array.from({length:3},(_,w)=>w).filter(w=>mask&(1<<(v*3+w))));
  const expected=oracle(g);
  for(let a=1;a<=3;a++)for(let b=1;b<=3;b++)for(let c=1;c<=3;c++){
   const r=[a,b,c],valid=expected!==null&&r.every((x,i)=>x===expected[i]);
   check(validate(g,r,3)===valid,"forged certificate accepted or valid rejected");forgedChecks++;if(valid)validCertificates++;
  }
 }
 const chain=Array.from({length:100000},(_,i)=>i===99999?[]:[i+1]),r=certificate(chain);
 check(r[0]===100000&&r[99999]===1&&validate(chain,r,100000)&&!validate(chain,r,99999),"long-chain boundary");
 const duplicate=[[1,1],[]];check(JSON.stringify(certificate(duplicate))==="[2,1]"&&validate(duplicate,[2,1],2),"duplicate edges do not add depth");
 const badGraphs=[[],null,{},Array(1),[Array(1)],[null],[[-1]],[[1]],[[0.5]],[[NaN]],[[Infinity]],[[0n]],[[true]],[[0,...Array(1000000).fill(0)]]];
 for(const g of badGraphs)check(certificate(g)===null&&!validate(g,[1],1),"malformed graph");
 const badRanks=[[],null,{},Array(1),[0],[-1],[1.5],[NaN],[Infinity],[1n],[true],["1"],[2]];
 for(const r of badRanks)check(!validate([[]],r,1),"malformed rank");
 const badLimits=[0,-1,0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"1",null];
 for(const l of badLimits)check(!validate([[]],[1],l),"malformed limit");
 check(!validate([],[],1),"empty graph accepted");check(!validate(Array(1),Array(1),1),"sparse graph accepted");
 check(Object.values(mutants).every(x=>x>0),"mutation missed");
 return {graphs,acyclic,cyclic,budgetChecks,mutants,longChain:100000,invalidEdges:5,forgedChecks,validCertificates,malformedControls:badGraphs.length+badRanks.length+badLimits.length+2};
}
console.log(JSON.stringify(runReference()));
