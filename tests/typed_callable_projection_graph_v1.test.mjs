// Exhaustive four-node static projection dependency graph reference check.
// This abstracts checked type dependencies, not parsing, inference, or lowering.
import test from 'node:test';
import assert from 'node:assert/strict';

function checkProjectionGraphs() {
  const n=4, limit=1<<(n*n);
  let cases=0,accepted=0,rejected=0,unreachableCycles=0;
  const results=['int','Task<int>','borrow<int>','Option<String>'];
  function project(edges,root){
    const color=Array(n).fill(0), memo=Array(n);
    function visit(u){
      if(color[u]===1)throw new Error('cycle');
      if(color[u]===2)return memo[u];
      color[u]=1;
      for(let v=0;v<n;v++)if(edges[u]&(1<<v))visit(v);
      color[u]=2; return memo[u]=results[u];
    }
    return visit(root);
  }
  for(let mask=0;mask<limit;mask++){
    const edges=Array.from({length:n},(_,i)=>(mask>>(n*i))&15);
    // Independent oracle: transitive closure of nonempty paths, not DFS.
    const reachable=edges.slice();
    for(let k=0;k<n;k++)for(let i=0;i<n;i++)if(reachable[i]&(1<<k))reachable[i]|=reachable[k];
    const cyclic=reachable.reduce((m,row,i)=>m|((row&(1<<i))?1<<i:0),0);
    for(let root=0;root<n;root++){
      cases++;
      const expectedCycle=!!((reachable[root]|(1<<root))&cyclic);
      let actual,threw=false;
      try{actual=project(edges,root)}catch(e){if(e.message!=='cycle')throw e;threw=true}
      if(threw!==expectedCycle)throw new Error('cycle classification mismatch');
      if(threw){rejected++}else{
        if(actual!==results[root])throw new Error('result identity lost');
        accepted++;
        if(cyclic)unreachableCycles++;
      }
    }
  }
  return {graphs:limit,cases,accepted,rejected,unreachableCycles};
}

test('ReturnOf dependency cycle detection agrees with transitive closure', () => {
  assert.deepEqual(checkProjectionGraphs(), {"graphs":65536,"cases":262144,"accepted":20732,"rejected":241412,"unreachableCycles":18560});
});
