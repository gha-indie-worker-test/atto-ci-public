// Multi-lane reactor wake model: two producer lanes, split scan and delayed sticky signal.
// Atomic SC abstraction; finite workloads, no forced shutdown or weak-memory proof.
// Termination assumes all producers finish their pending notifications before FD close.
function verifyMultiWake(limits,cap){
 const init={lanes:limits.map(()=>({pub:0,take:0,closed:false,pending:"none"})),phase:"poll",armed:false,signal:false,cursor:0};
 const key=JSON.stringify, done=s=>s.lanes.every((l,i)=>l.closed&&l.take===limits[i]), work=s=>s.lanes.some(l=>l.pub>l.take);
 function explore(mutant=""){
  const todo=[init],seen=new Set([key(init)]);let edges=0,joined=0,sleeps=0;
  function put(s,n){
   edges++;
   for(let i=0;i<2;i++){const l=n.lanes[i];if(l.take>l.pub||l.pub-l.take>cap||l.pub>limits[i])throw Error("lane bound");}
   const pending=n.lanes.some(l=>l.pending!=="none");
   if(n.phase==="sleep"&&!n.signal&&!pending&&(work(n)||done(n)))throw Error("stranded work or close");
   if(n.phase==="closed"&&(!done(n)||pending))throw Error("teardown before join");
   const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n);}
  }
  const copy=s=>({...s,lanes:s.lanes.map(l=>({...l}))});
  for(let j=0;j<todo.length;j++){
   const s=todo[j];if(s.phase==="closed"){joined++;continue;}if(s.phase==="sleep")sleeps++;
   for(let i=0;i<2;i++){
    const l=s.lanes[i];
    if(l.pending==="none"&&!l.closed){
     if(l.pub<limits[i]&&l.pub-l.take<cap){const n=copy(s);n.lanes[i].pub++;n.lanes[i].pending="data";put(s,n);}
     if(l.pub===limits[i]){const n=copy(s);n.lanes[i].closed=true;n.lanes[i].pending="close";put(s,n);}
    }
    if(l.pending==="data"||l.pending==="close"){
     const n=copy(s);
     const notify=s.armed&&!(mutant==="drop-close-wake"&&l.pending==="close");
     n.lanes[i].pending=notify?"signal":"none";n.armed=false;put(s,n);
    }
    if(l.pending==="signal"){
     const n=copy(s);n.lanes[i].pending="none";
     n.signal=s.signal||!(mutant==="nonsticky-wake"&&s.phase!=="sleep");put(s,n);
    }
   }
   function take(i){const n=copy(s);n.lanes[i].take++;n.cursor=(i+1)%2;n.phase="poll";n.armed=false;put(s,n);}
   if(s.phase==="poll"){
    if(done(s)){put(s,{...s,phase:"joining",armed:false});continue;}
    if(s.signal)put(s,{...s,signal:false});
    const i=[s.cursor,(s.cursor+1)%2].find(i=>s.lanes[i].pub>s.lanes[i].take);
    if(i!==undefined)take(i);else put(s,{...s,phase:"arm"});
   }else if(s.phase==="arm")put(s,{...s,phase:"check0",armed:true});
   else if(s.phase==="check0"||s.phase==="check1"){
    const i=s.phase==="check0"?s.cursor:(s.cursor+1)%2;
    if(s.lanes[i].pub>s.lanes[i].take&&!(mutant==="skip-second-lane"&&s.phase==="check1"))take(i);
    else put(s,{...s,phase:s.phase==="check0"?"check1":"checkClose"});
   }else if(s.phase==="checkClose"){
    if(done(s))put(s,{...s,phase:"joining",armed:false});
    else put(s,{...s,phase:"commit"});
   }else if(s.phase==="commit")put(s,{...s,phase:"sleep"});
   else if(s.phase==="sleep"&&s.signal)put(s,{...s,phase:"poll",signal:false,armed:false});
   else if(s.phase==="joining"&&(mutant==="early-teardown"||s.lanes.every(l=>l.pending==="none")))put(s,{...s,phase:"closed"});
  }
  if(!joined||!sleeps)throw Error("vacuous exploration");
  return {states:seen.size,edges,joined,sleeps};
 }
 const r=explore(), controls={};
 for(const m of ["drop-close-wake","nonsticky-wake","skip-second-lane","early-teardown"]){
  try{explore(m);}catch(e){const expected=m==="early-teardown"?"teardown before join":"stranded work or close";if(e.message!==expected)throw e;controls[m]=e.message;continue;}
  throw Error("mutant survived "+m);
 }
 return {...r,controls};
}
const results=[{limits:[2,1],cap:1},{limits:[2,1],cap:2},{limits:[0,2],cap:1}].map(({limits,cap})=>({limits,cap,...verifyMultiWake(limits,cap)}));
console.log(JSON.stringify(results));
