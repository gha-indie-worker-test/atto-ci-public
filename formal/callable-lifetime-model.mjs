// Standalone finite model. Run: node formal/callable-lifetime-model.mjs
// Independent reference only; no compiler or runtime qualification.
(function runModel() {
  // Finite state reference, not an implementation of any compiler.
  const modes = ["direct", "stack", "arena", "owned"];
  const mutations = ["escape-stack", "drop-loaned", "duplicate-owner", "early-scope-end", "partial-drop", "resume-after-drop", "cross-actor-borrow", "unpinned-suspend"];
  const actions = ["capture0", "capture1", "publish", "abort", "borrow", "release", "move", "escape", "transfer", "suspend", "resume", "cancel", "drop", "end-scope"];
  const initial = (mode, borrowed) => ({mode, borrowed, phase:"build", captured:0, destroyed:0, owners:1, loans:0, escaped:false, actor:0, scope:true, pinned:false});
  function step(s,a,m) {
    const t={...s}, live=s.phase==="live", build=s.phase==="build", susp=s.phase==="suspended";
    function retire(){t.phase="dead";t.owners=0;t.pinned=false;t.destroyed=m==="partial-drop"?s.captured&1:s.captured;}
    switch(a){
      case "capture0": case "capture1": {const b=a==="capture0"?1:2;if(!build||s.mode==="direct"||s.captured&b)return null;t.captured|=b;break;}
      case "publish": if(!build||s.mode!=="direct"&&s.captured!==3)return null;t.phase="live";break;
      case "abort": if(!build)return null;retire();break;
      case "borrow": if(!live||s.loans>=2)return null;t.loans++;break;
      case "release": if(!s.loans)return null;t.loans--;break;
      case "move": if(!live||s.loans||!s.owners)return null;t.owners=m==="duplicate-owner"?3:s.owners===1?2:1;break;
      case "escape": if(!live||s.escaped||s.loans||s.borrowed||s.mode==="stack"&&m!=="escape-stack"||s.mode==="arena")return null;t.escaped=true;break;
      case "transfer": if(!live||s.loans||s.actor!==0||s.mode!=="owned"||s.borrowed&&m!=="cross-actor-borrow")return null;t.actor=1;break;
      case "suspend": if(!live||s.loans||s.mode==="stack"||s.borrowed)return null;t.phase="suspended";t.pinned=m!=="unpinned-suspend";break;
      case "resume": if(!susp&&!(m==="resume-after-drop"&&s.phase==="dead"))return null;t.phase="live";t.pinned=false;break;
      case "cancel": if(!susp||s.loans)return null;retire();break;
      case "drop": if(!live||s.loans&&m!=="drop-loaned")return null;retire();break;
      case "end-scope": if(!s.scope||s.phase!=="dead"&&(s.borrowed||s.mode==="stack"||s.mode==="arena")&&m!=="early-scope-end")return null;t.scope=false;break;
      default: throw Error(a);
    }
    return t;
  }
  function invariant(s) {
    if(s.phase==="dead" ? s.owners!==0||s.loans!==0||s.destroyed!==s.captured||s.pinned : ![1,2].includes(s.owners)||s.destroyed!==0)return "linear ownership and exact cleanup";
    if(s.phase!=="dead"&&!s.scope&&(s.borrowed||s.mode==="stack"||s.mode==="arena"))return "context lifetime";
    if(s.escaped&&(s.mode==="stack"||s.mode==="arena"||s.borrowed))return "no contextual escape";
    if(s.actor!==0&&(s.mode!=="owned"||s.borrowed))return "actor transfer";
    if(s.pinned!==(s.phase==="suspended"))return "continuation pin";
    if(s.mode==="direct"&&s.captured!==0)return "direct environment absent";
    return null;
  }
  function explore(m) {
    const q=[],seen=new Set();let transitions=0,rejected=0;
    function add(s,path){const k=JSON.stringify(s);if(!seen.has(k)){seen.add(k);q.push({s,path});}}
    for(const mode of modes)for(const borrowed of [false,true])if(mode!=="direct"||!borrowed)add(initial(mode,borrowed),[mode+(borrowed?"/borrowed":"/owned-captures")]);
    for(let i=0;i<q.length;i++){
      const {s,path}=q[i],bad=invariant(s);
      if(bad)return {bad,trace:path,states:seen.size,transitions,rejected};
      for(const a of actions){
        const t=step(s,a,m);if(t===null){rejected++;continue;}transitions++;add(t,[...path,a]);
      }
    }
    return {states:seen.size,transitions,rejected,bad:null};
  }
  const baseline=explore("");
  if(baseline.bad)throw Error(JSON.stringify(baseline));
  const detected=mutations.map(m=>({mutation:m,...explore(m)}));
  if(detected.some(x=>!x.bad))throw Error("undetected mutation "+JSON.stringify(detected));
  const report={baseline,detected,scope:"finite reference model; no compiler execution, no AOT or zero-GC certification"};
  console.log(JSON.stringify(report,null,2));
  return report;
})();
