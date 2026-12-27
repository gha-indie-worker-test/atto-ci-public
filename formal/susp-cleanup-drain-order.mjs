// Abstract two-callback cleanup drain; fixed result and cancellation only. Not a runtime proof.
function verifyCleanupOrder() {
 const init={phase:"body",stack:[0,1],active:-1,completed:[],cancelled:false,result:null};
 const actions=["return","cancel","start","park","complete","resume","finish","publish","retire"];
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 function step(s,a,m){
  let t={...s,stack:[...s.stack],completed:[...s.completed]};
  if(a==="return"&&s.phase==="body")t.phase="drain";
  else if(a==="cancel"&&!["published","retired"].includes(s.phase)){
   t.cancelled=true;if(s.phase==="body")t.phase="drain";
   if(m==="cancelDropsCleanup"&&s.active!==-1){t.active=-1;t.phase="drain"}
  }else if(a==="start"&&s.phase==="drain"&&s.stack.length){t.active=m==="fifo"?t.stack.shift():t.stack.pop();t.phase="running"}
  else if(a==="park"&&s.phase==="running")t.phase="pending";
  else if(a==="complete"&&s.phase==="pending"){t.phase=m==="inlineCompletion"?"running":"ready"}
  else if(a==="resume"&&s.phase==="ready")t.phase="running";
  else if(a==="finish"&&s.phase==="running"){t.completed.push(s.active);t.active=-1;t.phase="drain"}
  else if(a==="publish"&&s.phase==="drain"&&(s.stack.length===0||m==="earlyPublish")){t.phase="published";t.result=s.cancelled&&m!=="ignoreCancel"?"cancelled":42}
  else if(a==="retire"&&(s.phase==="published"||(m==="earlyRetire"&&s.phase==="pending")))t.phase="retired";
  return t;
 }
 function invariant(s){
  const terminal=["published","retired"].includes(s.phase);
  if(!eq(s.completed,[1,0].slice(0,s.completed.length)))throw Error("LIFO completion");
  if(new Set([...s.stack,...s.completed,...(s.active<0?[]:[s.active])]).size!==2||s.stack.length+s.completed.length+Number(s.active>=0)!==2)throw Error("cleanup conservation");
  if((s.active>=0)!==["running","pending","ready"].includes(s.phase))throw Error("active cleanup phase");
  if(terminal&&(s.active!==-1||s.stack.length!==0||s.completed.length!==2))throw Error("quiescence before publication/retirement");
  if(s.result!==(terminal?(s.cancelled?"cancelled":42):null))throw Error("cancelled result or early publication");
 }
 function explore(m){let queue=[init],seen=new Set([JSON.stringify(init)]),edges=0;
  for(let i=0;i<queue.length;i++){let s=queue[i];invariant(s);
   for(let a of actions){let t=step(s,a,m);invariant(t);edges++;
    if(a==="complete"&&s.phase==="pending"&&t.phase!=="ready")throw Error("completion must enqueue, not resume");
    const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);queue.push(t)}
   }
  }return {states:queue.length,edges};
 }
 const counts=explore(null),controls={};for(let m of ["fifo","cancelDropsCleanup","inlineCompletion","earlyPublish","ignoreCancel","earlyRetire"]){try{explore(m)}catch(e){controls[m]=e.message}if(!controls[m])throw Error("mutant survived "+m)}
 return {...counts,controls};
}
console.log(JSON.stringify(verifyCleanupOrder(),null,2));
