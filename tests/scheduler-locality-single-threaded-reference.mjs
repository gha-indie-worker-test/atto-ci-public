// Bounded abstract reference; no compiler, runtime, nesting, timing or hardware certification.
function checkModel(){
  const check=(ok,msg)=>{if(!ok)throw new Error(msg)};
  // Two mutable spaces; agents 0/1/2 stand for distinct OS threads.
  // Agent 2 represents callbacks as well as ordinary guest entries.
  // Bit masks model nesting-free authenticated active leases.
  function explore(mutant){
    const queue=[[0,0]], seen=new Set(["0,0"]);let edges=0,denials=0;
    for(let i=0;i<queue.length;i++){
      const state=queue[i];
      for(let s=0;s<2;s++)for(let a=0;a<3;a++)for(const op of ["enter","leave"]){
        const next=state.slice(),bit=1<<a,mask=state[s];
        if(op==="enter"){
          if(mask===0||mutant==="extra-carrier")next[s]=mask|bit;
          else denials++;
        }else if(mask===bit||mutant==="foreign-release"){
          next[s]=0;
        }else denials++;
        if(next[s]!==0&&(next[s]&(next[s]-1))!==0)throw new Error("overlapping OS threads in same space");
        if(op==="leave"&&mask!==bit&&next[s]!==mask)throw new Error("foreign lease released");
        if(next[1-s]!==state[1-s])throw new Error("unrelated space mutated");
        edges++;
        const key=next.join(",");
        if(!seen.has(key)){seen.add(key);queue.push(next)}
      }
    }
    return {states:seen.size,edges,denials};
  }
  const model=explore("");
  check(model.states===16,"expected independent spaces");
  let controls=0;
  for(const mutation of ["extra-carrier","foreign-release"]){
    let caught=false;try{explore(mutation)}catch(e){caught=true}
    check(caught,"mutation escaped: "+mutation);controls++;
  }
  let opportunities=0;
  for(let n=2;n<=512;n++)for(const home of [0,n-1]){
    let local=0,global=0,phase=0;const visited=new Set();
    for(let i=0;i<4*(n-1);i++){
      // Rank zero in independent global peer permutation, skip home.
      if(phase===3){const k=global;const v=k>=home?k+1:k;
        check(v!==home&&v<n&&!visited.has(v),"global permutation");visited.add(v);global=(global+1)%(n-1);
      }else local=(local+1)%(n-1);
      phase=(phase+1)%4;opportunities++;
    }
    check(visited.size===n-1,"global coverage");
  }
  return {...model,controls,opportunities};
}
console.log(JSON.stringify(checkModel()));
