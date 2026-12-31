// Bounded abstract trace refinement: named argument evaluation vs ABI slot permutation.
// Single invocation or two invocations of a stored immutable scalar factory.
// Symbolic effects/failures; no compiler, machine or heap implementation proof.
function verifyContextOrder() {
  function* permutations(xs){if(!xs.length){yield [];return;}for(let i=0;i<xs.length;i++)for(const rest of permutations(xs.filter((_,j)=>j!==i)))yield [xs[i],...rest];}
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  // Effects are symbolic ordered events; values deliberately distinguish every
  // capture and ordinary actual. A failed expression emits its own failure
  // and aborts the evaluation prefix.
  function oracle(order,fail,stored,calls){
    const trace=[],values=[],out=[];let count=0;
    function evalOne(label,value){trace.push("eval:"+label);if(label===fail){trace.push("fail:"+label);throw "expected";}return value;}
    try{
      for(const slot of order){values[slot]=evalOne("c"+slot,100+slot);}
      for(let call=0;call<calls;call++){
        const a=evalOne("a"+call,200+call);
        trace.push("invoke:"+call);count++;out.push([...values,a]);
      }
    }catch(e){if(e!=="expected")throw e;}
    return {trace,out,count,instanceReservations:0};
  }
  function lowered(order,fail,stored,calls,mutation=""){
    const trace=[],out=[],captures=[];let count=0,instanceReservations=0;
    const evalOne=(label,value)=>{trace.push("eval:"+label);if(label===fail){trace.push("fail:"+label);throw "expected";}return value;};
    function capture(){
      const actualOrder=mutation==="reorder"?[...order].sort((a,b)=>a-b):order;
      const actual=actualOrder.map(slot=>evalOne("c"+slot,100+slot));
      for(let i=0;i<actualOrder.length;i++)captures[actualOrder[i]]=actual[i];
    }
    try{
      if(mutation==="allocate")instanceReservations++;
      if(mutation==="hoist_argument")evalOne("a0",200);
      capture();
      for(let call=0;call<calls;call++){
        if(stored&&call>0&&mutation==="recapture")capture();
        const a=evalOne("a"+call,200+call);
        trace.push("invoke:"+call);count++;
        out.push([...(mutation==="wrong_slots"?[...captures].reverse():captures),a]);
      }
    }catch(e){if(e!=="expected")throw e;}
    return {trace,out,count,instanceReservations};
  }
  let orders=0,cases=0,denials=0;
  // Match the bounded production profile (1..8 Copy scalar captures).
  for(let n=1;n<=8;n++)for(const order of permutations(Array.from({length:n},(_,i)=>i))){
    orders++;
    for(const stored of [false,true]){
      const calls=stored?2:1;
      for(const fail of [null,...order.map(x=>"c"+x),...Array.from({length:calls},(_,i)=>"a"+i)]){
        const a=oracle(order,fail,stored,calls),b=lowered(order,fail,stored,calls);
        if(!equal(a,b))throw Error("refinement mismatch "+JSON.stringify({order,fail,stored,a,b}));
        cases++;if(fail!==null)denials++;
      }
    }
  }
  const mutants=[["reorder",[1,0],"c1",false,1],["recapture",[1,0],null,true,2],["wrong_slots",[1,0],null,false,1],["hoist_argument",[1,0],"c1",false,1],["allocate",[0],null,true,2]];
  for(const [m,o,f,s,c] of mutants)if(equal(oracle(o,f,s,c),lowered(o,f,s,c,m)))throw Error("mutation survived "+m);
  // Independent combinatorial census: sum n!, n!*(2n+5), n!*(2n+3).
  // Guard the traversal itself against incomplete exploration.
  if(orders!==46233||cases!==956923||denials!==864457)throw Error('incomplete full-arity traversal');
  return {permutations:orders,trace_cases:cases,failure_cases:denials,rejected_mutants:mutants.length};
}
console.log(JSON.stringify(verifyContextOrder()));


 // Extension: independent capture and per-call ordinary argument permutations,
 // including zero captures/actuals, invocation failure, and stored-factory reuse.
 // Each attempted call has a distinct observable result; a failed call may not
 // publish a result or evaluate operands of a later call.
