// One timed task, one timer invocation, one rival terminal winner.
// Gate serializes reservation and retirement, callbacks outside gate. Abstract, no memory model or liveness.
function verify(){
 const init={terminal:0,gate:0,timer:0,debt:0,retirement:0,notification:0,permit:1};
 // timer: 0 unobserved, 1 observed active under gate, 2 reserved, 3 handed off,
 // 4 returned, 5 skipped; retirement: 0 unclaimed, 1 claimed, 2 callback exited.
 const ops=["timerEnter","reserve","otherTerminal","timerArbitrate","finalizerReturn","claim","finish","notify","refund"];
 const mutants=["lateReserve","ignoreDebt","ignoreGate","refundEarly","duplicateReceipt","timerRevokes"];
 const k=s=>JSON.stringify(s);
 function step(s,op,m=""){
  const t={...s};
  if(op==="timerEnter"&&s.timer===0&&!s.gate){if(s.terminal)t.timer=5;else{t.timer=1;t.gate=1;}}
  if(op==="reserve"&&s.timer===1){t.timer=2;t.debt=1;if(m==="lateReserve")t.gate=0;}
  if(op==="otherTerminal")t.terminal=1;
  if(op==="timerArbitrate"&&s.timer===2){t.terminal=1;t.timer=3;t.gate=0;if(m==="timerRevokes")t.gate=1;}
  if(op==="finalizerReturn"&&s.timer===3){t.timer=4;t.debt=0;}
  else if(op==="finalizerReturn"&&s.timer===4&&m==="duplicateReceipt")t.debt--;
  if(op==="claim"&&s.terminal&&(!s.gate||m==="ignoreGate")&&(!s.debt||m==="ignoreDebt")&&s.retirement===0)t.retirement=1;
  if(op==="finish"&&s.retirement===1)t.retirement=2;
  if(op==="notify"&&s.terminal)t.notification=1;
  if(op==="refund"&&s.permit&&((s.retirement===2&&s.notification)||(m==="refundEarly"&&s.notification)))t.permit=0;
  return t;
 }
 function valid(s){return s.debt===Number(s.timer===2||s.timer===3)&&s.gate===Number(s.timer===1||s.timer===2)&&(!s.retirement||(s.terminal&&!s.debt&&!s.gate))&&(s.permit===1||s.retirement===2&&s.notification);}
 const q=[init],seen=new Map([[k(init),[]]]),witnesses={},coverage={staleSkip:0,loserDebt:0,retired:0,refunded:0};let edges=0,changed=0;
 for(let n=0;n<q.length;n++){
  const s=q[n],tr=seen.get(k(s));
  if(s.timer===5)coverage.staleSkip++;
  if(s.timer===2&&s.terminal)coverage.loserDebt++;
  if(s.retirement===2)coverage.retired++;
  if(!s.permit)coverage.refunded++;
  for(const op of ops){
   const t=step(s,op);edges++;if(k(t)!==k(s))changed++;
   if(!valid(t))throw Error("bad transition "+JSON.stringify({s,op,t}));
   if(!seen.has(k(t))){seen.set(k(t),[...tr,op]);q.push(t);}
   for(const m of mutants)if(!witnesses[m]&&!valid(step(s,op,m)))witnesses[m]=[...tr,op];
  }
 }
 // Exact unfenced check-then-reserve counterexample, independent of gate representation.
 const stale={...init,timer:1,gate:0,terminal:1,retirement:2,notification:1,permit:0};
 const late={...stale,timer:2,debt:1};
 if(valid(late))throw Error("missing late reservation witness");
 if(Object.keys(witnesses).length!==mutants.length||Object.values(coverage).some(x=>!x))throw Error("missing coverage");
 return {states:q.length,edges,changed,coverage,witnesses,lateReservationWitness:true};
}
console.log(JSON.stringify(verify()));
