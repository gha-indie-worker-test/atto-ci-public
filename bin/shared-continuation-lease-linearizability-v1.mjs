// Bounded abstract histories only: 2 threads, 2 operations each, invocation/effect/response.
// A separate sequential oracle checks return values, real-time precedence and final state.
function run(){
  const need=(v,m)=>{if(!v)throw Error(m)}, key=JSON.stringify;
  const seed=(p=[],e=[],closed=false,g=1)=>({g,closed,p,e});
  const cases=[
    {s:seed(),ops:[["retain",1,1],["retain",2,1],["retain",3,1],["retain",4,1]]},
    {s:seed([1],[2]),ops:[["claim",1,1],["release",2,1],["stop"],["reclaim"]]},
    {s:seed([],[1]),ops:[["advance",0,1],["retain",2,1],["release",1,1],["advance",0,1]]},
    {s:seed([1]),ops:[["cancel",1,1],["retain",2,1],["claim",1,1],["stop"]]},
    {s:seed([],[1],true),ops:[["release",1,0],["reclaim"],["release",1,1],["reclaim"]]},
    {s:seed([],[1],false,2),ops:[["release",1,1],["stop"],["release",1,2],["reclaim"]]},
    {s:seed([1]),ops:[["register",2,1],["cancel",1,1],["retain",3,1],["claim",1,1]]},
    {s:seed([],[1,2]),ops:[["release",1,1],["release",1,1],["retain",3,1],["release",2,1]]}
  ];
  // Independent sequential specification uses ordered arrays and returns immutable state.
  function spec(s,[op,id,g]){
    let n={...s,p:[...s.p],e:[...s.e]}, ok=false;
    const current=g===s.g, open=!s.closed, room=s.p.length+s.e.length<2;
    if(op==="register"&&open&&current&&room){n.p.push(id);ok=true;}
    if(op==="retain"&&open&&current&&room){n.e.push(id);ok=true;}
    if(op==="claim"&&open&&current&&s.p.includes(id)){n.p=n.p.filter(v=>v!==id);n.e.push(id);ok=true;}
    if(op==="cancel"&&current&&s.p.includes(id)){n.p=n.p.filter(v=>v!==id);ok=true;}
    if(op==="release"&&current&&s.e.includes(id)){n.e=n.e.filter(v=>v!==id);ok=true;}
    if(op==="advance"&&open&&current&&s.e.length===0){n.g++;n.p=[];ok=true;}
    if(op==="stop"&&open){n.closed=true;n.p=[];ok=true;}
    if(op==="reclaim")ok=s.closed&&s.p.length+s.e.length===0;
    n.p.sort((a,b)=>a-b);n.e.sort((a,b)=>a-b);
    return [n,ok];
  }
  // Candidate abstract implementation uses a receipt map. Each operation has invocation,
  // effect, response; its effect is atomic except the explicitly injected defects.
  function candidate(initial,ops,schedule,mutant){
    let closed=initial.closed,g=initial.g;
    const slots=new Map([...initial.p.map(i=>[i,"P"]),...initial.e.map(i=>[i,"E"])]);
    const h=ops.map(op=>({op})),pc=[0,0], snapshots=[];
    for(let t=0;t<schedule.length;t++){
      const thread=schedule[t],step=pc[thread]++,i=thread*2+Math.floor(step/3),phase=step%3;
      const [op,id,expected]=ops[i];
      if(phase===0){h[i].start=t;snapshots[i]={room:slots.size<2,open:!closed,current:expected===g};continue;}
      if(phase===2){h[i].end=t;continue;}
      let ok=false;const current=expected===g,open=!closed;
      switch(op){
        case "register":case "retain":{
          const permitted=mutant==="split-admission"&&op==="retain"?snapshots[i].room&&snapshots[i].open&&snapshots[i].current:open&&current&&slots.size<2;
          if(permitted){slots.set(id,op==="register"?"P":"E");ok=true;}break;
        }
        case "claim":if(open&&current&&slots.get(id)==="P"){slots.set(id,"E");ok=true;}break;
        case "cancel":if(current&&slots.get(id)==="P"){slots.delete(id);ok=true;}break;
        case "release":if((current||mutant==="stale-release")&&slots.get(id)==="E"){slots.delete(id);ok=true;}break;
        case "advance":if(open&&current&&![...slots.values()].includes("E")){g++;slots.clear();ok=true;}break;
        case "stop":if(open){closed=true;for(const [k,v] of slots)if(v==="P"||mutant==="stop-refund")slots.delete(k);ok=true;}break;
        case "reclaim":ok=closed&&(mutant==="early-reclaim"||slots.size===0);break;
      }
      h[i].ok=ok;
    }
    const final={g,closed,p:[...slots].filter(x=>x[1]==="P").map(x=>x[0]).sort((a,b)=>a-b),e:[...slots].filter(x=>x[1]==="E").map(x=>x[0]).sort((a,b)=>a-b)};
    return {h,final};
  }
  function linear(initial,{h,final}){
    function search(s,mask){
      if(mask===15)return key(s)===key(final);
      for(let i=0;i<4;i++){
        if(mask&(1<<i))continue;
        if(h.some((a,j)=>!(mask&(1<<j))&&j!==i&&a.end<h[i].start))continue;
        const [n,ok]=spec(s,h[i].op);if(ok===h[i].ok&&search(n,mask|(1<<i)))return true;
      }
      return false;
    }
    return search(initial,0);
  }
  const schedules=[];
  function enumerate(a,b,s){if(a===6&&b===6){schedules.push(s);return;}if(a<6)enumerate(a+1,b,[...s,0]);if(b<6)enumerate(a,b+1,[...s,1]);}
  enumerate(0,0,[]);
  let histories=0;const defects=["split-admission","stale-release","stop-refund","early-reclaim"],counterexamples={};
  for(const [i,c] of cases.entries())for(const schedule of schedules){
    need(linear(c.s,candidate(c.s,c.ops,schedule,"")),"non-linearizable reference");
    histories++;
    for(const d of defects)if(!counterexamples[d]&&!linear(c.s,candidate(c.s,c.ops,schedule,d)))counterexamples[d]={case:i,schedule:schedule.join("")};
  }
  need(defects.every(d=>counterexamples[d]),"undetected mutation");
  return {scope:"BOUNDED_ABSTRACT_HISTORY_LINEARIZABILITY_ONLY",cases:cases.length,schedulesPerCase:schedules.length,histories,mutantsDetected:defects.length,counterexamples,productionRefinement:"NOT_VERIFIED"};
}
console.log(JSON.stringify(run()));
