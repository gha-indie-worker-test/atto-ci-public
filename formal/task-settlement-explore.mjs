// Bounded reference model: one slot, two generations, one execution pin,
// two cleanup registrations. NOT an implementation or weak-memory proof.
function explore(mutation = "none") {
  const initial = {gen:1,epoch:1,phase:"LIVE",pin:0,registered:0,popped:0,published:0,bad:""};
  const key = s => JSON.stringify(s);
  const pending = [{s:initial,trace:[]}], seen = new Set([key(initial)]);
  let edges = 0;
  function invariant(s) {
    if (s.bad) return s.bad;
    if (s.gen !== s.epoch || s.gen < 1 || s.gen > 2) return "generation-wrap";
    if (s.published !== (s.phase === "LIVE" ? 0 : 1)) return "settlement-count";
    if (s.popped > s.registered) return "cleanup-count";
    if (s.phase === "RETIRED" && (s.pin || s.popped !== s.registered)) return "premature-reclaim";
    return null;
  }
  for (let i=0;i<pending.length;i++) {
    const {s,trace}=pending[i];
    const out=[];
    const add=(action,patch)=>out.push({action,s:{...s,...patch}});
    const terminal=s.phase==="DONE"||s.phase==="CANCELLED";
    for (const g of [0,1,2,3]) {
      const match=g===s.gen;
      if ((match||mutation==="stale-acquire") && !s.pin && (s.phase==="LIVE"||(mutation==="terminal-resume"&&terminal)))
        add("acquire("+g+")",{pin:1,bad:!match?"stale-acquire":s.phase!=="LIVE"?"terminal-resume":""});
      if (match && (s.phase==="LIVE"||(mutation==="double-settle"&&terminal))) {
        add("cancel("+g+")",{phase:"CANCELLED",published:s.published+1});
        if(s.pin) add("complete("+g+")",{phase:"DONE",published:s.published+1});
      }
    }
    if(s.pin) add("release",{pin:0});
    if(s.phase==="LIVE"&&s.pin&&s.registered<2) add("register",{registered:s.registered+1});
    if(terminal&&!s.pin&&s.popped<s.registered) {
      add("pop("+ (s.registered-s.popped) +")",{popped:s.popped+1});
      if(mutation==="non-lifo"&&s.registered-s.popped>1) add("pop(1)",{popped:s.popped+1,bad:"non-lifo"});
    }
    if(terminal&&!s.pin&&s.popped===s.registered&&mutation==="duplicate-cleanup"&&s.registered>0)
      add("pop-again",{popped:s.popped+1});
    if(terminal&&(!s.pin||mutation==="reclaim-pinned")&&s.popped===s.registered)
      add("retire",{phase:"RETIRED"});
    if(s.phase==="RETIRED"&&(s.gen<2||mutation==="wrap"))
      add("reuse",{gen:s.gen===2?1:s.gen+1,epoch:s.epoch+1,phase:"LIVE",pin:0,registered:0,popped:0,published:0});
    for(const next of out){
      edges++;
      const t=[...trace,next.action];
      const error=invariant(next.s);
      if(error) return {mutation,error,trace:t,states:seen.size,edges};
      const k=key(next.s);
      if(!seen.has(k)){seen.add(k);pending.push({s:next.s,trace:t});}
    }
  }
  return {mutation,states:seen.size,edges};
}
const mutations=["stale-acquire","terminal-resume","double-settle","non-lifo","duplicate-cleanup","reclaim-pinned","wrap"];
const expected=["stale-acquire","terminal-resume","settlement-count","non-lifo","cleanup-count","premature-reclaim","generation-wrap"];
function verify(){
 const baseline=explore();
 if(baseline.error||baseline.states<50) throw Error(JSON.stringify(baseline));
 const controls=mutations.map(explore);
 controls.forEach((c,i)=>{if(c.error!==expected[i])throw Error(JSON.stringify(c));});
 return {baseline,controls};
}
console.log(JSON.stringify(verify(),null,2));
