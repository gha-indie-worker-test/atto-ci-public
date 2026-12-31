// Abstract interleaving model; not a C++ memory-model or end-to-end liveness proof.
function verifyWakeLatch(){
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 // Two one-shot producers: accepted metadata publication and subsequent notification
 // are distinct operations. Owner scans, prepares to park, and waits with predicate.
 // Closing is legal only after producer admission seals and accepted signals finish.
 const explore=(mutant)=>{
  const initial={posted:0,signaled:0,consumed:0,sealed:false,closed:false,pending:false,phase:0};
  const queue=[initial],seen=new Set([JSON.stringify(initial)]);
  let edges=0,accepted=0,denied=0;
  const actions=[["post",1],["post",2],["signal",1],["signal",2],["scan",0],["park",0],["wake",0],["seal",0],["close",0],["spurious",0]];
  for(let i=0;i<queue.length;i++){
   const s=queue[i];
   for(const [op,b] of actions){
    const n={...s};let ok=false;
    const queued=s.posted&~s.consumed;
    if(op==="post"&&!s.sealed&&!(s.posted&b)){n.posted|=b;ok=true;}
    if(op==="signal"&&(s.posted&b)&&!(s.signaled&b)&&!s.closed){
     n.signaled|=b;
     if(mutant!=="transient-signal"||s.phase===2)n.pending=true;
     ok=true;
    }
    if(op==="scan"&&s.phase===0){
     if(queued){n.consumed|=queued&-queued;ok=true;}
     else if(s.closed){n.phase=3;ok=true;}
     else{n.phase=1;ok=true;}
    }
    if(op==="park"&&s.phase===1){
     if(mutant==="ignore-predicate"){n.phase=2;n.pending=false;}
     else if(s.pending){n.pending=false;n.phase=0;}
     else if(s.closed)n.phase=0;
     else n.phase=2;
     ok=true;
    }
    if(op==="wake"&&s.phase===2&&(s.pending||s.closed)){
     n.pending=false;n.phase=0;ok=true;
     if(mutant==="stop-before-drain"&&s.closed)n.phase=3;
    }
    if(op==="spurious"&&s.phase===2){ok=true;} // predicate rechecked; no false readiness
    if(op==="seal"&&!s.sealed){n.sealed=true;ok=true;}
    if(op==="close"&&s.sealed&&!s.closed&&(s.posted===s.signaled||mutant==="early-close")){
     n.closed=true;ok=true;
    }
    check((n.consumed&~n.posted)===0,"phantom consumption");
    check((n.signaled&~n.posted)===0,"phantom notification");
    check(!n.closed||(n.sealed&&n.posted===n.signaled),"closed before accepted producers quiesced");
    check(n.phase!==3||(n.closed&&n.posted===n.consumed),"owner retired with pending completions");
    check(!(n.phase===2&&!n.pending&&!n.closed&&(n.posted&~n.consumed)&&n.posted===n.signaled),"lost wake: published work stranded after notifications settled");
    if(ok)accepted++;else{denied++;check(JSON.stringify(n)===JSON.stringify(s),"denial changed state");}
    edges++;const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);queue.push(n);}
   }
  }
  return {states:seen.size,edges,accepted,denied};
 };
 const correct=explore("");
 const controls={};for(const m of ["transient-signal","ignore-predicate","stop-before-drain","early-close"]){try{explore(m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}check(controls[m]!=="ESCAPED","mutation escaped "+m)}
 return {correct,controls};
}
console.log(JSON.stringify(verifyWakeLatch()));
