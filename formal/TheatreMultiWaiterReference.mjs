// Bounded persistent predicate notification model with three waiters.
console.log(JSON.stringify((function verify(){
 const N=3;
 const init={changed:false,notified:false,pc:Array(N).fill(0),snap:Array(N).fill(0)};
 const key=JSON.stringify;
 function walk(mut){
  const todo=[init],seen=new Set([key(init)]);let transitions=0,allDone=0,allParked=0,latePark=0;
  for(let k=0;k<todo.length;k++){const s=todo[k],next=[];
   if(s.pc.every(x=>x===3))allParked++;
   if(s.changed&&s.notified&&s.pc.every(x=>x===4))allDone++;
   if(s.changed&&s.notified&&s.pc.some(x=>x===3))throw Error("lost wakeup");
   if(!s.changed)next.push({...s,changed:true});
   if(s.changed&&!s.notified){const pc=s.pc.slice();let woke=false;for(let i=0;i<N;i++)if(pc[i]===3&&(mut!=="notify-one"||!woke)){pc[i]=4;woke=true;}next.push({...s,notified:true,pc});}
   for(let i=0;i<N;i++){
    const pc=s.pc.slice(),snap=s.snap.slice();
    if(pc[i]===0){snap[i]=Number(s.changed);pc[i]=1;}
    else if(pc[i]===1){pc[i]=snap[i]?4:2;}
    else if(pc[i]===2){const mismatch=Number(s.changed)!==snap[i];if(mismatch)latePark++;pc[i]=mismatch&&mut!=="blind-park"?4:3;}
    else continue;
    next.push({...s,pc,snap});
   }
   for(const t of next){transitions++;const z=key(t);if(!seen.has(z)){seen.add(z);todo.push(t);}}
  }return {states:seen.size,transitions,allDone,allParked,latePark};
 }
 const positive=walk(null),negative={};
 for(const m of ["notify-one","blind-park"]){let got="";try{walk(m)}catch(e){got=e.message}if(got!=="lost wakeup")throw Error("undetected "+m);negative[m]=got;}
 for(const v of Object.values(positive))if(!v)throw Error("vacuous");
 return {waiters:N,positive,negative,scope:"one persistent predicate change, delayed notification and three waiters; eventual notification and scheduling assumed; no transient readiness or source refinement"};
})(),null,2));
