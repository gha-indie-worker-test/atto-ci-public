// Finite reference model, not production MIR extraction or physical placement proof.
// For any finite graph, each node's may-set increases at most once per bit.
// Soundness: each propagated bit follows a path from a seed. Completeness:
// after convergence every edge is closed; induction on path length gives
// every reachable seed bit. Recursion cycles without seeds create no demand.
// UNKNOWN is scope-wide for incomplete input and cannot authorize placement.
// Run: node formal/closure-transitive-capture-v1.mjs
function verifyTransitiveCaptureSummaries() {
  // Three abstract nodes: caller/callee capture places or closure environments.
  // RET and SUSP are independent may-demands; UNKNOWN is a completeness fence.
  // Only checked retention edges propagate demand. Copying a scalar does not.
  const N=3, RET=1, SUSP=2, UNKNOWN=4;
  function solve(graph, roots, complete, copy, mutant=0) {
    const out=roots.map(x=>x|(!complete&&mutant!==4?UNKNOWN:0));
    const edges=graph|(mutant===3?copy:0);
    for(let pass=0;pass<=N*3;pass++){
      let changed=false;
      for(let a=0;a<N;a++)for(let b=0;b<N;b++){
        if(!(edges&(1<<(a*N+b))))continue;
        const from=mutant===2?b:a,to=mutant===2?a:b;
        const next=mutant===5?out[from]:out[to]|out[from];
        if(next!==out[to]){out[to]=next;changed=true;}
      }
      if(!changed||mutant===1)return out;
    }
    if(mutant===5)return out; // deliberately non-monotone control may oscillate
    throw Error("monotone bound exceeded");
  }
  function oracle(graph,roots,complete) {
    const result=Array(N).fill(complete?0:UNKNOWN);
    for(let root=0;root<N;root++){
      const seen=new Set([root]), queue=[root];
      for(let i=0;i<queue.length;i++){
        const a=queue[i];
        result[a]|=roots[root];
        for(let b=0;b<N;b++)if((graph&(1<<(a*N+b)))&&!seen.has(b)){
          seen.add(b);queue.push(b);
        }
      }
    }
    return result;
  }
  const equal=(a,b)=>a.every((x,i)=>x===b[i]);
  const failures=Array(5).fill(0),witnesses=Array(5).fill(null);
  let cases=0,unknownCases=0;
  for(let g=0;g<512;g++)for(let r=0;r<64;r++)for(const complete of [false,true]){
    const roots=[r&3,(r>>2)&3,(r>>4)&3];
    const copy=(~g&511)&-(~g&511); // one absent retention edge used as a value-copy control
    const want=oracle(g,roots,complete),got=solve(g,roots,complete,copy);
    if(!equal(got,want))throw Error(JSON.stringify({g,roots,complete,got,want}));
    if(!complete){if(got.some(x=>!(x&UNKNOWN)))throw Error("unknown lost");unknownCases++;}
    cases++;
    for(let m=1;m<=5;m++){
      const bad=solve(g,roots,complete,copy,m);
      if(!equal(bad,want)){failures[m-1]++;witnesses[m-1]??={g,roots,complete,copy,want,bad};}
    }
  }
  const edge=(a,b)=>1<<(a*N+b);
  const check=(g,r,c,w)=>{if(!equal(solve(g,r,c,0),w))throw Error("explicit witness mismatch");};
  check(edge(2,1)|edge(1,0),[0,0,RET],true,[RET,RET,RET]);
  check(edge(0,1)|edge(1,0)|edge(1,2),[RET,SUSP,0],true,[3,3,3]);
  check(edge(0,1)|edge(1,0),[0,0,0],true,[0,0,0]);
  check(edge(0,1),[RET,0,0],false,[5,5,4]);
  if(cases!==65536||failures.some(x=>x===0))throw Error("vacuous test");
  return {cases,unknownCases,explicit:4,mutants:failures,witnesses};
}
console.log(JSON.stringify(verifyTransitiveCaptureSummaries()));
