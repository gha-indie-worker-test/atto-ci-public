// Bounded abstract synchronous checked-hole evaluation. No guest/runtime/cancellation proof.
function verifyPipeEvaluation() {
  const outcomes=["ok","null","wrong","throw","oversize"];
  const descriptors=[false,true];
  const bound=4, budget=3;
  const mutants=["reverse","repeat","skip","late_validate","prepare_early","budget_reset","bind_after_failure","publish_partial"];
  const killed={};
  let checked=0, success=0, failure=0, driverFailures=0, earlyDenials=0;
  function oracle(slots,values,prepareFails,bindFailure) {
    let used=0, fail=-1;
    for(let i=0;i<slots.length;i++){
      const v=values[i];
      if(v==="throw"||v==="wrong"||(v==="null"&&!slots[i])){fail=i;break;}
      used+=v==="oversize"?4:v==="ok"?1:0;
      if(used>budget){fail=i;break;}
    }
    const evals=Array.from({length:fail<0?slots.length:fail+1},(_,i)=>"eval:"+i);
    if(fail>=0)return {events:evals,terminal:"denied"};
    if(prepareFails)return {events:[...evals,"prepare"],terminal:"prepare_failed"};
    if(bindFailure<slots.length)return {events:[...evals,"prepare",...Array.from({length:bindFailure+1},(_,i)=>"bind:"+i),"close"],terminal:"bind_failed"};
    return {events:[...evals,"prepare",...Array.from({length:slots.length},(_,i)=>"bind:"+i),"publish"],terminal:"success"};
  }
  function transition(slots,values,prepareFails,bindFailure,mutant){
    let events=[],left=budget,denied=false,order=slots.map((_,i)=>i);
    if(mutant==="reverse")order.reverse();
    if(mutant==="skip")order=order.slice(1);
    if(mutant==="prepare_early")events.push("prepare");
    for(const i of order){
      events.push("eval:"+i);if(mutant==="repeat")events.push("eval:"+i);
      const v=values[i];let valid=v!=="wrong"&&v!=="throw"&&(v!=="null"||slots[i]);
      if(mutant==="budget_reset")left=budget;
      left-=v==="oversize"?4:v==="ok"?1:0;
      if(!valid||left<0){denied=true;if(mutant!=="late_validate")break;}
    }
    if(denied){
      if(mutant==="publish_partial")events.push("publish");
      return {events,terminal:"denied"};
    }
    if(mutant!=="prepare_early")events.push("prepare");
    if(prepareFails)return {events,terminal:"prepare_failed"};
    for(let i=0;i<slots.length;i++){
      events.push("bind:"+i);
      if(i===bindFailure&&mutant!=="bind_after_failure"){events.push("close");return {events,terminal:"bind_failed"};}
    }
    events.push("publish");return {events,terminal:"success"};
  }
  function visit(slots,values){
    for(const prepareFails of [false,true])for(let bf=0;bf<=slots.length;bf++){
      const expected=oracle(slots,values,prepareFails,bf),actual=transition(slots,values,prepareFails,bf,"none");
      if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error("transition disagrees with prefix oracle");
      checked++;
      if(expected.terminal==="success")success++;
      else if(expected.terminal==="denied"){failure++;if(expected.events.length<slots.length)earlyDenials++;}
      else driverFailures++;
      for(const m of mutants)if(!killed[m]&&JSON.stringify(expected)!==JSON.stringify(transition(slots,values,prepareFails,bf,m)))killed[m]={slots,values,prepareFails,bf};
    }
    if(slots.length<bound)for(const s of descriptors)for(const v of outcomes)visit([...slots,s],[...values,v]);
  }
  // Nonempty SQL hole rosters only, exactly the admitted checked-pipe bridge shape.
  for(const s of descriptors)for(const v of outcomes)visit([s],[v]);
  if(!success||!failure||!driverFailures||!earlyDenials||mutants.some(m=>!killed[m]))throw Error("vacuous model");
  return {scope:"BOUNDED_ABSTRACT_SYNCHRONOUS_ONLY",checked,success,failure,driverFailures,earlyDenials,mutantsKilled:Object.keys(killed).length,witnesses:killed};
}
console.log(JSON.stringify(verifyPipeEvaluation()));