function verifyContextCallPrefixes() {
  function* perm(xs) {
    if (!xs.length) { yield []; return; }
    for (let i=0;i<xs.length;i++) {
      for (const tail of perm(xs.filter((_,j)=>i!==j))) yield [xs[i],...tail];
    }
  }
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const slots=n=>Array.from({length:n},(_,i)=>i);
  const value=(label,slot)=>label==="c"?100+slot:200+10*Number(label.slice(1))+slot;
  function reference(captureOrder,callOrders,fail) {
    const events=[],outputs=[];
    let attempts=0;
    // Declarative event schedule, cut at the first failing evaluation/invocation.
    const schedule=captureOrder.map(i=>({key:"c:"+i,label:"c",slot:i}));
    for(let k=0;k<callOrders.length;k++) {
      for(const i of callOrders[k]) schedule.push({key:"a"+k+":"+i,label:"a"+k,slot:i});
      schedule.push({key:"invoke:"+k,call:k});
    }
    for(const step of schedule) {
      events.push(step.key);
      if(step.call!==undefined) attempts++;
      if(step.key===fail) { events.push("failure:"+step.key); break; }
      if(step.call!==undefined) {
        outputs.push([
          ...slots(captureOrder.length).map(i=>100+i),
          ...slots(callOrders[step.call].length).map(i=>200+10*step.call+i)
        ]);
      }
    }
    return {events,outputs,attempts,instanceReservations:0};
  }
  function lowered(captureOrder,callOrders,fail,mutation="") {
    const events=[],outputs=[];
    let attempts=0,instanceReservations=0;
    const stop=Symbol("expected failure");
    function event(key) { events.push(key); if(key===fail) { events.push("failure:"+key); throw stop; } }
    function bind(order,label) {
      const sourceOrder=mutation==="actual_abi_order"&&label!=="c"?[...order].sort((a,b)=>a-b):order;
      const evaluated=sourceOrder.map(i=>{event(label+":"+i); return value(label,i);});
      const target=[];
      for(let i=0;i<sourceOrder.length;i++) target[mutation==="actual_wrong_slots"&&label!=="c"?i:sourceOrder[i]]=evaluated[i];
      return target;
    }
    try {
      const captures=bind(captureOrder,"c");
      for(let k=0;k<callOrders.length;k++) {
        if(mutation==="recapture"&&k>0) bind(captureOrder,"c");
        const actuals=bind(callOrders[k],"a"+k);
        attempts++;
        if(mutation==="publish_before_call") outputs.push([...captures,...actuals]);
        event("invoke:"+k);
        if(mutation!=="publish_before_call") outputs.push([...captures,...actuals]);
        if(mutation==="implicit_allocation") instanceReservations++;
      }
    } catch(e) {
      if(e!==stop) throw e;
      if(mutation==="continue_after_failure") events.push("invoke:later");
    }
    return {events,outputs,attempts,instanceReservations};
  }
  let plans=0,cases=0,failures=0,zeroCapturePlans=0,zeroActualPlans=0;
  const actualOrders=Array.from({length:4},(_,n)=>[...perm(slots(n))]).flat();
  for(let n=0;n<=3;n++) for(const capture of perm(slots(n))) {
    for(const first of actualOrders) for(const rest of [[],...actualOrders.map(a=>[a])]) {
      const calls=[first,...rest];
      plans++;
      if(!n) zeroCapturePlans++;
      if(calls.some(a=>!a.length)) zeroActualPlans++;
      const failureKeys=[...capture.map(i=>"c:"+i)];
      for(let k=0;k<calls.length;k++) {
        failureKeys.push(...calls[k].map(i=>"a"+k+":"+i),"invoke:"+k);
      }
      for(const fail of [null,...failureKeys]) {
        const a=reference(capture,calls,fail), b=lowered(capture,calls,fail);
        if(!equal(a,b)) throw Error("call-prefix refinement mismatch "+JSON.stringify({capture,calls,fail,a,b}));
        cases++; if(fail!==null) failures++;
      }
    }
  }
  const controls=[
    ["actual_abi_order",[0],[[1,0]],"a0:1"],
    ["actual_wrong_slots",[],[[1,0]],null],
    ["recapture",[1,0],[[],[]],null],
    ["publish_before_call",[],[[]],"invoke:0"],
    ["continue_after_failure",[0],[[0],[0]],"a0:0"],
    ["implicit_allocation",[],[[]],null]
  ];
  for(const [m,c,a,f] of controls) if(equal(reference(c,a,f),lowered(c,a,f,m))) throw Error("call-prefix mutation survived "+m);
  // Independent census: 10 capture permutations x 10 first-actual permutations x 11 second-call choices.
  if(plans!==1100||cases!==10560||failures!==9460||zeroCapturePlans!==110||zeroActualPlans!==200) throw Error("incomplete multi-actual traversal");
  return {plans,cases,failures,zeroCapturePlans,zeroActualPlans,rejectedMutants:controls.length};
}
console.log(JSON.stringify(verifyContextCallPrefixes()));
