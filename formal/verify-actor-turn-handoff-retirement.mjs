// Bounded abstract gate; atomic finish models callback unwind and permit transfer.
// Rejection observation/pin settlement is separate. No JVM memory refinement or liveness claim.
function verifyHandoff(){
 const assert=(ok,m)=>{if(!ok)throw Error(m)};
 const explore=(max,backlog,mutant="")=>{
  // phase: 0 unused, 1 logical queue, 2 handed off, 3 running,
  // 4 rejected awaiting observer/pin release, 5 settled.
  const initial={closed:false,phase:[0,0,0],pin:[0,0,0],queue:[],started:[0,0,0],rejected:[0,0,0]};
  const key=s=>JSON.stringify(s),states=[initial],seen=new Set([key(initial)]);
  const ops=["close"];for(let i=0;i<3;i++)for(const op of ["admit","enter","submit-fail","finish","reject-return"])ops.push([op,i]);
  let edges=0,accepted=0,denied=0;
  const occupancy=s=>s.phase.filter(p=>p===2||p===3).length;
  const inv=s=>{
   assert(occupancy(s)<=max,"permit bound");
   assert(s.queue.length<=backlog&&new Set(s.queue).size===s.queue.length,"logical backlog bound/uniqueness");
   assert(s.queue.every(i=>s.phase[i]===1)&&s.phase.filter(x=>x===1).length===s.queue.length,"queue census");
   assert(!s.closed||!s.phase.some(p=>p===1||p===2),"close left unstarted admission");
   for(let i=0;i<3;i++){
    assert(s.pin[i]===Number(s.phase[i]>=1&&s.phase[i]<=4),"pin conservation");
    assert(s.started[i]+s.rejected[i]<=1,"duplicate or conflicting terminal ownership");
    assert(s.phase[i]!==3||s.started[i]===1,"unauthenticated entry");
   }
  };
  const transfer=s=>{if(!s.closed&&s.queue.length){const i=mutant==="lifo"?s.queue.pop():s.queue.shift();return i;}return -1;};
  for(let k=0;k<states.length;k++)for(const action of ops){
   const [op,i]=typeof action==="string"?[action,-1]:action;
   const s=states[k],n=JSON.parse(key(s));let ok=false;
   const handoff=()=>{const j=transfer(n);if(j>=0){assert(j===s.queue[0],"non-FIFO successor");n.phase[j]=2;}};
   if(op==="admit"&&!s.closed&&s.phase[i]===0&&(occupancy(s)<max||s.queue.length<backlog)){
    n.pin[i]=1;if(occupancy(s)<max)n.phase[i]=2;else{n.phase[i]=1;n.queue.push(i);}ok=true;
   }
   if(op==="enter"&&(s.phase[i]===2||(mutant==="replay"&&s.phase[i]===5&&s.started[i]===1))){
    assert(!s.closed,"entry after close");n.phase[i]=3;n.started[i]++;ok=true;
   }
   if(op==="submit-fail"&&(s.phase[i]===2||(mutant==="late-failure"&&s.phase[i]===3))){
    n.phase[i]=4;n.rejected[i]++;handoff();ok=true;
   }
   if(op==="finish"&&s.phase[i]===3){n.phase[i]=5;n.pin[i]=0;handoff();ok=true;}
   if(op==="reject-return"&&s.phase[i]===4){n.phase[i]=5;n.pin[i]=0;ok=true;}
   if(op==="close"&&!s.closed){
    n.closed=true;n.queue=[];
    for(let j=0;j<3;j++){
     if(n.phase[j]===1||(n.phase[j]===2&&mutant!=="leak-handoff")){
      n.phase[j]=4;n.rejected[j]++;
     }
     if(n.phase[j]===3&&mutant==="early-running-release")n.pin[j]=0;
    }
    ok=true;
   }
   inv(n);edges++;
   if(ok)accepted++;else{denied++;assert(key(n)===key(s),"denial changed state");}
   const id=key(n);if(!seen.has(id)){seen.add(id);states.push(n);}
  }
  return {max,backlog,states:seen.size,edges,accepted,denied};
 };
 const profiles=[[1,1],[1,2],[2,1],[2,2]].map(([m,b])=>explore(m,b));
 const controls={};for(const m of ["leak-handoff","early-running-release","late-failure","replay","lifo"]){try{explore(1,2,m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}assert(controls[m]!=="ESCAPED","undetected "+m);}
 return {profiles,controls};
}
console.log(JSON.stringify(verifyHandoff()));
