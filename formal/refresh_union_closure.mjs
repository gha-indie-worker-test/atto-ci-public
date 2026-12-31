function verify(){
  // All directed 3-node old/new graphs including self edges/cycles,
  // all seed subsets. Compare reverse closure with independent forward reachability.
  const n=3, limit=1<<(n*n);
  function reverse(old,next,seed,mutant){
    let found=seed, frontier=seed;
    while(frontier){
      let add=0;
      for(let i=0;i<n;i++)for(let j=0;j<n;j++){
        const bit=1<<(i*n+j);
        const edges=mutant==="old_only"?old:mutant==="new_only"?next:old|next;
        if((edges&bit)&&(frontier&(1<<j)))add|=1<<i;
      }
      frontier=add&~found;found|=frontier;
      if(mutant==="one_hop")break;
    }return found;
  }
  function oracle(old,next,seed){
    let result=0;
    for(let i=0;i<n;i++){
      const seen=new Set(),todo=[i];
      while(todo.length){const v=todo.pop();if(seen.has(v))continue;seen.add(v);
        if(seed&(1<<v)){result|=1<<i;break;}
        for(let j=0;j<n;j++)if((old|next)&(1<<(v*n+j)))todo.push(j);
      }
    }return result;
  }
  const controls={old_only:null,new_only:null,one_hop:null};let cases=0, nontrivial=0;
  for(let a=0;a<limit;a++)for(let b=0;b<limit;b++)for(let seed=0;seed<8;seed++){
    const want=oracle(a,b,seed),got=reverse(a,b,seed,"none");cases++;
    if(want!==got)throw Error(JSON.stringify({a,b,seed,want,got}));
    if(want!==seed)nontrivial++;
    for(const m of Object.keys(controls))if(controls[m]===null){
      const actual=reverse(a,b,seed,m);if(actual!==want)controls[m]={a,b,seed,want,actual};
    }
  }
  if(!nontrivial||Object.values(controls).some(x=>!x))throw Error("vacuous model");
  return {cases,nontrivial,controls};
}
console.log(JSON.stringify(verify(),null,2));
