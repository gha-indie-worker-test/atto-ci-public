function verify(){
  // Fixed four registrations, stable registration mask during the bound.
  // Ready actor/completion choice and blocked store results cannot affect cursor.
  const cap=4;
  function explore(mutant){
    let states=0,edges=0,maxGap=0;
    for(let mask=1;mask<16;mask++)for(let initial=0;initial<cap;initial++){
      let q=[{cursor:initial,ages:[0,0,0,0],trace:[]}],seen=new Set();
      while(q.length){
        const s=q.pop(),key=JSON.stringify([s.cursor,s.ages]);if(seen.has(key))continue;seen.add(key);states++;
        for(const mode of ["actor","completion","idle"])for(const outcome of ["idle","busy","waiting","pending","repaired"]){
          let c=s.cursor,chosen=-1;
          if(!(mutant==="actor_only"&&mode!=="actor")){
            for(let n=0;n<cap;n++){
              const i=c;c=(i+1)%cap;
              if(mask&(1<<i)){chosen=i;if(mutant==="stick_on_wait"&&outcome==="waiting")c=i;break;}
            }
          }
          const ages=s.ages.map((v,i)=>!(mask&(1<<i))||i===chosen?0:v+1);
          const trace=[...s.trace,{mode,outcome,chosen,cursor:c}];edges++;
          const count=mask.toString(2).replace(/0/g,"").length;
          maxGap=Math.max(maxGap,...ages);
          if(Math.max(...ages)>=count)return {mutant,bad:"registered store missed round-robin dispatch bound",mask,initial,trace,states,edges};
          q.push({cursor:c,ages,trace});
        }
      }
    }
    return {mutant,states,edges,maxGap};
  }
  const baseline=explore("none"),controls=["actor_only","stick_on_wait"].map(explore);
  if(baseline.bad||!baseline.maxGap||controls.some(x=>!x.bad))throw Error("vacuous fairness model");
  return {baseline,controls};
}
console.log(JSON.stringify(verify(),null,2));
