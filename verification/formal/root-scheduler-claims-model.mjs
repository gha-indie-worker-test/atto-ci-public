// Bounded abstract scheduler claim safety; not runtime execution.
function verifySchedulerClaims() {
  // Two carriers, three owners, owners 0/1 share a dispatch claim, owner 2 independent.
  // Abstract lock-linearized transitions; publishing ready before finally releasing
  // the shared claim is intentionally represented as two separate transitions.
  const groups=[0,0,1], home=[0,0,1], N=3;
  const initial={phase:[0,0,0],lanes:[[0,1],[2]],workers:[-1,-1]};
  // phase: 0 ready, 1 executing, 2 parked, 3 finished.
  const key=s=>JSON.stringify(s);
  const queue=[initial], seen=new Set([key(initial)]);
  let transitions=0,steals=0,blocked=0,earlyPublish=0,mutantGroup=0,mutantOwner=0,mutantConservation=0;
  const check=s=>{
    const queued=s.lanes.flat(), running=s.workers.filter(x=>x!==-1);
    if(new Set(queued).size!==queued.length||new Set(running).size!==running.length)throw Error("duplicate owner");
    if(new Set(running.map(x=>groups[x])).size!==running.length)throw Error("shared claim overlap");
    for(let i=0;i<N;i++){
      if((s.phase[i]===0)!==queued.includes(i))throw Error("ready conservation");
      if(s.phase[i]===1&&!running.includes(i))throw Error("lost executing owner");
      if(queued.includes(i)&&!s.lanes[home[i]].includes(i))throw Error("home lane changed");
    }
  };
  const clone=s=>({phase:s.phase.slice(),lanes:s.lanes.map(x=>x.slice()),workers:s.workers.slice()});
  function add(t){check(t);transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}}
  for(let at=0;at<queue.length;at++){
    const s=queue[at];check(s);
    const running=s.workers.filter(x=>x!==-1);
    for(let w=0;w<2;w++){
      const current=s.workers[w];
      if(current===-1){
        for(const lane of [w,1-w]){
          const eligible=s.lanes[lane].find(i=>!running.some(r=>groups[r]===groups[i]));
          for(const i of s.lanes[lane])if(running.some(r=>groups[r]===groups[i])){
            blocked++;
            if(!running.includes(i))mutantGroup++;
            else mutantOwner++;
          }
          if(eligible===undefined)continue;
          const t=clone(s);
          t.lanes[lane].splice(t.lanes[lane].indexOf(eligible),1);
          t.workers[w]=eligible;t.phase[eligible]=1;
          if(lane!==w)steals++;
          // A claim without removing the queued entry violates conservation.
          const bad=clone(t);bad.lanes[lane].push(eligible);
          try{check(bad);throw Error("undetected conservation mutant");}catch(e){if(e.message==="undetected conservation mutant")throw e;mutantConservation++;}
          add(t);
        }
      }else if(s.phase[current]===1){
        for(const phase of [0,2,3]){
          const t=clone(s);t.phase[current]=phase;
          if(phase===0){t.lanes[home[current]].push(current);earlyPublish++;}
          add(t);
        }
      }else{
        const t=clone(s);t.workers[w]=-1;add(t);
      }
    }
    for(let i=0;i<N;i++)if(s.phase[i]===2){
      const t=clone(s);t.phase[i]=0;t.lanes[home[i]].push(i);add(t);
    }
  }
  if(!mutantGroup||!mutantOwner||!mutantConservation||!earlyPublish||!steals)throw Error("coverage");
  return {states:seen.size,transitions,steals,blocked,earlyPublish,mutantGroup,mutantOwner,mutantConservation,scope:"abstract lock-linearized safety; not C# runtime, fairness, liveness or memory-model proof"};
}
console.log(JSON.stringify(verifySchedulerClaims()));
