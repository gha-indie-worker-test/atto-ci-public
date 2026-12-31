// Finite-state specification, not a refinement proof of a backend.
// Two carriers, two actor generations, two suspensions/generation,
// three abstract guest execution units and two reserved cleanup units.
const BUDGET = 3, CLEANUP = 2;
const initial = () => ({phase:"ready", generation:1, epoch:0, owner:0,
  spent:0, charged:0, cleanup:0, published:false});
const key = s => JSON.stringify(s);
function* actions(s) {
  for (const carrier of [1,2]) {
    yield {kind:"claim",carrier};
    yield {kind:"cleanup-claim",carrier};
  }
  for (const generation of [1,2])
    for (const epoch of [0,1,2]) yield {kind:"wake",generation,epoch};
  for (const kind of ["charge","suspend","stop","exit","finish","checkpoint",
    "cleanup-charge","cleanup-finish","restart","wait"]) yield {kind};
}
function step(s,a,mutation) {
  const next = {...s};
  const set = changes => Object.assign(next,changes);
  switch (a.kind) {
    case "claim":
      if (s.phase !== "ready" && !(mutation==="double-claim" && s.phase==="running")) return null;
      if (s.spent>=BUDGET) return null;
      set({phase:"running",owner:s.owner|a.carrier}); break;
    case "charge":
      if (!["running","stopping"].includes(s.phase) || s.spent>=BUDGET) return null;
      set({spent:s.spent+1,charged:s.charged+1}); break;
    case "suspend":
      if(s.phase!=="running" || s.spent>=BUDGET || s.epoch>=2) return null;
      set({phase:"waiting",owner:0,epoch:s.epoch+1,
        spent:mutation==="reset-on-suspend"?0:s.spent}); break;
    case "wake":
      if(s.phase!=="waiting" || (mutation!=="stale-wake" &&
          (a.generation!==s.generation || a.epoch!==s.epoch))) return null;
      set({phase:"ready"}); break;
    case "stop":
      if(s.phase==="running") set({phase:"stopping",
        owner:mutation==="drop-stop-lease"?0:s.owner});
      else if(["ready","waiting"].includes(s.phase)) set({phase:"cleanup-ready"});
      else return null;
      break;
    case "exit":
      if(s.phase!=="stopping") return null;
      set({phase:"cleanup-ready",owner:0}); break;
    case "finish":
      if(s.phase!=="running") return null;
      set({phase:"terminal",owner:0,published:true}); break;
    case "checkpoint":
      if(s.phase!=="running" || s.spent!==BUDGET) return null;
      set({phase:"cleanup-ready",owner:0}); break;
    case "cleanup-claim":
      if(s.phase!=="cleanup-ready") return null;
      set({phase:"cleanup",owner:a.carrier}); break;
    case "cleanup-charge":
      if(s.phase!=="cleanup" || s.cleanup>=CLEANUP) return null;
      set({cleanup:s.cleanup+1,
        spent:mutation==="cleanup-charges-guest"?s.spent+1:s.spent}); break;
    case "cleanup-finish":
      if(s.phase!=="cleanup") return null;
      set({phase:"terminal",owner:0,published:true}); break;
    case "restart":
      if(s.generation!==1 || (s.phase!=="terminal" &&
          !(mutation==="premature-restart" && s.phase==="stopping"))) return null;
      return {...initial(),generation:2};
    case "wait":
      if(s.phase!=="waiting") return null;
      if(mutation==="charge-wait") set({spent:s.spent+1,charged:s.charged+1});
      break;
    default: throw Error("unmodeled action");
  }
  return next;
}
function check(s,a,t) {
  const active = ["running","stopping","cleanup"].includes(t.phase);
  if (active ? ![1,2].includes(t.owner) : t.owner!==0) return "exclusive physical lease";
  if (t.spent!==t.charged || t.spent<0 || t.spent>BUDGET) return "guest budget conservation";
  if (t.cleanup<0 || t.cleanup>CLEANUP) return "cleanup reservation bound";
  if (t.published !== (t.phase==="terminal")) return "terminal publication";
  if (a.kind==="restart") {
    if (s.phase!=="terminal" || s.owner!==0 || !s.published ||
        t.generation!==s.generation+1) return "restart before quiescence";
    return null;
  }
  if(t.generation!==s.generation) return "generation changed without restart";
  if(t.spent-s.spent!==(a.kind==="charge"?1:0)) return "charge outside guest segment";
  if(t.cleanup-s.cleanup!==(a.kind==="cleanup-charge"?1:0)) return "cleanup accounting";
  if(a.kind==="wake" && (a.generation!==s.generation || a.epoch!==s.epoch))
    return "stale wake accepted";
  if(a.kind==="stop" && s.phase==="running" && t.owner!==s.owner)
    return "STOP released active lease";
  if(s.phase==="terminal" && key(t)!==key(s)) return "terminal state mutated";
  return null;
}
export function explore(mutation=null) {
  const queue=[{s:initial(),trace:[]}], seen=new Set([key(queue[0].s)]);
  let transitions=0, denied=0, terminal=0, restarted=0;
  for(let i=0;i<queue.length;i++){
    const {s,trace}=queue[i];
    if(s.phase==="terminal") terminal++;
    if(s.generation===2) restarted++;
    for(const a of actions(s)){
      const t=step(s,a,mutation);
      if(!t){denied++;continue;}
      transitions++;
      const violation=check(s,a,t), path=[...trace,a];
      if(violation)return {violation,trace:path,states:seen.size,transitions};
      if(!seen.has(key(t))){seen.add(key(t));queue.push({s:t,trace:path});}
    }
  }
  return {states:seen.size,transitions,denied,terminal,restarted,violation:null};
}
export const mutations = Object.freeze(["double-claim","reset-on-suspend","stale-wake",
  "drop-stop-lease","cleanup-charges-guest","premature-restart","charge-wait"]);
