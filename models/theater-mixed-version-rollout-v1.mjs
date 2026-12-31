// Finite host-only rolling compatibility model, not a production runtime proof.
// Two producers versions, three consumer versions; any live producer may route to any live consumer.
// Readiness is abstract; no network failures, consensus, storage, or liveness modeled.
function verifyMixedVersionRollout(){
  const P=[1,2], C=[1,3,2]; // producer emitted version; consumer accepted bitmask
  const initial={p:1,c:1,readyP:0,readyC:0};
  const target=s=>s.p===2&&s.c===4;
  const allCompatible=s=>P.every((v,i)=>!(s.p&(1<<i))||C.every((mask,j)=>!(s.c&(1<<j))||(mask&v)===v));
  const safety=s=>s.p!==0&&s.c!==0&&allCompatible(s);
  function next(s,mutant){
    const edges=[];
    for(const [key,ready,count] of [["p","readyP",P.length],["c","readyC",C.length]]){
      for(let i=0;i<count;i++){
        const b=1<<i;
        if(!(s[key]&b)&&!(s[ready]&b)) edges.push([`prepare_${key}${i+1}`,{...s,[ready]:s[ready]|b}]);
        if(!(s[key]&b)&&((s[ready]&b)||mutant==="skip_readiness")){
          const t={...s,[key]:s[key]|b,[ready]:s[ready]&~b};
          if(allCompatible(t)||mutant==="skip_compatibility")edges.push([`publish_${key}${i+1}`,t]);
        }
        if((s[key]&b)&&((s[key]&~b)||mutant==="allow_empty"))edges.push([`drain_${key}${i+1}`,{...s,[key]:s[key]&~b}]);
        if(s[ready]&b)edges.push([`abort_${key}${i+1}`,{...s,[ready]:s[ready]&~b}]);
      }
    }
    return edges;
  }
  function explore(mutant){
    const queue=[[initial,[]]], seen=new Set([JSON.stringify(initial)]);
    let transitions=0,witness=null;
    for(let i=0;i<queue.length;i++){
      const [s,trace]=queue[i];
      if(target(s)&&witness===null)witness=trace;
      for(const [action,t] of next(s,mutant)){
        transitions++;
        const publish=action.match(/^publish_([pc])(\d+)$/);
        const wasReady=!publish||Boolean(s[publish[1]==="p"?"readyP":"readyC"]&(1<<(Number(publish[2])-1)));
        if(!wasReady||!safety(t))return {states:seen.size,transitions,violation:!wasReady?"publication before readiness":!t.p||!t.c?"empty live deployment":"mixed-version incompatibility",trace:[...trace,action]};
        const k=JSON.stringify(t);
        if(!seen.has(k)){seen.add(k);queue.push([t,[...trace,action]]);}
      }
    }
    return {states:seen.size,transitions,violation:null,upgradeWitness:witness};
  }
  const correct=explore(null);
  if(correct.violation||!correct.upgradeWitness)throw Error(JSON.stringify(correct));
  const mutants={};
  for(const m of ["skip_readiness","skip_compatibility","allow_empty"]){
    mutants[m]=explore(m);if(!mutants[m].violation)throw Error("mutation escaped: "+m);
  }
  return {producerVersions:2,consumerVersions:3,correct,mutants};
}
console.log(JSON.stringify(verifyMixedVersionRollout(),null,2));
