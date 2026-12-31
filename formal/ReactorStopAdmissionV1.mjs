// Atomic sequentially consistent admission/retirement abstraction, not a full memory-model or I/O cancellation proof.
function verifyStop(){
 const initial={sealed:false,fd:true,lanes:[0,0],accepted:0,retired:0};
 // lane states: 0 idle, 1 lease acquired, 2 notification completed, 3 finished/denied.
 const key=JSON.stringify;
 function explore(mutant=""){
  const todo=[initial],seen=new Set([key(initial)]);let edges=0,closed=0;
  function add(s,n){
   edges++;
   if(s.sealed&&n.accepted!==s.accepted)throw Error("post-seal admission");
   if(n.retired>n.accepted||n.accepted-n.retired!==n.lanes.filter(x=>x===1||x===2).length)throw Error("lease conservation");
   if(!n.fd&&(!n.sealed||n.lanes.some(x=>x===1||x===2)))throw Error("descriptor close with live lease");
   const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n);}
  }
  for(let i=0;i<todo.length;i++){
   const s=todo[i];if(!s.fd)closed++;
   if(!s.sealed)add(s,{...s,sealed:true});
   if(s.fd&&s.sealed&&(s.accepted===s.retired||mutant==="premature-close"))add(s,{...s,fd:false});
   for(let j=0;j<2;j++){
    const n={...s,lanes:[...s.lanes]},l=s.lanes[j];
    if(l===0){
     if(!s.sealed||mutant==="admit-after-seal"){n.lanes[j]=1;n.accepted++;}else n.lanes[j]=3;
     add(s,n);
    }
    if(l===1){
     if(!s.fd)throw Error("notify after close");
     n.lanes[j]=2;
     if(mutant==="release-before-notify")n.retired++;
     add(s,n);
    }
    if(l===2){n.lanes[j]=3;n.retired++;add(s,n);}
   }
  }
  if(!closed)throw Error("vacuous");
  return {states:seen.size,edges,closed};
 }
 const result=explore(),controls={};
 for(const [m,want] of [["premature-close","descriptor close with live lease"],["admit-after-seal","post-seal admission"],["release-before-notify","lease conservation"]]){
  try{explore(m);}catch(e){if(e.message!==want)throw e;controls[m]=e.message;continue;}
  throw Error("mutant survived "+m);
 }
 return {...result,controls};
}
console.log(JSON.stringify(verifyStop()));
