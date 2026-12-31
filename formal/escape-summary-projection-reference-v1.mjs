// Exhaustive bounded check of interprocedural escape-summary projection.
// Nodes 0,1 are callee interface ports; 2 is hidden; 3 belongs to caller.
// An edge points from a retaining holder to its referent. All seven bits
// are independent. This is a graph theorem model, not compiler extraction.
import assert from 'node:assert/strict';
const BITS=127, UNKNOWN=32;
const ports=[0,1], visible=[0,1,3];
function oracle(edges,seeds){
  const out=seeds.slice();
  const queue=out.flatMap((mask,i)=>mask?[i]:[]);
  for(let k=0;k<queue.length;k++){
    const a=queue[k];
    for(const [u,v] of edges)if(u===a){
      const next=out[v]|out[u];
      if(next!==out[v]){out[v]=next;queue.push(v);}
    }
  }
  return visible.map(i=>out[i]);
}
function summarize(inner,outer,seeds,mutant){
  // Warshall over internal nodes; do not include caller edges.
  const reach=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>i===j));
  for(const [a,b] of inner)reach[a][b]=true;
  for(let k=0;k<3;k++)for(let i=0;i<3;i++)for(let j=0;j<3;j++)
    reach[i][j] ||= reach[i][k]&&reach[k][j];
  const edges=outer.slice();
  for(const a of ports)for(const b of ports)
    if(mutant==='direct' ? inner.some(e=>e[0]===a&&e[1]===b) : reach[a][b])edges.push([a,b]);
  const out=[0,0,0,seeds[3]];
  for(const b of ports)for(let i=0;i<3;i++)
    if(reach[i][b]&&!(mutant==='hidden-root'&&i===2))out[b]|=seeds[i];
  if(mutant==='unknown')for(const b of ports)out[b]&=~UNKNOWN;
  // Independent fixed-point solver for composed summary graph.
  for(let k=0;k<3;k++)for(const [a,b] of edges)out[b]|=out[a];
  return visible.map(i=>out[i]);
}
function seedMasks(s,partial){
  const seeds=Array(4).fill(0);
  // Each bit is exercised with every possible root subset; rotation gives
  // different simultaneous patterns without an exponential cross product.
  for(let b=0;b<7;b++){
    const shift=b%4, rotated=((s<<shift)|(s>>(4-shift)))&15;
    for(let i=0;i<4;i++)if(rotated&(1<<i))seeds[i]|=1<<b;
  }
  if(partial)for(let i=0;i<3;i++)seeds[i]|=UNKNOWN;
  return seeds;
}
let cases=0, direct=0, hiddenRoot=0, unknown=0;
for(let g=0;g<512;g++){
  const inner=[];
  for(let i=0;i<9;i++)if(g&(1<<i))inner.push([Math.floor(i/3),i%3]);
  for(let x=0;x<16;x++){
    const outer=[[0,3],[1,3],[3,0],[3,1]].filter((_,i)=>x&(1<<i));
    const edges=[...inner,...outer];
    for(let s=0;s<16;s++)for(let p=0;p<2;p++){
      const seeds=seedMasks(s,p), expected=oracle(edges,seeds);
      const actual=summarize(inner,outer,seeds,'');
      const differs=a=>a.some((v,i)=>v!==expected[i]);
      assert(!differs(actual),'projection mismatch');
      assert(actual.every(v=>(v&~BITS)===0));
      if(differs(summarize(inner,outer,seeds,'direct')))direct++;
      if(differs(summarize(inner,outer,seeds,'hidden-root')))hiddenRoot++;
      if(differs(summarize(inner,outer,seeds,'unknown')))unknown++;
      cases++;
    }
  }
}
assert.equal(cases,262144);
assert(direct>0&&hiddenRoot>0&&unknown>0);
console.log(JSON.stringify({cases,boundaryComparisons:cases*3*7,mismatches:0,direct,hiddenRoot,unknown}));
