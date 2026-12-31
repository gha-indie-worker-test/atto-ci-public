// Partial positive evidence: edge/root subset monotonicity, never placement authority.
const UNKNOWN=32, ALL=127, n=3;
function reach(g,root){
  let seen=root;
  for(let i=0;i<n;i++)for(let e=0;e<n*n;e++)
    if((g&(1<<e))&&(seen&(1<<Math.floor(e/n))))seen|=1<<(e%n);
  return seen;
}
// Independent per-target reverse path search.
function reverse(g,t){
  let seen=1<<t, queue=[t];
  for(let i=0;i<queue.length;i++)for(let s=0;s<n;s++)
    if((g&(1<<(s*n+queue[i])))&&!(seen&(1<<s))){
      seen|=1<<s;queue.push(s);
    }
  return seen;
}
function flip(g){let out=0;for(let i=0;i<n;i++)for(let j=0;j<n;j++)
  if(g&(1<<(i*n+j)))out|=1<<(j*n+i);return out;}
let cases=0,comparisons=0,reverseWitness=0,dropUnknown=0,emptyAsComplete=0;
for(let full=0;full<512;full++){
  const rev=Array.from({length:n},(_,t)=>reverse(full,t));
  for(let observed=full;;observed=(observed-1)&full){
    for(let fullRoots=0;fullRoots<8;fullRoots++){
      for(let known=fullRoots;;known=(known-1)&fullRoots){
        // Every boundary bit is independently distributive over union.
        for(let b=0;b<7;b++){
          const got=reach(observed,known);
          const truth=rev.reduce((m,r,t)=>(r&fullRoots)?m|(1<<t):m,0);
          if(got&~truth)throw Error('positive evidence false admission');
          const mask=Array.from({length:n},(_,i)=>UNKNOWN|((got&(1<<i))?(1<<b):0));
          if(mask.some(x=>!(x&UNKNOWN)||x&~ALL))throw Error('partial lost UNKNOWN');
          if(b!==5&&mask.some(x=>!(x&UNKNOWN)))throw Error('unreachable');
          comparisons+=n;
        }
        const exact=reach(observed,known), wrong=reach(flip(observed),known);
        if(wrong&~exact)reverseWitness++;
        if(exact!==0)dropUnknown++;
        if(observed===0&&known===0&&reach(full,fullRoots)!==0)emptyAsComplete++;
        cases++;
        if(known===0)break;
      }
    }
    if(observed===0)break;
  }
}
if(cases!==531441||comparisons!==11160261||!reverseWitness||!dropUnknown||!emptyAsComplete)
  throw Error('inventory mismatch');
console.log(JSON.stringify({cases,comparisons,reverseWitness,dropUnknown,emptyAsComplete,mismatches:0}));
