// Bounded reference model: one arena owned by actor 0; actor 1 is a foreign domain.
// Three factory slots; explicitly Copy shared read loans, move-only exclusive loans.
// Conservative pilot, not compiler/runtime proof or a new syntax contract.
// Capture event is separate from instance allocation; capture expression effects not modeled.
function verifyCaptureLifetimes() {
  // Closed pilot: one actor-owned arena, two actor identities, three factory slots.
  // Shared captures are explicitly Copy-capable read loans; unique captures are move-only.
  const initial={phase:"open",generation:0,slots:[null,null,null]};
  const actions=[];
  for(const actor of [0,1]) for(let i=0;i<3;i++){
    for(const op of ["bind_scalar","bind_shared","bind_unique","drop","invoke_read","invoke_write"])actions.push({op,actor,i});
    for(let j=0;j<3;j++)if(j!==i)for(const dest of [0,1])for(const op of ["copy","move"])actions.push({op,actor,i,j,dest});
  }
  for(const op of ["begin_retire","finish_retire","close","reopen"]) for(const actor of [0,1])actions.push({op,actor});
  const copy=s=>({...s,slots:s.slots.slice()});
  const loans=s=>s.slots.filter(x=>x!==null&&x.kind!=="scalar");
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const valid=s=>{
    if(!["open","retiring","closed"].includes(s.phase)||![0,1].includes(s.generation))return false;
    const l=loans(s), unique=l.filter(x=>x.kind==="unique").length;
    if(unique>1||(unique>0&&l.length!==1)||(s.phase==="closed"&&l.length!==0))return false;
    return s.slots.every(x=>x===null||([0,1].includes(x.actor)&&(x.kind==="scalar"?x.generation===null:["shared","unique"].includes(x.kind)&&x.actor===0&&x.generation===s.generation)));
  };
  function transition(s,a){
    const n=copy(s);
    if(a.op==="begin_retire"){if(a.actor!==0||s.phase!=="open")return null;n.phase="retiring";return {state:n,event:"retire"};}
    if(a.op==="finish_retire"||a.op==="close"){if(a.actor!==0||loans(s).length!==0||s.phase!==(a.op==="close"?"open":"retiring"))return null;n.phase="closed";return {state:n,event:"close"};}
    if(a.op==="reopen"){if(a.actor!==0||s.phase!=="closed"||s.generation!==0)return null;n.generation=1;n.phase="open";return {state:n,event:"reopen"};}
    const v=s.slots[a.i];
    if(a.op.startsWith("bind_")){
      if(v!==null)return null;
      const kind=a.op.slice(5);
      if(kind!=="scalar"&&(a.actor!==0||s.phase!=="open"||loans(s).some(x=>x.kind==="unique")||(kind==="unique"&&loans(s).length!==0)))return null;
      n.slots[a.i]={kind,actor:a.actor,generation:kind==="scalar"?null:s.generation};
      return {state:n,event:"bind"};
    }
    if(v===null||v.actor!==a.actor)return null;
    if(a.op==="drop"){n.slots[a.i]=null;return {state:n,event:"drop"};}
    if(a.op==="invoke_read"||a.op==="invoke_write"){
      if(v.kind!=="scalar"&&(s.phase!=="open"||v.generation!==s.generation||v.actor!==0))return null;
      if(a.op==="invoke_write"&&v.kind!=="unique")return null;
      return {state:n,event:a.op};
    }
    if(a.op==="copy"||a.op==="move"){
      if(s.slots[a.j]!==null)return null;
      if(v.kind!=="scalar"&&(a.dest!==v.actor||s.phase!=="open"))return null;
      if(a.op==="copy"&&v.kind==="unique")return null;
      n.slots[a.j]={...v,actor:a.dest};
      if(a.op==="move")n.slots[a.i]=null;
      return {state:n,event:a.op};
    }
    throw Error("unknown action");
  }
  // Independent admission table: validity is necessary but not sufficient;
  // every legal transition must also be present, including scalar actions during retirement.
  function admitted(s,a) {
    const v=s.slots[a.i], owned=v!=null&&v.actor===a.actor;
    const open=s.phase==="open", local=a.actor===0;
    const held=s.slots.filter(x=>x?.kind==="shared"||x?.kind==="unique");
    const empty=v===null, scalar=v?.kind==="scalar";
    const localLive=owned&&local&&open&&v.generation===s.generation;
    switch(a.op) {
      case "begin_retire": return local&&open;
      case "finish_retire": return local&&s.phase==="retiring"&&held.length===0;
      case "close": return local&&open&&held.length===0;
      case "reopen": return local&&s.phase==="closed"&&s.generation===0;
      case "bind_scalar": return empty;
      case "bind_shared": return empty&&local&&open&&held.every(x=>x.kind==="shared");
      case "bind_unique": return empty&&local&&open&&held.length===0;
      case "drop": return owned;
      case "invoke_read": return owned&&scalar||localLive;
      case "invoke_write": return localLive&&v.kind==="unique";
      case "copy": return owned&&s.slots[a.j]===null&&(scalar||localLive&&v.kind==="shared"&&a.dest===a.actor);
      case "move": return owned&&s.slots[a.j]===null&&(scalar||localLive&&a.dest===a.actor);
      default: throw Error("unknown admission action");
    }
  }
  function checkedEdge(s,a,r) {
    return admitted(s,a)===(r!==null)&&(r===null||edge(s,a,r));
  }
  function observe(s,a,implementation=transition) {
    const before=JSON.stringify(s);
    const result=implementation(s,a);
    if(JSON.stringify(s)!==before)throw Error("source state mutation "+JSON.stringify(a));
    if(!checkedEdge(s,a,result))throw Error("admission/edge mismatch "+JSON.stringify({s,a}));
    return result;
  }
  function edge(s,a,result){
    const n=result.state;
    if(!valid(n))return false;
    if(a.i===undefined){
      if(!same(s.slots,n.slots)||a.actor!==0)return false;
      if(a.op==="reopen")return result.event==="reopen"&&s.phase==="closed"&&s.generation===0&&n.phase==="open"&&n.generation===1;
      if(a.op==="begin_retire")return result.event==="retire"&&s.phase==="open"&&n.phase==="retiring"&&n.generation===s.generation;
      return result.event==="close"&&loans(s).length===0&&s.phase===(a.op==="close"?"open":"retiring")&&n.phase==="closed"&&n.generation===s.generation;
    }
    if(s.phase!==n.phase||s.generation!==n.generation)return false;
    for(let k=0;k<3;k++)if(k!==a.i&&k!==a.j&&!same(s.slots[k],n.slots[k]))return false;
    const v=s.slots[a.i], w=n.slots[a.i];
    if(a.op.startsWith("bind_"))return result.event==="bind"&&v===null&&w!==null&&w.kind===a.op.slice(5)&&w.actor===a.actor&&(w.kind==="scalar"||s.phase==="open");
    if(v===null||v.actor!==a.actor)return false;
    if(a.op==="drop")return result.event==="drop"&&w===null;
    if(a.op.startsWith("invoke_"))return result.event===a.op&&same(s,n)&&(v.kind==="scalar"||s.phase==="open"&&v.generation===s.generation)&&(a.op!=="invoke_write"||v.kind==="unique");
    if(a.op==="copy"||a.op==="move")return result.event===a.op&&s.slots[a.j]===null&&same(n.slots[a.j],{...v,actor:a.dest})&&(v.kind==="scalar"||a.dest===v.actor&&s.phase==="open")&&(a.op==="move"?w===null:v.kind!=="unique"&&same(v,w));
    return false;
  }
  const states=[initial],seen=new Set([JSON.stringify(initial)]),witness=new Set();let accepted=0,denied=0; const missing=new Map();
  for(let index=0;index<states.length;index++){
    const s=states[index];if(!valid(s))throw Error("invalid state");
    for(const a of actions){
      const r=observe(s,a),v=s.slots[a.i];
      if(r!==null&&!missing.has(a.op))missing.set(a.op,[s,a]);
      if(r===null){
        denied++;
        if(a.op==="copy"&&v?.kind==="unique"&&v.actor===a.actor&&a.dest===a.actor&&s.slots[a.j]===null&&s.phase==="open")witness.add("unique_copy_denied");
        if(a.op==="move"&&v?.kind==="shared"&&v.actor===a.actor&&a.dest!==a.actor&&s.slots[a.j]===null&&s.phase==="open")witness.add("borrow_send_denied");
        if(a.op==="finish_retire"&&s.phase==="retiring"&&a.actor===0&&loans(s).length)witness.add("close_live_loan_denied");
        if(a.op==="invoke_read"&&s.phase==="retiring"&&v?.kind==="shared"&&v.actor===a.actor)witness.add("retired_read_denied");
        if(a.op==="invoke_write"&&v?.kind==="shared"&&v.actor===a.actor&&s.phase==="open")witness.add("shared_write_denied");
        continue;
      }
      accepted++;
      if(!edge(s,a,r))throw Error("bad transition "+JSON.stringify(a));
      if(a.op==="move"&&v?.kind==="unique")witness.add("unique_move");
      if(a.op==="copy"&&v?.kind==="shared")witness.add("shared_copy");
      if(a.op==="move"&&v?.kind==="scalar"&&a.dest!==a.actor)witness.add("scalar_send");
      if(a.op==="reopen")witness.add("reopen");
      if(a.op==="invoke_write"&&v?.kind==="unique")witness.add("unique_write");
      const k=JSON.stringify(r.state);if(!seen.has(k)){seen.add(k);states.push(r.state);}
    }
  }
  const required=["unique_copy_denied","borrow_send_denied","close_live_loan_denied","retired_read_denied","shared_write_denied","unique_move","shared_copy","scalar_send","reopen","unique_write"];
  for(const w of required)if(!witness.has(w))throw Error("missing witness "+w);
  const shared=transition(initial,{op:"bind_shared",actor:0,i:0}).state;
  const unique=transition(initial,{op:"bind_unique",actor:0,i:0}).state;
  const retired=transition(shared,{op:"begin_retire",actor:0}).state;
  const mutations=[
    [unique,{op:"copy",actor:0,i:0,j:1,dest:0},{state:{...unique,slots:[unique.slots[0],unique.slots[0],null]},event:"copy"}],
    [shared,{op:"move",actor:0,i:0,j:1,dest:1},{state:{...shared,slots:[null,{...shared.slots[0],actor:1},null]},event:"move"}],
    [retired,{op:"finish_retire",actor:0},{state:{...retired,phase:"closed"},event:"close"}],
    [retired,{op:"invoke_read",actor:0,i:0},{state:retired,event:"invoke_read"}],
    [shared,{op:"invoke_write",actor:0,i:0},{state:shared,event:"invoke_write"}],
    [initial,{op:"bind_shared",actor:0,i:0},{state:{...shared,slots:[{...shared.slots[0],generation:1},null,null]},event:"bind"}],
    [initial,{op:"bind_scalar",actor:0,i:0},{state:transition(initial,{op:"bind_scalar",actor:0,i:0}).state,event:"allocate"}],
    [unique,{op:"bind_shared",actor:0,i:1},{state:{...unique,slots:[unique.slots[0],shared.slots[0],null]},event:"bind"}]
  ];
  for(const [s,a,r] of mutations)if(edge(s,a,r))throw Error("mutation survived "+JSON.stringify(a));
  if(missing.size!==12)throw Error("missing action-family coverage");
  for(const [s,a] of missing.values())if(checkedEdge(s,a,null))throw Error("missing transition survived "+JSON.stringify(a));
  const clone=s=>JSON.parse(JSON.stringify(s));
  const purityControls=[
    [initial,{op:"begin_retire",actor:1},(s,a)=>{s.phase="retiring";return null;}],
    [shared,{op:"invoke_read",actor:1,i:0},(s,a)=>{s.slots[0].actor=1;return null;}],
    [shared,{op:"drop",actor:0,i:0},(s,a)=>{const r=transition(s,a);s.slots[0]=null;return r;}],
    [unique,{op:"invoke_write",actor:0,i:0},(s,a)=>{const r=transition(s,a);s.slots[0].generation=1;return r;}]
  ];
  for(const [s,a,mutant] of purityControls){
    let caught=false;
    try{observe(clone(s),a,mutant);}catch(e){if(!String(e).includes("source state mutation"))throw e;caught=true;}
    if(!caught)throw Error("source mutation survived "+JSON.stringify(a));
  }
  return {reachable_states:seen.size,accepted,denied,required_witnesses:witness.size,negative_controls:mutations.length+missing.size+purityControls.length,missing_transition_controls:missing.size,source_mutation_controls:purityControls.length};
}
console.log(JSON.stringify(verifyCaptureLifetimes()));
