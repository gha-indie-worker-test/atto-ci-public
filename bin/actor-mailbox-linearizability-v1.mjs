// Bounded reference only. No backend execution or weak-memory claim.
console.log(JSON.stringify((function qualify() {
  // MODEL_ONLY. Three concurrent calls, four microsteps each.
  // The candidate models a serialized publication critical section; the oracle
  // does not see the candidate's linearization points.
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const base=(q=[],p=[])=>({closed:false,q:[...q],p:[...p]});
  const canon=s=>JSON.stringify([s.closed,s.q,[...s.p].sort()]);
  const copy=s=>({closed:s.closed,q:[...s.q],p:[...s.p]});
  const scenarios=[
    {name:"reserve-close-commit",s:base([],["b"]),ops:[["reserve","a"],["close"],["commit","b"]]},
    {name:"poll-abort-poll",s:base(["a","b"]),ops:[["poll"],["abort"],["poll"]]},
    {name:"commit-abort-rollback",s:base([],["b"]),ops:[["commit","b"],["abort"],["rollback","b"]]},
    {name:"reserve-reserve-poll",s:base(["b"]),ops:[["reserve","a"],["reserve","c"],["poll"]]},
    {name:"poll-close-commit",s:base(["a"],["b"]),ops:[["poll"],["close"],["commit","b"]]},
    {name:"abort-close-reserve",s:base(["b"],["c"]),ops:[["abort"],["close"],["reserve","a"]]},
    {name:"poll-poll-close",s:base(["a"]),ops:[["poll"],["poll"],["close"]]},
    {name:"commit-commit-close",s:base([],["b"]),ops:[["commit","b"],["commit","b"],["close"]]},
  ];
  function spec(s,[op,id]){
    let q=s.q,p=s.p,c=s.closed;
    switch(op){
      case "reserve":
        if(c)return [s,"closed"];
        if(q.length+p.length>=2)return [s,"full"];
        if(p.includes(id)||q.includes(id))return [s,"ticket"];
        return [{closed:c,q,p:[...p,id]},"ok"];
      case "commit":
        if(c)return [s,"closed"];
        if(!p.includes(id))return [s,"ticket"];
        return [{closed:c,q:[...q,id],p:p.filter(x=>x!==id)},"ok"];
      case "rollback":
        if(!p.includes(id))return [s,"ticket"];
        return [{closed:c,q,p:p.filter(x=>x!==id)},"ok"];
      case "poll":
        return q.length?[{closed:c,q:q.slice(1),p},"message:"+q[0]]:[s,c?"closed_drained":"open_empty"];
      case "close":return [{closed:true,q,p:[]},"ok"];
      case "abort":return [{closed:true,q:[],p:[]},"discard:"+q.length];
      default:throw Error("unknown op");
    }
  }
  function publish(s,[op,id],preview,mutant){
    switch(op){
      case "reserve":
        if(mutant==="stale_reserve"?!preview.open:s.closed)return "closed";
        if(mutant==="stale_capacity"?preview.full:s.q.length+s.p.length>=2)return "full";
        if(s.p.includes(id)||s.q.includes(id))return "ticket";
        s.p.push(id);return "ok";
      case "commit":{
        if(s.closed)return "closed";
        const i=s.p.indexOf(id);
        if(i<0){if(mutant!=="duplicate_commit"||!preview.pending)return "ticket";}
        else s.p.splice(i,1);
        s.q.push(id);return "ok";
      }
      case "rollback":{
        const i=s.p.indexOf(id);if(i<0)return "ticket";s.p.splice(i,1);return "ok";
      }
      case "poll":
        if(mutant==="stale_poll"&&preview.first!==null){
          s.q.shift();return "message:"+preview.first;
        }
        return s.q.length?"message:"+s.q.shift():s.closed?"closed_drained":"open_empty";
      case "close":
        s.closed=true;s.p.length=0;
        if(mutant==="close_discards")s.q.length=0;
        return "ok";
      case "abort":{
        const n=s.q.length;s.closed=true;s.q.length=0;
        if(mutant!=="abort_leaks_reservation")s.p.length=0;
        return "discard:"+n;
      }
    }
    throw Error("unknown operation");
  }
  function linearizable(initial,ops,calls,final){
    function search(state,mask){
      if(mask===7)return canon(state)===canon(final);
      for(let i=0;i<3;i++){
        if(mask&(1<<i))continue;
        let blocked=false;
        for(let j=0;j<3;j++)if(!(mask&(1<<j))&&calls[j].end<calls[i].start)blocked=true;
        if(blocked)continue;
        const [next,out]=spec(state,ops[i]);
        if(out===calls[i].result&&search(next,mask|(1<<i)))return true;
      }
      return false;
    }
    return search(initial,0);
  }
  function explore(sc,mutant=null){
    let complete=0,events=0,bad=null;
    const init=Array.from({length:3},()=>({pc:0,start:-1,end:-1,result:null,preview:null}));
    function dfs(s,calls,t,trace){
      if(bad)return;
      if(t===12){
        complete++;
        if(!linearizable(sc.s,sc.ops,calls,s))
          bad={schedule:trace,results:calls.map(c=>c.result),final:canon(s)};
        return;
      }
      for(let i=0;i<3;i++){
        const c=calls[i];if(c.pc===4)continue;
        events++;
        const n=copy(s),cs=calls.slice(),v={...c,pc:c.pc+1};cs[i]=v;
        if(c.pc===0)v.start=t;
        if(c.pc===1)v.preview={open:!s.closed,full:s.q.length+s.p.length>=2,first:s.q[0]??null,pending:s.p.includes(sc.ops[i][1])};
        if(c.pc===2)v.result=publish(n,sc.ops[i],v.preview,mutant);
        if(c.pc===3)v.end=t;
        dfs(n,cs,t+1,trace+i);
        if(bad)return;
      }
    }
    dfs(copy(sc.s),init,0,"");
    return {complete,events,bad};
  }
  const results=scenarios.map(sc=>({name:sc.name,...explore(sc)}));
  for(const r of results)assert(r.bad===null&&r.complete===34650,"valid candidate failed: "+r.name);
  const mutants=["stale_reserve","stale_capacity","duplicate_commit","stale_poll","close_discards","abort_leaks_reservation"];
  const witnesses=mutants.map(m=>{
    for(const sc of scenarios){const r=explore(sc,m);if(r.bad)return {mutation:m,scenario:sc.name,...r.bad};}
    throw Error("mutation not detected: "+m);
  });
  return {scenarios:results.length,histories:results.reduce((n,r)=>n+r.complete,0),microsteps:results.reduce((n,r)=>n+r.events,0),mutations:witnesses.length,witnesses,compiledGuestExecuted:false,runtimeRefinementProven:false};
})()));
