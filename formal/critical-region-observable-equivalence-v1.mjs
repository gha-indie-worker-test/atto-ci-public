// Bounded SC model: two actors, two operations each, two binary cells.
// Observations: final memory, per-actor read values and global output order.
// No external observers, traps, suspension, foreign calls or weak-memory claim.
// Run with node formal/critical-region-observable-equivalence-v1.mjs.
function verifyCriticalRegion(){
  const ops=[{k:"r",i:0},{k:"r",i:1},{k:"w",i:0,v:0},{k:"w",i:0,v:1},{k:"w",i:1,v:0},{k:"w",i:1,v:1},{k:"emit"}];
  const programs=ops.flatMap(a=>ops.map(b=>[a,b]));
  const schedules=["AABB","ABAB","ABBA","BAAB","BABA","BBAA"];
  const modes=["baseline","ignore-reads","drop-tail","ignore-output"];
  function summary(p,mode){
    const r=new Set(),w=new Set();let output=false;
    for(const o of mode==="drop-tail"?p.slice(0,1):p){
      if(o.k==="r"&&mode!=="ignore-reads")r.add(o.i);
      if(o.k==="w")w.add(o.i);
      if(o.k==="emit")output=true;
    }
    return {r,w,output};
  }
  function admit(a,b,mode){
    const x=summary(a,mode),y=summary(b,mode);
    if(mode!=="ignore-output"&&(x.output||y.output))return false;
    return ![...x.w].some(i=>y.w.has(i)||y.r.has(i))&&![...y.w].some(i=>x.r.has(i));
  }
  function run(a,b,initial,schedule){
    const memory=[...initial],reads=[[],[]],output=[],pc=[0,0],p=[a,b];
    for(const c of schedule){const j=c==="A"?0:1,o=p[j][pc[j]++];
      if(o.k==="r")reads[j].push(memory[o.i]);
      else if(o.k==="w")memory[o.i]=o.v;
      else output.push(c);
    }
    return JSON.stringify({memory,reads,output});
  }
  const results={};for(const mode of modes){
    let admitted=0,executions=0,witness=null;
    for(const a of programs)for(const b of programs){
      if(!admit(a,b,mode))continue;
      admitted++;
      for(const initial of [[0,0],[0,1],[1,0],[1,1]]){
        const serial=[run(a,b,initial,schedules[0]),run(a,b,initial,schedules[5])];
        for(const schedule of schedules){
          const got=run(a,b,initial,schedule);executions++;
          if(!serial.includes(got)&&!witness)witness={a,b,initial,schedule,got,serial};
          if(mode==="baseline"&&(got!==serial[0]||serial[0]!==serial[1]))throw Error("baseline changed observable behavior");
        }
      }
    }
    results[mode]={admitted,executions,witness};
  }
  if(results.baseline.admitted===0||results.baseline.witness)throw Error("vacuous or unsafe baseline");
  for(const mode of modes.slice(1))if(!results[mode].witness)throw Error("surviving mutant: "+mode);
  return results;
}
console.log(JSON.stringify(verifyCriticalRegion(),null,2));
