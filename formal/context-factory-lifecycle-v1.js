// Bounded executable reference model, not compiler or runtime refinement.
// One allocator generation, one storage slot, at most two reservations and two fields.
// Run: node formal/context-factory-lifecycle-v1.js
function verifyContextLifecycle() {
  const initial={active:true,generation:0,capture:null,phase:"empty",fields:0,reservations:0,releases:0,initialized:0,dropped:0};
  const actions=["bind","drop_factory","reserve_factory","reserve_direct","begin_placement","init_field","publish","fail","destroy","cleanup_field","release","close","retire","foreign_reserve","quota_denied"];
  function step(s,a) {
    const n={...s};
    switch(a) {
      case "bind": if(!s.active||s.capture!==null)return null; n.capture=s.generation; break;
      case "drop_factory": if(s.capture===null)return null; n.capture=null; break;
      case "reserve_factory": if(s.capture!==s.generation)return null;
      case "reserve_direct": if(!s.active||s.phase!=="empty"||s.reservations===2)return null; n.phase="reserved"; n.reservations++; break;
      case "begin_placement": if(!s.active||s.phase!=="reserved")return null; n.phase="building"; break;
      case "init_field": if(!s.active||s.phase!=="building"||s.fields===2)return null; n.fields++; n.initialized++; break;
      case "publish": if(!s.active||s.phase!=="building"||s.fields!==2)return null; n.phase="live"; break;
      case "fail": if(s.phase!=="reserved"&&s.phase!=="building")return null; n.phase="cleanup"; break;
      case "destroy": if(s.phase!=="live")return null; n.phase="cleanup"; break;
      case "cleanup_field": if(s.phase!=="cleanup"||s.fields===0)return null; n.fields--; n.dropped++; break;
      case "release": if(s.phase!=="cleanup"||s.fields!==0)return null; n.phase="empty"; n.releases++; break;
      case "close": if(!s.active||s.phase!=="empty"||s.capture!==null)return null; n.active=false; n.generation++; break;
      case "retire": if(!s.active||s.phase!=="empty")return null; n.active=false; n.generation++; break;
      case "foreign_reserve": case "quota_denied": return null;
      default: throw Error("unknown action");
    }
    return n;
  }
  function invariant(s) {
    return s.reservations-s.releases===(s.phase==="empty"?0:1)
      && s.initialized-s.dropped===s.fields
      && s.fields>=0 && s.fields<=2
      && (s.phase!=="live"||s.fields===2)
      && (!["empty","reserved"].includes(s.phase)||s.fields===0)
      && (s.active||s.phase==="empty")
      && (s.active?s.generation===0:s.generation===1);
  }
  function edge(s,a,n) {
    if(!invariant(n)) return false;
    if(n.reservations-s.reservations!==(["reserve_direct","reserve_factory"].includes(a)?1:0))return false;
    if(n.releases-s.releases!==(a==="release"?1:0))return false;
    if(a==="bind"&&(n.phase!==s.phase||n.fields!==s.fields||n.capture!==s.generation))return false;
    if(a==="reserve_factory"&&(!s.active||s.capture!==s.generation))return false;
    if(["foreign_reserve","quota_denied"].includes(a))return false;
    if(a==="publish"&&(s.phase!=="building"||s.fields!==2))return false;
    if(a==="release"&&(s.phase!=="cleanup"||s.fields!==0))return false;
    return true;
  }
  const queue=[initial],seen=new Set([JSON.stringify(initial)]),witness=new Set();
  let accepted=0,denied=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    if(!invariant(s))throw Error("state invariant");
    for(const a of actions){
      const n=step(s,a);
      if(n===null){denied++;if(a==="reserve_factory"&&!s.active&&s.capture!==null)witness.add("stale_denied");if(a==="close"&&s.active&&s.capture!==null&&s.phase==="empty")witness.add("loan_close_denied");continue;}
      accepted++;
      if(!edge(s,a,n))throw Error("transition invariant: "+a);
      if(a==="fail")witness.add("rollback_"+s.fields);
      if(a==="publish")witness.add("publish");
      if(a==="release"&&n.reservations===2)witness.add("reuse");
      if(a==="retire"&&s.capture!==null)witness.add("retire_bound");
      const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push(n);}
    }
  }
  for(const w of ["stale_denied","loan_close_denied","rollback_0","rollback_1","rollback_2","publish","reuse","retire_bound"])if(!witness.has(w))throw Error("unreached "+w);
  const reserved=step(initial,"reserve_direct"), building=step(reserved,"begin_placement"), bound=step(initial,"bind"), stale=step(bound,"retire");
  const mutations=[
    [initial,"bind",{...reserved,capture:0}],
    [building,"publish",{...building,phase:"live"}],
    [initial,"release",{...initial,releases:1}],
    [stale,"reserve_factory",{...stale,phase:"reserved",reservations:1}],
    [initial,"quota_denied",reserved],
    [initial,"foreign_reserve",reserved]
  ];
  for(const [s,a,n] of mutations)if(edge(s,a,n))throw Error("mutation survived "+a);
  return {reachable_states:seen.size,accepted_transitions:accepted,denied_transitions:denied,required_witnesses:witness.size,negative_controls:mutations.length};
}
console.log(JSON.stringify(verifyContextLifecycle()));
