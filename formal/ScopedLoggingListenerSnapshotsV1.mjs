// Finite serialized reference: two slots, two report identities, one queue entry, epochs <=2.
// Not an implementation, scheduler liveness, I/O delivery or guest parity proof.
function verifyListenerRegistry() {
  const CAP=1, MAXGEN=2, live=e=>e.phase==="queued";
  const initial={current:0,slots:[{state:"active",gen:1},{state:"free",gen:0}],events:[{phase:"unused"},{phase:"unused"}]};
  const clone=x=>JSON.parse(JSON.stringify(x)), key=x=>JSON.stringify(x);
  const actions=[];
  for(const authorized of [false,true])actions.push({op:"replace",authorized});
  for(let slot=0;slot<2;slot++)for(let gen=0;gen<=MAXGEN;gen++)actions.push({op:"reclaim",slot,gen});
  for(let id=0;id<2;id++){
    for(const panic of [false,true])actions.push({op:"publish",id,panic});
    for(let slot=0;slot<2;slot++)for(let gen=0;gen<=MAXGEN;gen++)for(const failed of [false,true])actions.push({op:"finish",id,slot,gen,failed});
  }
  function transition(s,a,mutant){
    const n=clone(s), no=()=>({ok:false,n}), yes=()=>({ok:true,n});
    const count=n.events.filter(live).length;
    if(a.op==="replace"){
      const target=n.slots.findIndex((x,i)=>i!==n.current&&x.gen<MAXGEN&&(x.state==="free"||mutant==="reuse_pinned"&&x.state==="retired"));
      if((!a.authorized&&mutant!=="unauthorized_replace")||target<0)return no();
      n.slots[n.current].state="retired";
      n.slots[target].state="active";n.slots[target].gen++;
      n.current=target;return yes();
    }
    if(a.op==="reclaim"){
      const x=n.slots[a.slot];
      if(x.state!=="retired"||(x.gen!==a.gen&&mutant!=="stale_reclaim")||n.events.some(e=>live(e)&&e.slot===a.slot&&e.gen===x.gen))return no();
      x.state="free";return yes();
    }
    const e=n.events[a.id];
    if(a.op==="publish"){
      if(e.phase!=="unused")return no();
      if(count>=CAP){
        n.events[a.id]={phase:"done",panic:a.panic,control:a.panic&&mutant!=="control_gated",outcome:mutant==="full_success"?"delivered":"unavailable",emergency:1};
      } else {
        n.events[a.id]={phase:"queued",panic:a.panic,control:a.panic,slot:n.current,gen:n.slots[n.current].gen};
      }
      return yes();
    }
    if(!live(e)||e.slot!==a.slot||e.gen!==a.gen)return no();
    n.events[a.id]={phase:"done",panic:e.panic,control:e.control,outcome:a.failed?"failed":"delivered",emergency:a.failed?(mutant==="recursive_emergency"?2:1):0};
    return yes();
  }
  function violated(s,a,r){
    const {n,ok}=r;
    if(!ok&&key(s)!==key(n))return true;
    if(n.slots.filter(x=>x.state==="active").length!==1||n.slots[n.current].state!=="active")return true;
    if(n.events.filter(live).length>CAP)return true;
    for(let i=0;i<2;i++){
      const e=n.events[i],p=s.events[i],slot=n.slots[i],old=s.slots[i];
      if(slot.gen<old.gen||slot.gen>MAXGEN)return true;
      if(live(e)&&(n.slots[e.slot].state==="free"||n.slots[e.slot].gen!==e.gen))return true;
      if(e.phase!=="unused"&&e.panic!==e.control)return true;
      if(e.phase==="done"&&(!["failed","delivered","unavailable"].includes(e.outcome)||e.emergency!==(e.outcome==="delivered"?0:1)))return true;
      if(p.phase==="done"&&key(e)!==key(p))return true;
      if(a.op!=="publish"&&a.op!=="finish"&&key(e)!==key(p))return true;
    }
    if(a.op==="replace"){
      const available=s.slots.some((x,i)=>i!==s.current&&x.state==="free"&&x.gen<MAXGEN);
      if(ok!==(a.authorized&&available))return true;
    }else if(a.op==="reclaim"){
      const x=s.slots[a.slot];
      const allowed=x.state==="retired"&&x.gen===a.gen&&!s.events.some(e=>live(e)&&e.slot===a.slot&&e.gen===a.gen);
      if(ok!==allowed)return true;
    }else if(a.op==="publish"){
      if(ok!==(s.events[a.id].phase==="unused"))return true;
      if(ok){
        const e=n.events[a.id], full=s.events.filter(live).length===CAP;
        if(full?(e.phase!=="done"||e.outcome!=="unavailable"):(e.phase!=="queued"||e.slot!==s.current||e.gen!==s.slots[s.current].gen))return true;
      }
    }else{
      const e=s.events[a.id];if(ok!==(live(e)&&e.slot===a.slot&&e.gen===a.gen))return true;
      if(ok&&n.events[a.id].outcome!==(a.failed?"failed":"delivered"))return true;
    }
    return false;
  }
  const mutants=["unauthorized_replace","stale_reclaim","reuse_pinned","control_gated","full_success","recursive_emergency"];
  const witnesses={},counts=Object.fromEntries(mutants.map(m=>[m,0]));
  const states=[initial],seen=new Set([key(initial)]);
  let transitions=0,admitted=0;
  for(let i=0;i<states.length;i++)for(const a of actions){
    const s=states[i],r=transition(s,a,"reference");transitions++;
    if(violated(s,a,r))throw Error("reference invariant failed "+JSON.stringify({s,a,r}));
    if(r.ok)admitted++;
    const k=key(r.n);if(!seen.has(k)){seen.add(k);states.push(r.n)}
    for(const m of mutants){const mr=transition(s,a,m);if(violated(s,a,mr)){counts[m]++;witnesses[m]??={s,a,result:mr}}}
  }
  for(const m of mutants)if(!counts[m])throw Error("vacuous mutation gate: "+m);
  return {states:states.length,actions:actions.length,transitions,admitted,counts,witnesses};
}
console.log(JSON.stringify(verifyListenerRegistry()));
