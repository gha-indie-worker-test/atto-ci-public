// HOST_ONLY finite reference: two allocations sharing one region; one task and one message per allocation.
// No memory-order, GPU, implementation or unbounded liveness proof. External loan release is trusted input.
function verifyRegion() {
  // Two allocations share one region, each with one task and one outgoing message.
  // Loan lifecycle: 0 unused, 1 running, 2 cancelled, 3 physically complete.
  // Message lifecycle: 0 unused, 1 escrow, 2 delivered external loan, 3 released.
  const start={closed:false,reset:false,owner:[true,true],task:[0,0],message:[0,0],final:[false,false]};
  const replace=(a,i,v)=>a.map((x,j)=>i===j?v:x);
  const taskDebt=(s,i)=>s.task[i]===1||s.task[i]===2;
  const messageDebt=(s,i)=>s.message[i]===1||s.message[i]===2;
  function steps(s,m){
    const out=[];const add=(label,patch)=>out.push([label,{...s,...patch}]);
    if(s.reset)return out;
    if(!s.closed)add("close region",{closed:true});
    for(let i=0;i<2;i++){
      if((!s.closed||m==="admit_after_close")&&s.owner[i]){
        if(s.task[i]===0)add(`start task ${i}`,{task:replace(s.task,i,1),illegalAdmission:s.closed||Boolean(s.illegalAdmission)});
        if(s.message[i]===0)add(`reserve message ${i}`,{message:replace(s.message,i,1),illegalAdmission:s.closed||Boolean(s.illegalAdmission)});
      }
      if(s.owner[i])add(`drop owner ${i}`,{owner:replace(s.owner,i,false)});
      if(s.task[i]===1)add(`request cancel ${i}`,{task:replace(s.task,i,2)});
      if(taskDebt(s,i))add(`join task ${i}`,{task:replace(s.task,i,3)});
      if(s.message[i]===1){
        add(`publish message ${i}`,{message:replace(s.message,i,2)});
        add(`abort message ${i}`,{message:replace(s.message,i,3)});
      }
      if(s.message[i]===2)add(`release external loan ${i}`,{message:replace(s.message,i,3)});
      const noTask=m==="cancel_is_join"?s.task[i]!==1:!taskDebt(s,i);
      const noMessage=m==="ignore_escrow"?s.message[i]!==2:!messageDebt(s,i);
      if(!s.owner[i]&&!s.final[i]&&noTask&&noMessage)add(`finalize ${i}`,{final:replace(s.final,i,true)});
    }
    if(s.closed&&(m==="partial_reset"?s.final.some(Boolean):s.final.every(Boolean)))add("reset region",{reset:true});
    return out;
  }
  function check(s){
    if(s.illegalAdmission)return "admitted after close";
    for(let i=0;i<2;i++)if(s.final[i]&&(s.owner[i]||taskDebt(s,i)||messageDebt(s,i)))return "finalized live allocation";
    if(s.reset&&(!s.closed||!s.final.every(Boolean)))return "premature region reset";
    return null;
  }
  function explore(m){
    const queue=[start],paths=[[]],seen=new Set([JSON.stringify(start)]);let transitions=0,terminals=0;
    for(let j=0;j<queue.length;j++){
      const s=queue[j],bad=check(s);
      if(bad)return {bad,path:paths[j]};
      const choices=steps(s,m);
      if(!choices.length){if(!s.reset)throw Error("nonreset dead end");terminals++;}
      for(const [label,next] of choices){transitions++;const k=JSON.stringify(next);if(!seen.has(k)){seen.add(k);queue.push(next);paths.push([...paths[j],label]);}}
    }
    return {states:seen.size,transitions,terminals};
  }
  const baseline=explore("none");if(baseline.bad||!baseline.terminals)throw Error(JSON.stringify(baseline));
  const mutants={};for(const m of ["admit_after_close","cancel_is_join","ignore_escrow","partial_reset"]){const r=explore(m);if(!r.bad)throw Error("undetected "+m);mutants[m]=r;}
  return {baseline,mutants};
}
console.log(JSON.stringify(verifyRegion(),null,2));
