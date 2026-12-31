// Abstract finite oracle only; no runtime/compiler refinement.
function runModel() {
  const ops=["inspect","log","wildcard","drop","discard","transfer_ok","transfer_fail","discharge","exit"];
  const states=["live","transferred","resolved"];
  const modes=["normal","log_resolves","failed_transfer_loses","wildcard_loses","drop_loses"];
  const check=(b,m)=>{if(!b)throw new Error(m)};
  function step(state,op,mode) {
    if (state!=="live") return {state,allowed:op==="exit"};
    if (op==="transfer_ok") return {state:"transferred",allowed:true};
    if (op==="discharge") return {state:"resolved",allowed:true};
    if ((mode==="log_resolves"&&op==="log")||(mode==="failed_transfer_loses"&&op==="transfer_fail")||(mode==="wildcard_loses"&&op==="wildcard")||(mode==="drop_loses"&&op==="drop")) return {state:"resolved",allowed:true};
    return {state,allowed:["inspect","log","transfer_fail"].includes(op)};
  }
  const mismatches=Object.fromEntries(modes.map(m=>[m,0]));
  let comparisons=0;
  for (const a of states) for (const b of states) for (const i of [0,1]) for (const op of ops) for (const mode of modes) {
    const before=[a,b],old=before[i], result=step(old,op,mode);
    const after=before.slice(); after[i]=result.state;
    const expectedState=old==="live"&&op==="transfer_ok"?"transferred":old==="live"&&op==="discharge"?"resolved":old;
    const permitted=old==="live"?["inspect","log","transfer_fail","transfer_ok","discharge"].includes(op):op==="exit";
    if(result.allowed!==permitted||after[i]!==expectedState||after[1-i]!==before[1-i])mismatches[mode]++;
    comparisons++;
  }
  check(mismatches.normal===0,"obligation mismatch");
  for(const mode of modes.slice(1))check(mismatches[mode]>0,"undetected mutant "+mode);
  const routeModes=["normal","log_gates_control","observer_replaces","recurse","ambient_stdio","full_success"];
  const routeMismatches=Object.fromEntries(routeModes.map(m=>[m,0]));
  let routes=0;
  function route(x,mode){
    const selected=x.replacement&&x.authorized?"custom":"default";
    const full=x.full;
    return {
      control:x.panic&&(mode!=="log_gates_control"||!full),
      sink:!x.terminal?"none":mode==="observer_replaces"&&x.observer?"custom":selected,
      emergency:x.terminal&&(full||x.listenerFails),
      recursive:mode==="recurse"&&x.terminal&&x.listenerFails,
      publication:x.logging&&(mode==="full_success"||!full),
      stdio:x.stdio||(mode==="ambient_stdio"&&x.logging)
    };
  }
  const names=["terminal","panic","replacement","authorized","observer","full","listenerFails","logging","stdio"];
  for(let mask=0;mask<2**names.length;mask++){
    const x=Object.fromEntries(names.map((n,i)=>[n,Boolean(mask&(1<<i))]));
    // A panic reaches a terminal reporting boundary in this model.
    if(x.panic&&!x.terminal)continue;
    for(const mode of routeModes){
      const r=route(x,mode);
      const expectedSink=x.terminal?(x.authorized&&x.replacement?"custom":"default"):"none";
      if(r.control!==x.panic||r.sink!==expectedSink||r.recursive||r.emergency!==(x.terminal&&(x.full||x.listenerFails))||r.publication!==(x.logging&&!x.full)||r.stdio!==x.stdio)routeMismatches[mode]++;
      routes++;
    }
  }
  check(routeMismatches.normal===0,"routing mismatch");
  for(const m of routeModes.slice(1))check(routeMismatches[m]>0,"undetected routing mutant "+m);
  return {comparisons,routes,mismatches,routeMismatches};
}
console.log(JSON.stringify(runModel()));
