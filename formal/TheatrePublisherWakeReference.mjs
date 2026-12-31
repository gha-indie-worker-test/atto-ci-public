// Abstract monotonic rank and persistent predicate wait/notify model.
console.log(JSON.stringify((function verify(){
 const rank=(e,p)=>8*e+(p===0?7:p);
 const pairs=[[1,2],[1,6],[2,3],[2,6],[3,4],[3,5],[4,6],[5,0],[6,0]];
 let phaseChecks=0,admissionChecks=0;
 for(let e=1;e<=65535;e++){for(const [p,q] of pairs){if(rank(e,q)<=rank(e,p))throw Error("nonincreasing phase");phaseChecks++;}}
 for(let e=0;e<65535;e++){for(const p of [1,2]){if(rank(e+1,p)<=rank(e,0))throw Error("nonincreasing admission");admissionChecks++;}}
 if(rank(0,1)>=rank(65535,0))throw Error("wrap control");
 // One persistent predicate transition and one waiter. Notify may be delayed
 // arbitrarily; assume it eventually executes. Atomic wait compares at park.
 const initial={changed:false,notified:false,pc:0,snapshot:0};
 const key=JSON.stringify;
 function walk(mut){
  let todo=[initial],seen=new Set([key(initial)]),transitions=0,terminal=0,early=0,parked=0;
  for(let k=0;k<todo.length;k++){const s=todo[k],next=[];
   if(!s.changed)next.push({...s,changed:true});
   if(s.changed&&!s.notified)next.push({...s,notified:true,pc:s.pc===3&&mut!=="omit-notify"?4:s.pc});
   if(s.pc===0)next.push({...s,pc:1,snapshot:Number(s.changed)});
   if(s.pc===1)next.push({...s,pc:s.snapshot?4:2});
   if(s.pc===2){const mismatch=Number(s.changed)!==s.snapshot;
    next.push({...s,pc:mismatch&&mut!=="blind-park"?4:3});if(mismatch)early++;else parked++;}
   if(s.pc===4&&s.changed&&s.notified)terminal++;
   if(s.pc===3&&s.changed&&s.notified)throw Error("lost wakeup");
   for(const t of next){transitions++;const z=key(t);if(!seen.has(z)){seen.add(z);todo.push(t);}}
  }return {states:seen.size,transitions,terminal,early,parked};
 }
 const positive=walk(null),negative={wrap:"rank decreases"};
 for(const m of ["blind-park","omit-notify"]){let got="";try{walk(m)}catch(e){got=e.message}if(got!=="lost wakeup")throw Error("undetected "+m);negative[m]=got;}
 return {phaseChecks,admissionChecks,positive,negative,scope:"rank checks for enumerated per-owner transition classes; one persistent predicate change and one waiter; eventual notification and scheduling assumed; no source refinement, transient readiness, or language memory-model theorem"};
})(),null,2));
