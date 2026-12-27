// Bounded local lifecycle reference; not production or guest execution.
// Phase values: empty=0, starting=1, ready=2, stopping=3.
function checkLifecycle(mutant="none"){
 const start=[0,0,[0,0],[0,0]]; // desired, authority epoch, [phase,incarnation] twice; 0 empty,1 starting,2 ready,3 stopping
 const key=JSON.stringify, q=[start], seen=new Set([key(start)]);let transitions=0,rejections=0,accepted=0,staleTickets=0;
 const count=s=>s.slice(2).filter(x=>x[0]!==0).length;
 for(let i=0;i<q.length;i++){
  const s=q[i], [d,e]=s; if(count(s)>2)throw Error("quota");
  const add=(t)=>{transitions++;let k=key(t);if(!seen.has(k)){seen.add(k);q.push(t)}};
  for(let n=0;n<=2;n++)if(n!==d)add([n,e,s[2],s[3]]);
  if(e===0)add([d,1,s[2],s[3]]);
  for(let slot=2;slot<4;slot++){
   const [phase,g]=s[slot];
   for(const kind of ["start","stop","ready","retire"]){
    const command=kind==="start"||kind==="stop";
    for(let token=0;token<=(command?1:2);token++){
     const good=kind==="start"?token===e&&phase===0&&g<2&&count(s)<d:
       kind==="stop"?token===e&&(phase===1||phase===2)&&s.slice(2).filter(x=>x[0]===1||x[0]===2).length>d:
       kind==="ready"?token===g&&phase===1:
       token===g&&phase===3;
     const authority=token===e||mutant==="oldEpoch", match=token===g;
     const allow=kind==="start"?authority&&(phase===0||mutant==="duplicateStart")&&g<2&&count(s)<d:
       kind==="stop"?authority&&(phase===1||phase===2)&&s.slice(2).filter(x=>x[0]===1||x[0]===2).length>d:
       kind==="ready"?(match||mutant==="staleReady")&&(phase===1||mutant==="resurrect"&&phase===3):
       (match||mutant==="staleRetire")&&phase===3;
     let t=s;
     if(allow){
      t=s.slice();t[slot]=kind==="start"?[1,mutant==="reuseGen"?g:g+1]:kind==="stop"?[mutant==="earlyFree"?0:3,g]:kind==="ready"?[2,g]:[0,g];
      accepted++;
     }else {rejections++;if(!command&&token!==g)staleTickets++;}
     if(allow!==good)throw Error("admission mismatch "+kind+" "+key(s)+" token="+token);
     if(allow){
      const [nextPhase,nextG]=t[slot];
      if(kind==="start"&&(phase!==0||nextG!==g+1||nextPhase!==1||count(t)!==count(s)+1||count(t)>d))throw Error("invalid reservation");
      if(kind==="stop"&&(nextPhase!==3||nextG!==g||count(t)!==count(s)))throw Error("premature release");
      if(kind==="ready"&&(phase!==1||nextPhase!==2||nextG!==g))throw Error("stale readiness");
      if(kind==="retire"&&(phase!==3||nextPhase!==0||nextG!==g||count(t)!==count(s)-1))throw Error("invalid retirement");
     }else if(key(t)!==key(s))throw Error("rejection changed state");
     add(t);
    }
   }
  }
 }
 if(!accepted||!rejections||!staleTickets)throw Error("vacuous");
 return {states:seen.size,transitions,accepted,rejections,staleTickets};
}
const result=checkLifecycle();
for(const m of ["oldEpoch","reuseGen","earlyFree","staleReady","staleRetire","duplicateStart","resurrect"]){let caught=false;try{checkLifecycle(m)}catch(e){caught=true;console.log(m+": "+e.message)}if(!caught)throw Error("surviving mutant "+m);}
console.log(JSON.stringify(result));
