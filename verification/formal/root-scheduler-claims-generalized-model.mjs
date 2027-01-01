// Exhaustive finite-state abstract claim safety, not C# execution or memory-model proof.
function verifyGeneralizedClaims(){
  const configurations=[
    {groups:[0,0,1],home:[0,0,1],workers:2},
    {groups:[0,0,1],home:[0,1,2],workers:3},
    {groups:[0,1,0,1],home:[0,1,1,0],workers:2},
    {groups:[0,0,0],home:[0,1,2],workers:3}
  ];
  const results=[];
  for(const {groups,home,workers:W} of configurations){
    const N=groups.length, initial={phase:Array(N).fill(0),lanes:Array.from({length:W},(_,w)=>home.map((h,i)=>h===w?i:-1).filter(i=>i>=0)),claims:Array(W).fill(-1)};
    const key=s=>JSON.stringify(s), clone=s=>({phase:s.phase.slice(),lanes:s.lanes.map(a=>a.slice()),claims:s.claims.slice()});
    const queue=[initial],seen=new Set([key(initial)]);
    const counts={transitions:0,steals:0,earlyPublish:0,blocked:0,mutants:{group:0,owner:0,conservation:0,retirement:0}};
    function check(s,prev=null){
      const ready=s.lanes.flat(),held=s.claims.filter(i=>i>=0);
      if(new Set(ready).size!==ready.length||new Set(held).size!==held.length)throw Error("duplicate owner");
      if(new Set(held.map(i=>groups[i])).size!==held.length)throw Error("claim group overlap");
      for(let i=0;i<N;i++){
        if((s.phase[i]===0)!==ready.includes(i))throw Error("ready conservation");
        if(s.phase[i]===1&&!held.includes(i))throw Error("lost executing owner");
        if(ready.includes(i)&&!s.lanes[home[i]].includes(i))throw Error("home lane mismatch");
        if(prev?.phase[i]===3&&s.phase[i]!==3)throw Error("retired owner revived");
      }
    }
    function mutant(t,prev,label,expected){let reason;try{check(t,prev)}catch(e){reason=e.message}if(reason!==expected)throw Error("undetected/wrong mutant "+label+" "+reason);counts.mutants[label]++;}
    function add(t,s){check(t,s);counts.transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t)}}
    for(let at=0;at<queue.length;at++){
      const s=queue[at];check(s);
      const held=s.claims.filter(i=>i>=0);
      for(let w=0;w<W;w++){
        const i=s.claims[w];
        if(i===-1){
          for(let lane=0;lane<W;lane++){
            for(const candidate of s.lanes[lane]){
              if(!held.some(r=>groups[r]===groups[candidate]))continue;
              counts.blocked++;
              const bad=clone(s);bad.lanes[lane].splice(bad.lanes[lane].indexOf(candidate),1);bad.claims[w]=candidate;bad.phase[candidate]=1;
              if(held.includes(candidate))mutant(bad,s,"owner","duplicate owner");else mutant(bad,s,"group","claim group overlap");
            }
            const candidate=s.lanes[lane].find(i=>!held.some(r=>groups[r]===groups[i]));
            if(candidate===undefined)continue;
            const t=clone(s);t.lanes[lane].splice(t.lanes[lane].indexOf(candidate),1);t.claims[w]=candidate;t.phase[candidate]=1;
            if(lane!==w)counts.steals++;
            const bad=clone(t);bad.lanes[lane].push(candidate);mutant(bad,s,"conservation","ready conservation");
            add(t,s);
          }
        }else if(s.phase[i]===1){
          for(const phase of [0,2,3]){
            const t=clone(s);t.phase[i]=phase;if(phase===0){t.lanes[home[i]].push(i);counts.earlyPublish++}add(t,s)
          }
        }else {const t=clone(s);t.claims[w]=-1;add(t,s)}
      }
      for(let i=0;i<N;i++){
        if(s.phase[i]===2){const t=clone(s);t.phase[i]=0;t.lanes[home[i]].push(i);add(t,s)}
        if(s.phase[i]===3){const bad=clone(s);bad.phase[i]=0;bad.lanes[home[i]].push(i);mutant(bad,s,"retirement","retired owner revived")}
      }
    }
    if(!counts.steals||!counts.earlyPublish||!counts.blocked||Object.values(counts.mutants).some(x=>!x))throw Error("coverage");
    results.push({groups,home,workers:W,states:seen.size,...counts});
  }
  return results;
}
console.log(JSON.stringify(verifyGeneralizedClaims()));
