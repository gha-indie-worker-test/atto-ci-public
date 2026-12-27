// Independent finite reference for normal-flow SSA, NOT compiler refinement.
import assert from 'node:assert/strict';
function reachable(adj,start,skip=-1){
  const todo=[start],seen=new Set();
  while(todo.length){const v=todo.pop();if(v===skip||seen.has(v))continue;seen.add(v);todo.push(...adj[v]);}
  return seen;
}
function fixedPoint(adj,entry){
  const live=reachable(adj,entry),dom=adj.map((_,v)=>new Set(v===entry?[entry]:live));
  let changed=true;
  while(changed){
    changed=false;
    for(const v of live){
      if(v===entry)continue;
      const pred=[...live].filter(p=>adj[p].includes(v));
      const next=new Set([...live].filter(d=>pred.every(p=>dom[p].has(d))));next.add(v);
      if(next.size!==dom[v].size||[...next].some(d=>!dom[v].has(d))){dom[v]=next;changed=true;}
    }
  }
  return {live,dom};
}
let graphs=0,queries=0,mutants=0;
const n=4,edges=[];
for(let a=0;a<n;a++)for(let b=0;b<n;b++)if(a!==b)edges.push([a,b]);
for(let mask=0;mask<(1<<edges.length);mask++){
  const adj=Array.from({length:n},()=>[]);
  edges.forEach(([a,b],i)=>{if(mask&(1<<i))adj[a].push(b)});
  for(let entry=0;entry<n;entry++){
    const {live,dom}=fixedPoint(adj,entry);graphs++;
    for(const d of live){
      const without=reachable(adj,entry,d);
      for(const v of live){
        const expected=!without.has(v);
        assert.equal(dom[v].has(d),expected);queries++;
        // Reachability from a definition is not dominance.
        if(reachable(adj,d).has(v)!==expected)mutants++;
      }
    }
  }
}
assert.equal(graphs,16384);assert.ok(mutants>0);
let copies=0,copyMutants=0;
for(let width=1;width<=5;width++){
  const before=Array.from({length:width},(_,i)=>i+100);
  for(let code=0;code<width**width;code++){
    const args=[];let k=code;
    for(let i=0;i<width;i++){args.push(k%width);k=Math.floor(k/width);}
    const simultaneous=args.map(i=>before[i]);
    const staged=before.slice();const buffer=args.map(i=>staged[i]);
    buffer.forEach((v,i)=>{staged[i]=v});
    assert.deepEqual(staged,simultaneous);
    const wrong=before.slice();args.forEach((v,i)=>{wrong[i]=wrong[v]});
    if(wrong.some((v,i)=>v!==simultaneous[i]))copyMutants++;
    copies++;
  }
}
assert.equal(copies,3413);assert.ok(copyMutants>0);
console.log(JSON.stringify({graphs,queries,reachabilityMutants:mutants,parallelCopies:copies,sequentialCopyMutants:copyMutants}));
