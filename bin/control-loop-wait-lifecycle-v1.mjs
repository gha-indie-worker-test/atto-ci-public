// Backend-neutral normal wait lifecycle reference. Not a native scheduler or OS proof.
function verifyWaitLifecycle(){
 const initial={closed:false,phase:"empty",io:false,timer:false,outcome:"none",loan:0,receipts:0};
 const events=["reserve","transfer","arm_io","arm_timer","readiness","deadline","complete","cancel","dispatch","finish","stop","drain"];
 const key=JSON.stringify,assert=(b,m)=>{if(!b)throw Error(m);};
 function step(s,e){
  const n={...s};
  function settle(outcome){n.phase="ready";n.outcome=outcome;n.io=false;n.timer=false;}
  switch(e){
   case "reserve":if(!s.closed&&s.phase==="empty"){n.phase="reserved";n.loan=1;}break;
   case "transfer":if(!s.closed&&s.phase==="reserved")n.phase="transferred";break;
   case "arm_io":if(!s.closed&&s.phase==="transferred"&&!s.io)n.io=true;break;
   case "arm_timer":if(!s.closed&&s.phase==="transferred"&&!s.timer)n.timer=true;break;
   case "readiness":if(!s.closed&&s.phase==="transferred"&&s.io)settle("io");break;
   case "deadline":if(!s.closed&&s.phase==="transferred"&&s.timer)settle("timer");break;
   case "complete":if(!s.closed&&s.phase==="transferred")settle("explicit");break;
   case "cancel":if(!s.closed&&s.phase==="transferred")settle("cancelled");break;
   case "dispatch":if(!s.closed&&s.phase==="ready"){n.phase="running";n.receipts++;}break;
   case "finish":if(s.phase==="running"){n.phase="done";n.loan=0;}break;
   case "stop":if(!s.closed){n.closed=true;n.io=false;n.timer=false;if(["reserved","transferred","ready"].includes(s.phase)){n.phase="done";n.loan=0;}}break;
   case "drain":if(s.closed&&s.phase==="empty")n.phase="done";break;
  }return n;
 }
 function check(s,e,n){
  assert(n.loan===Number(["reserved","transferred","ready","running"].includes(n.phase)),"wake credit conservation");
  assert(n.receipts>=0&&n.receipts<=1,"at most one dispatch");
  assert(!(n.io||n.timer)||(!n.closed&&n.phase==="transferred"),"arm outside wait");
  assert(!n.closed||!n.io&&!n.timer,"closed with armed source");
  assert(!s.closed||n.closed,"closure monotone");
  assert(s.outcome==="none"||n.outcome===s.outcome,"settlement changed");
  if(n.receipts!==s.receipts)assert(e==="dispatch"&&s.phase==="ready"&&!s.closed&&n.receipts===s.receipts+1,"dispatch authority");
  if(s.phase==="running"&&e!=="finish")assert(n.phase==="running"&&n.loan===1,"running credit released early");
  if(e==="stop"&&["reserved","transferred","ready"].includes(s.phase))assert(n.loan===0&&n.phase==="done","stop failed to drain");
  if(n.outcome!==s.outcome){const expect={readiness:"io",deadline:"timer",complete:"explicit",cancel:"cancelled"}[e];assert(n.outcome===expect&&s.phase==="transferred"&&!s.closed&&!n.io&&!n.timer,"incorrect settlement");}
  if(s.phase==="done")assert(n.phase==="done"&&n.loan===0,"done resurrected");
 }
 const q=[initial],seen=new Set([key(initial)]);let transitions=0;
 for(let i=0;i<q.length;i++)for(const e of events){const s=q[i],n=step(s,e);check(s,e,n);transitions++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
 const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
 const waiting=["reserve","transfer","arm_io","arm_timer"];
 const io=trace(...waiting,"readiness","dispatch","finish");assert(io.outcome==="io"&&io.receipts===1&&io.loan===0,"readiness");
 const timer=trace(...waiting,"deadline","dispatch","finish");assert(timer.outcome==="timer"&&timer.receipts===1&&timer.loan===0,"deadline");
 const cancelled=trace(...waiting,"cancel","dispatch","finish");assert(cancelled.outcome==="cancelled"&&cancelled.receipts===1&&cancelled.loan===0,"cancel");
 const stopped=trace(...waiting,"stop");assert(stopped.phase==="done"&&stopped.receipts===0&&stopped.loan===0,"stop");
 const running=trace(...waiting,"complete","dispatch","stop");assert(running.closed&&running.loan===1&&running.receipts===1,"retained execution");
 assert(trace(...waiting,"complete","dispatch","stop","finish").loan===0,"finish after stop");
 return {subject:"bounded_single_wait_reference",states:seen.size,transitions,trace_controls:6,scope:"atomic abstract state changes; no OS polling, concrete scheduler refinement, heap loans or fairness proof"};
}
console.log(JSON.stringify(verifyWaitLifecycle()));
