// Independent bounded reference model. Not an implementation or liveness proof.
function atomicWaitRetarget() {
  // Finite functional mandatory-wait graph. -1 denotes no mandatory producer.
  // A transaction replaces a set of edges simultaneously, or changes nothing.
  const assert=(p,m)=>{if(!p)throw Error(m)};
  const n=4;
  function acyclic(g) {
    const color=Array(n).fill(0);
    function visit(i) {
      if(i<0||color[i]===2)return true;
      if(color[i]===1)return false;
      color[i]=1;
      if(!visit(g[i]))return false;
      color[i]=2;
      return true;
    }
    return g.every((_,i)=>visit(i));
  }
  function oracle(g) {
    const reach=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>g[i]===j));
    for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)reach[i][j] ||= reach[i][k]&&reach[k][j];
    return !reach.some((r,i)=>r[i]);
  }
  function apply(g,epoch,edits,mutant="") {
    const next=g.slice(), seen=new Set();
    for(const [i,e,p] of edits) {
      if(!Number.isInteger(i)||i<0||i>=n||seen.has(i)||!Number.isInteger(p)||p< -1||p>=n)return {status:"invalid",graph:g};
      seen.add(i);
      if(e!==epoch[i]&&mutant!=="ignore-epoch")return {status:"stale",graph:g};
      next[i]=p;
      if(mutant==="sequential"&&!acyclic(next))return {status:"cycle",graph:g};
    }
    if(!acyclic(next)&&mutant!=="ignore-cycle")return {status:"cycle",graph:mutant==="partial-publish"?next:g};
    return {status:"ok",graph:next};
  }
  const epoch=[2,2,2,2];
  let graphs=0,cases=0,accepted=0,rejected=0,stale=0;
  for(let code=0;code<5**n;code++){
    let x=code;const g=Array.from({length:n},()=>{const p=x%5-1;x=Math.floor(x/5);return p});
    if(!oracle(g))continue;
    graphs++;
    for(let a=0;a<n;a++)for(let b=a+1;b<n;b++)for(let p=-1;p<n;p++)for(let q=-1;q<n;q++){
      const edits=[[a,2,p],[b,2,q]];
      const expected=g.slice();expected[a]=p;expected[b]=q;
      const valid=oracle(expected), before=JSON.stringify(g);
      const out=apply(g,epoch,edits), rev=apply(g,epoch,edits.slice().reverse());
      assert(JSON.stringify(out)===JSON.stringify(rev),"order dependence");
      assert(out.status===(valid?"ok":"cycle"),"independent closure mismatch");
      assert(JSON.stringify(out.graph)===JSON.stringify(valid?expected:g),"non-atomic publication");
      assert(JSON.stringify(g)===before,"input mutated");
      cases++;if(valid)accepted++;else rejected++;
      for(const bad of [[[a,1,p],[b,2,q]],[[a,2,p],[b,1,q]]]){
        const r=apply(g,epoch,bad);
        assert(r.status==="stale"&&r.graph===g,"stale batch changed graph");stale++;
      }
    }
  }
  const controls=[
    ["sequential",[1,-1,-1,-1],[[1,2,0],[0,2,-1]],"ok"],
    ["ignore-cycle",[1,-1,-1,-1],[[1,2,0],[2,2,-1]],"cycle"],
    ["partial-publish",[1,-1,-1,-1],[[1,2,0],[2,2,-1]],"cycle"],
    ["ignore-epoch",[-1,-1,-1,-1],[[0,1,1],[1,2,-1]],"stale"]
  ];
  for(const [m,g,edits,status] of controls){
    const normal=apply(g,epoch,edits), bad=apply(g,epoch,edits,m);
    assert(normal.status===status,"bad control");
    assert(JSON.stringify(normal)!==JSON.stringify(bad),"mutation survived "+m);
  }
  const g=[-1,-1,-1,-1];
  for(const edits of [[[0,2,1],[0,2,2]],[[4,2,0]],[[0,2,4]],[[0,2,0.5]]]){
    const r=apply(g,epoch,edits);assert(r.status==="invalid"&&r.graph===g,"invalid batch admitted");
  }
  return {scope:"MODEL_ONLY: four logical executions, two-edge atomic retarget, fixed authenticated epochs; no compiler/runtime/liveness claim",graphs,cases,accepted,rejected,stale,mutants:controls.map(c=>c[0]),invalidControls:4};
}
console.log(JSON.stringify(atomicWaitRetarget(), null, 2));
