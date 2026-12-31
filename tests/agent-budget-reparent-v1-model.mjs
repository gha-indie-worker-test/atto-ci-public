// Finite exhaustive accounting-only reparenting: four labeled nodes, total exposure three.
// Atomic topology mutation, aggregate node weights fixed. No capabilities, epochs or runtime proof.
function verify_reparent(){
 const N=4,C=3;let trees=0,states=0,moves=0,accepted=0,denied=0;
 const mutants={skip_ancestor:0,allow_cycle:0};let same_ancestor=0;
 function chain(p,n){const seen=new Set();while(n!==-1){if(seen.has(n))return null;seen.add(n);n=p[n];}return seen;}
 function exposures(p,w){const sums=Array(N).fill(0);for(let i=0;i<N;i++){const a=chain(p,i);if(!a||!a.has(0))return null;for(const j of a)sums[j]+=w[i];}return sums;}
 function combinations(n,max,prefix=[],out=[]){if(n===0){out.push(prefix);return out;}for(let x=0;x<=max;x++)combinations(n-1,max,[...prefix,x],out);return out;}
 const weights=combinations(N,C).filter(w=>w.reduce((a,b)=>a+b,0)===C);
 const caps=combinations(N-1,C).map(x=>[C,...x]);
 for(const parents of combinations(N-1,N-1)){
  const p=[-1,...parents];
  if(!exposures(p,[0,0,0,0]))continue;trees++;
  for(const w of weights){const old=exposures(p,w);
   for(const limits of caps){if(old.some((x,i)=>x>limits[i]))continue;states++;
    for(let child=1;child<N;child++)for(let target=0;target<N;target++){
     if(target===p[child])continue;moves++;
     const q=p.slice();q[child]=target;
     const to=chain(p,target),from=chain(p,p[child]),cycle=to.has(child);
     const check=(mode)=>!cycle&&(mode==="skip_ancestor"?(from.has(target)||old[target]+old[child]<=limits[target]):[...to].every(a=>from.has(a)||old[a]+old[child]<=limits[a]));
     const next=exposures(q,w),oracle=next!==null&&next.every((x,i)=>x<=limits[i]);
     const ok=check("normal");
     if(ok!==oracle)throw Error("guard mismatch "+JSON.stringify({p,w,limits,child,target}));
     if(ok){accepted++;if([...to].some(a=>from.has(a)&&old[a]+old[child]>limits[a]))same_ancestor++;if(next[0]!==C)throw Error("conservation");}
     else denied++;
     if(check("skip_ancestor")&&!oracle)mutants.skip_ancestor++;
     if(cycle)mutants.allow_cycle++;
    }
   }
  }
 }
 if(!same_ancestor||Object.values(mutants).some(x=>!x))throw Error("coverage missing");
 return {trees,states,moves,accepted,denied,same_ancestor,mutants};
}
console.log(JSON.stringify(verify_reparent(),null,2));
