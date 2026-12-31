// Serialized transient readiness and durable runnable notification model.
console.log(JSON.stringify((function verify(){
 const N=3, init={ready:false, signals:0, pc:[0,0,0]}; // 0 idle, 1 parked, 2 runnable, 3 claimed, 4 cancelled
 const key=JSON.stringify, actions=[["signal",0],["externalTake",0],...Array.from({length:N},(_,i)=>["register","dispatch","cancel"].map(op=>[op,i])).flat()];
 function walk(mut){
  const seen=new Set([key(init)]),todo=[init];let transitions=0,signals=0,consumed=0,staleWake=0,claims=0,allParked=0;
  for(let k=0;k<todo.length;k++){const s=todo[k];if(s.pc.every(p=>p===1))allParked++;
   for(const [op,i] of actions){let t={...s,pc:s.pc.slice()},ok=false;
    if(op==="signal"&&!s.ready&&s.signals<2){t.ready=true;t.signals++;ok=true;signals++;for(let j=0;j<N;j++)if(t.pc[j]===1){t.pc[j]=2;if(mut==="notify-one")break;}}
    if(op==="externalTake"&&s.ready){t.ready=false;ok=true;consumed++;}
    if(op==="register"&&s.pc[i]===0){t.pc[i]=s.ready&&mut!=="blind-register"?2:1;ok=true;}
    if(op==="dispatch"&&s.pc[i]===2){ok=true;if(s.ready||mut==="trust-wake"){t.pc[i]=3;t.ready=false;claims++;}else{t.pc[i]=1;staleWake++;}}
    if(op==="cancel"&&(s.pc[i]===1||s.pc[i]===2)){t.pc[i]=4;ok=true;}
    transitions++;
    if(!ok&&key(s)!==key(t))throw Error("failure atomicity");
    if(op==="dispatch"&&ok&&t.pc[i]===3&&!s.ready)throw Error("stale wake grants work");
    if(t.ready&&t.pc.includes(1))throw Error("ready waiter left parked");
    if(s.pc.some((p,j)=>(p===3||p===4)&&t.pc[j]!==p))throw Error("terminal mutation");
    const z=key(t);if(!seen.has(z)){seen.add(z);todo.push(t);}
   }
  }return {states:seen.size,transitions,signals,consumed,staleWake,claims,allParked};
 }
 const positive=walk(null),negative={};for(const [m,w] of Object.entries({"notify-one":"ready waiter left parked","blind-register":"ready waiter left parked","trust-wake":"stale wake grants work"})){let got="";try{walk(m)}catch(e){got=e.message}if(got!==w)throw Error(m+":"+got);negative[m]=got;}for(const v of Object.values(positive))if(!v)throw Error("vacuous");return {bounds:{waiters:N,signals:2,oneSharedPermit:true},positive,negative,scope:"serialized atomic registration/notification/dispatch abstraction; no weak-memory refinement, actual scheduler integration or unconditional fairness"};
})(),null,2));
