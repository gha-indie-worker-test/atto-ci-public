// Two reusable abstract callable slots, two incarnations each.
// Finite sequential interleaving model, not production runtime evidence.
const report = (function checkIncarnations() {
  const actions=["create","park","cancel","retire","drop","deliver1","deliver2"];
  const start={gen:0,phase:"empty",pins:0,retired:0,delivered:0};
  function step(s,a,mut){
    const t={...s};
    if(a==="create"){if(!["empty","dead"].includes(s.phase)||s.gen===2)return null;t.gen++;t.phase="live";t.delivered=0;}
    else if(a==="park"){if(s.phase!=="live")return null;t.phase="parked";t.pins=1;}
    else if(a==="cancel"){if(s.phase!=="parked")return null;t.phase="cancelled";}
    else if(a==="retire"){if(s.phase!=="cancelled"&&s.phase!=="completed")return null;t.phase="retired";t.pins=0;t.retired=s.gen;}
    else if(a==="drop"){if(s.phase!=="retired"&&!(mut==="early-drop"&&s.phase==="cancelled"))return null;t.phase="dead";}
    else if(a.startsWith("deliver")){
      const g=Number(a.slice(-1));
      if(s.phase!=="parked"&&!(mut==="duplicate-completion"&&s.phase==="completed")&&!(mut==="cancelled-delivery"&&s.phase==="cancelled"))return null;
      if(g!==s.gen&&mut!=="stale-generation")return null;
      t.phase="completed";t.delivered++;
    }else throw Error(a);
    return t;
  }
  function invariant(s,t,a){
    if(a.startsWith("deliver")&&(Number(a.slice(-1))!==s.gen||s.phase!=="parked"||t.delivered!==1))return "single current live completion";
    if(t.pins!==Number(["parked","cancelled","completed"].includes(t.phase)))return "pin until retirement";
    if(t.phase==="dead"&&t.retired!==t.gen)return "retire current generation before drop";
    return null;
  }
  function explore(mut){
    const initial={a:start,b:start}, queue=[{s:initial,path:[]}],seen=new Set([JSON.stringify(initial)]);let accepted=0,rejected=0;
    for(let i=0;i<queue.length;i++){const {s,path}=queue[i];for(const dst of ["a","b"])for(const src of ["a","b"])for(const action of actions){
      const delivery=action.startsWith("deliver");
      if(!delivery&&src!==dst)continue;
      // Only actually issued tickets can be replayed: previous generations
      // parked before retirement; the current one issued at first park.
      const g=delivery?Number(action.slice(-1)):0;
      if(delivery&&(g>s[src].gen||(g===s[src].gen&&s[src].phase==="live"))){rejected++;continue;}
      let t=null;
      if(src===dst||delivery&&mut==="wrong-slot")t=step(s[dst],action,mut);
      if(!t){rejected++;continue;}
      accepted++;const bad=src!==dst?"slot identity":invariant(s[dst],t,action);
      const trace=[...path,{dst,src,action}];if(bad)return {bad,trace,states:seen.size,accepted,rejected};
      const next={...s,[dst]:t},key=JSON.stringify(next);if(!seen.has(key)){seen.add(key);queue.push({s:next,path:trace});}
    }}
    return {states:seen.size,accepted,rejected,bad:null};
  }
  const base=explore("");if(base.bad)throw Error(JSON.stringify(base));
  const mutants=["stale-generation","wrong-slot","duplicate-completion","cancelled-delivery","early-drop"].map(m=>({mutation:m,...explore(m)}));
  if(mutants.some(m=>!m.bad))throw Error(JSON.stringify(mutants));
  return {base,mutants};
})();
console.log(JSON.stringify(report,null,2));
