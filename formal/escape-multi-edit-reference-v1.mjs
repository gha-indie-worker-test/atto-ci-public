// Simultaneous edge, root and coverage edits. Abstract graph model only.
// Edge a->b means holder a retains b. All seven exposure bits independent.
const UNKNOWN=32;
function seeds(n,pattern,partial){
  const out=Array(n).fill(partial?UNKNOWN:0);
  for(let b=0;b<7;b++)for(let i=0;i<n;i++)
    if(pattern&(1<<((i+b*n)%(2*n))))out[i]|=1<<b;
  return out;
}
// Independent reachability oracle: discover nodes from each root, then union.
function oracle(n,g,s){
  const out=Array(n).fill(0);
  for(let i=0;i<n;i++){
    if(!s[i])continue;
    const queue=[i];let seen=1<<i;
    for(let j=0;j<queue.length;j++)for(let v=0;v<n;v++)
      if((g&(1<<(queue[j]*n+v)))&&!(seen&(1<<v))){
        seen|=1<<v;queue.push(v);
      }
    for(const v of queue)out[v]|=s[i];
  }
  return out;
}
function incremental(n,g,ng,s,ns,old,mutant=''){
  let dirty=0;
  if(mutant!=='omit-edge')for(let k=0;k<n*n;k++)
    if((g^ng)&(1<<k))dirty|=1<<(k%n);
  if(mutant!=='omit-root')for(let i=0;i<n;i++)
    if(s[i]!==ns[i])dirty|=1<<i;
  // Close the affected region under both old and new retention edges.
  for(let k=0;k<n;k++)for(let e=0;e<n*n;e++)
    if(((g|ng)&(1<<e))&&(dirty&(1<<Math.floor(e/n))))dirty|=1<<(e%n);
  // Unaffected nodes are a stable interface, not zeroed. Affected nodes
  // must restart from new roots, not retain the old least fixed point.
  const out=old.map((v,i)=>(dirty&(1<<i))?
    (mutant==='retain-stale'?v|ns[i]:ns[i]):v);
  for(let k=0;k<n;k++)for(let e=0;e<n*n;e++)
    if((ng&(1<<e))&&(dirty&(1<<(e%n))))out[e%n]|=out[Math.floor(e/n)];
  return {out,dirty};
}
let cases=0,small=0,large=0,changed=0,deletedBits=0,simultaneous=0;
const mutants={'omit-edge':0,'omit-root':0,'retain-stale':0};
const different=(a,b)=>a.some((v,i)=>v!==b[i]);
function check(n,g,ng,s,ns,controls){
  const old=oracle(n,g,s),expected=oracle(n,ng,ns);
  const result=incremental(n,g,ng,s,ns,old);
  if(different(result.out,expected))throw Error('multi-edit mismatch');
  for(let i=0;i<n;i++){
    if(!(result.dirty&(1<<i))&&old[i]!==expected[i])throw Error('stable interface mismatch');
    if(expected[i]&~127)throw Error('mask width');
  }
  if(different(old,expected))changed++;
  if(old.some((v,i)=>v&~expected[i]))deletedBits++;
  if(g!==ng&&different(s,ns))simultaneous++;
  if(controls)for(const m of Object.keys(mutants))
    if(different(incremental(n,g,ng,s,ns,old,m).out,expected))mutants[m]++;
  cases++;
}
// Complete 2-node graph/root cross product, four coverage transitions.
for(let g=0;g<16;g++)for(let ng=0;ng<16;ng++)
 for(let p=0;p<16;p++)for(let np=0;np<16;np++)
  for(let c=0;c<4;c++){
    check(2,g,ng,seeds(2,p,!!(c&1)),seeds(2,np,!!(c&2)),true);small++;
  }
// Every pair of 3-node graphs, including arbitrary simultaneous changes,
// with deterministic mixed-root patterns and every coverage transition.
for(let g=0;g<512;g++)for(let ng=0;ng<512;ng++)
 for(let c=0;c<4;c++){
  check(3,g,ng,seeds(3,(g^(ng>>3))&63,!!(c&1)),
    seeds(3,(ng^(g>>3))&63,!!(c&2)),false);large++;
 }
if(small!==262144||large!==1048576||cases!==1310720||
  Object.values(mutants).some(x=>x===0)||!changed||!deletedBits||!simultaneous)
  throw Error('inventory mismatch');
console.log(JSON.stringify({cases,small,large,changed,deletedBits,simultaneous,mutants,mismatches:0}));
