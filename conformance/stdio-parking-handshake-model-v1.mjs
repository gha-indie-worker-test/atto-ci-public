// Finite abstract parking handshake model, not a production scheduler proof.
function verifyParkingHandshake(){
  // Abstract atomic owner-lane transitions; no production concurrency claim.
  const initial=Array.from({length:2},()=>({generation:1,phase:"idle",ready:false,delivered:0}));
  const copy=s=>s.map(x=>({...x})), key=s=>JSON.stringify(s);
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  function invariant(s){
    for(const p of s){
      assert(p.generation>=1&&p.generation<=2,"bounded generation");
      assert(p.delivered===0||p.delivered===1,"duplicate delivery");
      assert(p.phase!=="parked"||!p.ready,"lost wakeup: ready but parked");
      assert(p.phase!=="runnable"||p.ready,"spurious runnable");
      assert(p.phase!=="resumed"||(p.ready&&p.delivered===1),"resume without receipt");
      assert(p.delivered===0||p.phase==="resumed","delivery outside resume");
      assert(!["idle","retired"].includes(p.phase)||(!p.ready&&p.delivered===0),"stale generation state");
    }
  }
  function transition(s,i,action,generation,mutant=""){
    const t=copy(s),p=t[i];
    if(action==="submit"&&p.phase==="idle")p.phase="arming";
    else if(action==="park"&&p.phase==="arming")p.phase=p.ready&&mutant!=="blind-park"?"runnable":"parked";
    else if(action==="complete"){
      if((generation!==p.generation&&mutant!=="stale-complete")||!["arming","parked"].includes(p.phase)||p.ready)return t;
      p.ready=true;if(p.phase==="parked"&&mutant!=="lost-wake")p.phase="runnable";
    }else if(action==="dispatch"&&p.phase==="runnable"){p.phase="resumed";p.delivered++}
    else if(action==="retire"&&p.phase!=="retired"){p.phase="retired";p.ready=false;p.delivered=0}
    else if(action==="restart"&&p.phase==="retired"&&p.generation<2){p.generation++;p.phase="idle";}
    return t;
  }
  const actions=["submit","park","complete","dispatch","retire","restart"];
  const work=[initial], seen=new Set([key(initial)]);
  let edges=0,staleChecks=0,progressChecks=0;
  for(let index=0;index<work.length;index++){
    const s=work[index];invariant(s);
    for(let i=0;i<2;i++){
      const p=s[i];
      if(p.ready&&["arming","runnable"].includes(p.phase)){
        // Conditional progress: if the owner schedules the enabled steps
        // and no retirement intervenes, a ready generation resumes in <=2.
        let t=copy(s);if(p.phase==="arming")t=transition(t,i,"park",p.generation);
        t=transition(t,i,"dispatch",p.generation);
        assert(t[i].phase==="resumed"&&t[i].delivered===1,"bounded progress");
        progressChecks++;
      }
      for(const a of actions)for(const g of a==="complete"?[1,2]:[p.generation]){
        const t=transition(s,i,a,g);edges++;
        invariant(t);assert(key([t[1-i]])===key([s[1-i]]),"cross-owner mutation");
        if(a==="complete"&&g!==p.generation){assert(key(t)===key(s),"stale completion mutation");staleChecks++}
        const k=key(t);if(!seen.has(k)){seen.add(k);work.push(t)}
      }
    }
  }
  let negative=0;
  for(const [mutant,steps] of [
    ["blind-park",[["submit",1],["complete",1],["park",1]]],
    ["lost-wake",[["submit",1],["park",1],["complete",1]]],
    ["stale-complete",[["retire",1],["restart",1],["submit",2],["complete",1]]]
  ]){
    let s=copy(initial),rejected=false;
    for(const [a,g] of steps){
      const t=transition(s,0,a,g,mutant);
      try{invariant(t);if(a==="complete"&&g!==s[0].generation)assert(key(t)===key(s),"stale completion mutation")}catch{rejected=true;break}
      s=t;
    }
    assert(rejected,"negative mutation survived: "+mutant);negative++;
  }
  return {states:seen.size,transitions:edges,staleChecks,progressChecks,negative};
}
console.log(JSON.stringify(verifyParkingHandshake()));
