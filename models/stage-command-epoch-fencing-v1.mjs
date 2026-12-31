// Candidate Stage/Ensemble serialized lifecycle model; NOT production or compiled guest evidence.
function explore(fault="") {
  // Bounded reference: two actors, one stage name, two stage incarnations.
  // A prepared resource is not visible until the whole stage commits.
  const initial={epoch:0,phase:"idle",actors:[{held:false,member:false,sub:false},{held:false,member:false,sub:false}]};
  const key=s=>JSON.stringify(s);
  const ops=[{k:"start"}];
  for(const e of [1,2])for(const k of ["commit","retire"])ops.push({k,e});
  for(const e of [1,2]) for(const a of [0,1]) for(const k of ["prepare","subscribe","leave","deliver","release"]) ops.push({k,e,a});
  const states=[initial],seen=new Set([key(initial)]),witness=new Set();
  let edges=0,denials=0,deliveries=0;
  function step(s,o){
    const t=JSON.parse(key(s)),a=t.actors[o.a],current=o.e===s.epoch;
    let delivered=false;
    switch(o.k){
      case "start": if(s.phase==="idle"&&s.epoch<2){t.epoch++;t.phase="preparing"} break;
      case "commit": if((current||fault==="staleCommit")&&s.phase==="preparing"&&(fault==="partialCommit"?s.actors.some(x=>x.held):s.actors.every(x=>x.held)))t.phase="live";break;
      case "retire": if((current||fault==="staleRetire")&&["preparing","live"].includes(s.phase)){t.phase=s.actors.some(x=>x.held)?"retiring":"idle";for(const x of t.actors){x.member=false;x.sub=false}}break;
      case "prepare": if(current&&s.phase==="preparing"&&!a.held){a.held=true;a.member=true;a.sub=fault==="implicitSubscribe"}break;
      case "subscribe": if(current&&["preparing","live"].includes(s.phase)&&a.held&&a.member)a.sub=true;break;
      case "leave": if(current&&s.phase==="live"&&a.member){a.member=false;if(fault!=="retainSubscription")a.sub=false}break;
      case "deliver": delivered=current&&(s.phase==="live"||(fault==="earlyDelivery"&&s.phase==="preparing"))&&a.held&&a.member&&a.sub;break;
      case "release": if((current||fault==="staleRelease")&&s.phase==="retiring"&&a.held){a.held=false;if(!t.actors.some(x=>x.held))t.phase="idle"}break;
    }
    return {t,delivered};
  }
  const check=(v,msg)=>{if(!v)throw Error(msg)};
  for(let i=0;i<states.length;i++){
    const s=states[i];
    for(const o of ops){
      edges++;
      const {t,delivered}=step(s,o),same=key(s)===key(t);
      const a=s.actors[o.a],current=o.e===s.epoch;
      if(o.k==="deliver"){
        const expected=current&&s.phase==="live"&&a.held&&a.member&&a.sub;
        check(delivered===expected&&same,"delivery visibility");
        if(delivered){deliveries++;witness.add("live-delivery")}
        else if(s.phase==="preparing"&&a.sub&&current)witness.add("staged-subscription-hidden");
        else if(s.phase==="live"&&a.member&&!a.sub&&current)witness.add("membership-not-subscription");
      }
      if(o.e!==undefined&&!current){check(same&&!delivered,"stale identity changed successor");denials++;if(s.epoch===2&&o.e===1&&o.k==="release"&&s.phase==="retiring"&&a.held)witness.add("stale-release-denied");if(s.epoch===2&&o.e===1&&o.k==="commit"&&s.phase==="preparing"&&s.actors.every(x=>x.held))witness.add("stale-commit-denied");if(s.epoch===2&&o.e===1&&o.k==="retire"&&s.phase==="live")witness.add("stale-retire-denied")}
      if(o.k==="prepare"&&!same)check(!t.actors[o.a].sub,"join implicitly subscribed");
      if(current&&o.k==="commit"&&s.phase==="preparing"&&!s.actors.every(x=>x.held)){check(same,"partial stage commit");witness.add("partial-commit-denied")}
      if(current&&s.phase==="preparing"&&o.k==="retire"&&s.actors.some(x=>x.held)&&!s.actors.every(x=>x.held))witness.add("partial-start-rollback");
      if(o.k==="leave"&&!same)witness.add("live-leave");
      if(o.k==="release"&&!same&&t.phase==="idle")witness.add("complete-cleanup");
      if(o.k==="start"&&t.epoch===2&&s.epoch===1)witness.add("name-reuse");
      check(t.actors.every(x=>!x.sub||x.member&&x.held),"subscription outlived membership");
      check(t.phase!=="idle"||t.actors.every(x=>!x.held&&!x.member&&!x.sub),"idle leak");
      check(t.phase!=="retiring"||t.actors.every(x=>!x.member&&!x.sub),"retirement visibility");
      check(t.phase!=="live"||t.actors.every(x=>x.held),"partial live stage");
      const k=key(t);if(!seen.has(k)){seen.add(k);states.push(t)}
    }
  }
  check(witness.size===11,"missing reachability witness "+[...witness]);
  return {states:states.length,edges,denials,deliveries,witness:[...witness].sort()};
}
const result=explore();
const faults=['partialCommit','implicitSubscribe','retainSubscription','earlyDelivery','staleRelease','staleCommit','staleRetire'];
for(const fault of faults){let rejected=false;try{explore(fault)}catch(e){const expected={partialCommit:"partial stage commit",implicitSubscribe:"join implicitly subscribed",retainSubscription:"subscription outlived membership",earlyDelivery:"delivery visibility",staleRelease:"stale identity changed successor",staleCommit:"stale identity changed successor",staleRetire:"stale identity changed successor"}[fault];if(e.message!==expected)throw e;rejected=true}if(!rejected)throw Error('undetected mutation: '+fault)}
console.log(JSON.stringify({...result,mutants:faults.length}));
