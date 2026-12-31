// Bounded host timer callback identity model; no actual runtime refinement.
function verify(mutation="none") {
  // One logical timer, at most four physical registrations. Delivery of any
  // retired callback is possible repeatedly; logical retirement is terminal.
  const start={live:true,active:1,issued:1,settled:0,reads:0};
  const seen=new Set(), queue=[{s:start,trace:[]}];let edges=0,stale=0,terminal=0;
  const key=s=>JSON.stringify(s);
  seen.add(key(start));
  for(let i=0;i<queue.length;i++){
    const {s,trace}=queue[i];
    if(!s.live)terminal++;
    const moves=[];
    if(s.live)moves.push(["cancel",{...s,live:false,active:mutation==="retain-on-cancel"?s.active:0,settled:s.settled+1}]);
    for(let ticket=1;ticket<=s.issued;ticket++){
      const valid=s.live&&s.active===ticket;
      if(!valid){
        stale++;
        moves.push(["stale:"+ticket,mutation==="accept-stale"&&s.live?{...s,active:0,reads:s.reads+1}:s]);
        continue;
      }
      if(s.issued<4)moves.push(["early:"+ticket,{...s,issued:s.issued+1,active:mutation==="reuse-id"?ticket:s.issued+1,reads:s.reads+1}]);
      moves.push(["due:"+ticket,{...s,live:false,active:0,settled:s.settled+1,reads:s.reads+1}]);
    }
    for(const [action,n] of moves){
      edges++;
      let fault=null;
      if(action.startsWith("stale:")&&key(s)!==key(n))fault="stale receipt changes state";
      else if(n.live?(n.active!==n.issued||n.settled!==0):(n.active!==0||n.settled!==1))fault="one live identity or exactly one retirement";
      else if(n.reads>s.reads+1||n.reads>n.issued)fault="callback clock sampling census";
      else if(!s.live&&key(s)!==key(n))fault="terminal mutation";
      if(fault)return {fault,trace:[...trace,action],states:queue.length,edges,stale,terminal};
      const k=key(n);if(!seen.has(k)){seen.add(k);queue.push({s:n,trace:[...trace,action]});}
    }
  }
  return {states:queue.length,edges,stale,terminal};
}
const baseline=verify();
const mutants=Object.fromEntries(["accept-stale","retain-on-cancel","reuse-id"].map(m=>[m,verify(m)]));
if(baseline.fault||Object.values(mutants).some(x=>!x.fault)||baseline.states!==12||baseline.edges!==37||baseline.stale!==26)throw Error("bad model");
console.log(JSON.stringify({baseline,mutants},null,2));
