// Bounded expanded-call budget oracle for closed ordinary stdio source profiles.
// Explicit expansion reference vs memoized occurrence-weighted recurrence; not emitted code or scheduler proof.
function verify(){
  const check=(edges,local,root,budget,mutant="")=>{
    const memo=new Map(),active=new Set();
    function cost(i){
      if(memo.has(i))return memo.get(i);
      if(active.has(i))return null;
      active.add(i);let total=local[i];
      if(total>budget)return null;
      for(const j of mutant==="dedup"?new Set(edges[i]):edges[i]){
        const child=cost(j);
        if(child===null||mutant!=="unchecked"&&child>budget-total)return null;
        total+=child;
      }
      active.delete(i);memo.set(i,total);return total;
    }
    return cost(root);
  };
  // Independent explicit expansion: visit each invocation, not each callable.
  const oracle=(edges,local,root,budget)=>{
    const work=[[root,0]];let total=0;
    while(work.length){
      const [i,ancestors]=work.pop();
      if(ancestors&(1<<i))return null;
      total+=local[i];if(total>budget)return null;
      for(const j of edges[i])work.push([j,ancestors|(1<<i)]);
    }
    return total;
  };
  let dag=0,cyclic=0,accepted=0,denied=0,dedup=0,unchecked=0;
  const compare=(edges,local,budget,tag)=>{
    for(let root=0;root<edges.length;root++){
      const expected=oracle(edges,local,root,budget),actual=check(edges,local,root,budget);
      if(actual!==expected)throw Error(JSON.stringify({edges,local,root,budget,actual,expected}));
      if(expected===null)denied++;else accepted++;
      if(tag==="dag")dag++;else cyclic++;
      if(check(edges,local,root,budget,"dedup")!==expected)dedup++;
      if(check(edges,local,root,budget,"unchecked")!==expected)unchecked++;
    }
  };
  for(let g=0;g<729;g++){
    let code=g;const edges=Array.from({length:4},()=>[]);
    for(let i=0;i<4;i++)for(let j=i+1;j<4;j++){const n=code%3;code=Math.floor(code/3);for(let k=0;k<n;k++)edges[i].push(j);}
    for(let label=0;label<16;label++){
      const local=edges.map((row,i)=>row.length+1+((label>>i)&1));
      for(const budget of [8,16,32])compare(edges,local,budget,"dag");
    }
  }
  for(let g=0;g<512;g++){
    const edges=Array.from({length:3},(_,i)=>[0,1,2].filter(j=>g&(1<<(3*i+j))));
    for(const budget of [8,16])compare(edges,edges.map(row=>row.length+1),budget,"cycles");
  }
  if(!dedup||!unchecked||!accepted||!denied)throw Error("vacuous controls");
  return {dag,cyclic,accepted,denied,checks:dag+cyclic,mutationCounterexamples:{dedup,unchecked}};
}
console.log(JSON.stringify(verify()));
