// Executable finite-state reference for the TLA+ CAS admission model.
// Two contenders; every Load/CAS scheduling interleaving is explored.
function explore(cap,c1,c2,mutant=false){
  const start={used:0,version:0,locals:[
    {phase:0,seenV:0,seenU:0,result:null},
    {phase:0,seenV:0,seenU:0,result:null}
  ]};
  const key=s=>JSON.stringify(s),queue=[start],seen=new Set([key(start)]);
  let terminal=0,edges=0,retries=0;
  for(let qi=0;qi<queue.length;qi++){
    const s=queue[qi];
    {
      const expected=(s.locals[0].result?c1:0)+(s.locals[1].result?c2:0);
      if(s.used!==expected||s.used>cap)throw Error("CAS admission invariant violated");
    }
    if(s.locals.every(x=>x.phase===2)){terminal++;continue;}
    for(let i=0;i<2;i++){
      if(s.locals[i].phase===2)continue;
      const t={used:s.used,version:s.version,locals:s.locals.map(x=>({...x}))};
      const l=t.locals[i],cost=i===0?c1:c2;
      if(l.phase===0){l.seenV=t.version;l.seenU=t.used;l.phase=1;}
      else if(!mutant&&l.seenV!==t.version){l.phase=0;retries++;}
      else if(cost>0&&cost<=cap-l.seenU){t.used+=cost;t.version++;l.phase=2;l.result=true;}
      else{l.phase=2;l.result=false;}
      edges++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
    }
  }
  return {states:seen.size,edges,terminal,retries};
}
function runGrid(max=12){
  let pairs=0,states=0,edges=0,terminal=0,retries=0;
  for(let cap=0;cap<=max;cap++)for(let a=0;a<=max;a++)for(let b=0;b<=max;b++){
    const r=explore(cap,a,b);pairs++;states+=r.states;edges+=r.edges;terminal+=r.terminal;retries+=r.retries;
  }
  return {pairs,states,edges,terminal,retries};
}
const summary=runGrid(12);
if(summary.pairs!==2197)throw Error("unexpected input grid");
console.log(JSON.stringify(summary));

// Negative control: the stale snapshot must not authorize a second commit.
let mutationDetected=false;
try{explore(10,6,6,true);}catch(e){if(e.message!=="CAS admission invariant violated")throw e;mutationDetected=true;}
if(!mutationDetected)throw Error("mutation survived");
console.log("stale admission mutation detected");
