// Bounded host reference only; no production compiler or proof-cache qualification.
function verifyDelta(){
  // Node i depends on node j when bit (i*N+j) is set.
  const N=3, limit=1<<(N*N), bits=(1<<N)-1;
  const depends=(g,i,j)=>Boolean(g&(1<<(i*N+j)));
  function invalidate(oldG,newG,changed){
    let dirty=changed;
    for(let i=0;i<N;i++)for(let j=0;j<N;j++)
      if(depends(oldG,i,j)!==depends(newG,i,j))dirty|=1<<i;
    let prev;
    do{
      prev=dirty;
      for(let i=0;i<N;i++)for(let j=0;j<N;j++)
        if(((dirty>>j)&1)&&(depends(oldG,i,j)||depends(newG,i,j)))dirty|=1<<i;
    }while(prev!==dirty);
    return dirty;
  }
  // Independent oracle: explicitly traverse dependencies from each owner.
  function oracle(oldG,newG,changed){
    const seed=Array.from({length:N},(_,i)=>Boolean(changed&(1<<i))||
      Array.from({length:N},(_,j)=>depends(oldG,i,j)!==depends(newG,i,j)).some(Boolean));
    let dirty=0;
    for(let i=0;i<N;i++){
      const todo=[i],seen=new Set();
      while(todo.length){
        const k=todo.pop();if(seen.has(k))continue;seen.add(k);
        if(seed[k]){dirty|=1<<i;break}
        for(let j=0;j<N;j++)if(depends(oldG,k,j)||depends(newG,k,j))todo.push(j);
      }
    }
    return dirty;
  }
  const assertions=(ok,msg)=>{if(!ok)throw Error(msg)};
  let cases=0,clean=0,dirtyCount=0;
  for(let g=0;g<limit;g++)for(let h=0;h<limit;h++)for(let c=0;c<=bits;c++){
    const got=invalidate(g,h,c),want=oracle(g,h,c);
    assertions(got===want,"invalidation mismatch");
    cases++; if(got===0)clean++;else dirtyCount++;
  }
  // Toy obligation identity is a tuple, not a production proof format.
  function reusable(prior,next,dirty){
    return prior.kind==="PROVEN"&&next.required===true&&!(dirty&(1<<next.owner))&&
      ["id","owner","formula","assumptions","tool","target","policy"].every(k=>prior[k]===next[k]);
  }
  const prior={id:"o",owner:0,formula:"f",assumptions:"a",tool:"t",target:"native",policy:"require",kind:"PROVEN",required:true};
  assertions(reusable(prior,{...prior},0),"unchanged proof not reusable");
  const negative=[
    [{...prior,kind:"UNKNOWN"},prior,0],
    [{...prior,kind:"TESTED"},prior,0],
    [prior,{...prior,formula:"f2"},0],
    [prior,{...prior,assumptions:"a2"},0],
    [prior,{...prior,tool:"t2"},0],
    [prior,{...prior,target:"wasm"},0],
    [prior,{...prior,policy:"checked"},0],
    [prior,{...prior,required:false},0],
    [prior,{...prior,id:"o2"},0],
    [prior,{...prior,owner:1},0],
    [prior,prior,1]
  ];
  for(const [p,n,d] of negative)assertions(!reusable(p,n,d),"invalid proof reuse");
  // A removed required obligation is a semantic review item, not a green proof.
  function removedRequired(before,after){
    return before.filter(o=>o.required&&!after.some(n=>n.id===o.id&&n.required));
  }
  assertions(removedRequired([prior],[]).length===1,"deletion hidden");
  assertions(removedRequired([prior],[{...prior,required:false}]).length===1,"downgrade hidden");
  assertions(removedRequired([prior],[prior]).length===0,"false deletion");
  const edge=(i,j)=>1<<(i*N+j);
  assertions(invalidate(edge(0,1)|edge(1,2),edge(0,1),0)===3,"deleted dependency control");
  assertions(invalidate(0,edge(0,1)|edge(1,2),4)===7,"added dependency control");
  assertions(invalidate(edge(0,1)|edge(1,2),edge(0,1)|edge(1,2),4)===7,"transitive control");
  return {cases,clean,dirty:dirtyCount,reuseRejections:negative.length,removalControls:3,graphControls:3};
}
console.log(JSON.stringify(verifyDelta()));
