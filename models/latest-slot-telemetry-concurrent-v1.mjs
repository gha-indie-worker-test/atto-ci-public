// Abstract SC finite history checker, noncritical lossy telemetry only.
// Not production runtime, weak-memory, or timing verification.
function checkConcurrent() {
  const ops=["p0","p1","take","close"], modes=["baseline","stalePublish","staleTake","dropClose","splitIdentity"];
  const initial=[{closed:false,slot:null,next:0},{closed:false,slot:[0,0],next:1},{closed:true,slot:[0,1],next:1}];
  const schedules=[];
  function gen(a,counts){if(a.length===9){schedules.push(a);return;}for(let i=0;i<3;i++)if(counts[i]<3){const b=counts.slice();b[i]++;gen([...a,[i,counts[i]]],b);}}
  gen([],[0,0,0]);
  const permutations=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  // Oracle uses prefix events rather than mutation of the candidate's slot.
  function spec(order,operations,init){
    const events=[],outputs=[];
    const read=()=>{const j=events.findLastIndex(e=>e.kind==="take");const p=events.slice(j+1).findLast(e=>e.kind==="pub");return p?p.slot:j<0?init.slot:null;};
    const isClosed=()=>init.closed||events.some(e=>e.kind==="close");
    const next=()=>init.next+events.filter(e=>e.kind==="pub").length;
    for(const i of order){
      const op=operations[i],pending=read();
      if(op==="close"){events.push({kind:"close"});outputs[i]="closed";}
      else if(op==="take"){outputs[i]=pending?pending.join(":"):isClosed()?"closed":"empty";events.push({kind:"take"});}
      else if(isClosed())outputs[i]="closed";
      else {outputs[i]=pending?"replaced":"accepted";events.push({kind:"pub",slot:[next(),Number(op[1])]});}
    }
    return {outputs,final:{closed:isClosed(),slot:read(),next:next()}};
  }
  function candidate(schedule,operations,init,mode){
    let state={...init}, outputs=[], snapshots=[];
    for(const [i,phase] of schedule){
      if(phase===0){snapshots[i]={...state};continue;}
      if(phase===2)continue;
      const op=operations[i], snap=snapshots[i];
      if(op==="close"){state.closed=true;if(mode==="dropClose")state.slot=null;outputs[i]="closed";}
      else if(op==="take"){const r=mode==="staleTake"?snap:state;outputs[i]=r.slot?r.slot.join(":"):r.closed?"closed":"empty";if(r.slot)state.slot=null;}
      else {const r=mode==="stalePublish"?snap:state;if(r.closed){outputs[i]="closed";continue;}outputs[i]=r.slot?"replaced":"accepted";state.slot=[mode==="splitIdentity"?snap.next:state.next,Number(op[1])];state.next++;}
    }
    return {outputs,final:state};
  }
  let histories=0,orderedWitnesses=0;const rejected=Object.fromEntries(modes.slice(1).map(m=>[m,0])),examples={};
  for(const schedule of schedules){
    const inv=[],resp=[];schedule.forEach(([i,p],k)=>{if(p===0)inv[i]=k;if(p===2)resp[i]=k;});
    const orders=permutations.filter(p=>p.every((i,k)=>p.slice(k+1).every(j=>resp[j]>inv[i])));
    for(const init of initial)for(const a of ops)for(const b of ops)for(const c of ops){
      const operations=[a,b,c],expected=orders.map(o=>spec(o,operations,init));
      histories++;orderedWitnesses+=expected.length;
      for(const mode of modes){
        const actual=candidate(schedule,operations,init,mode);
        if(!expected.some(e=>eq(e,actual))){
          if(mode==="baseline")throw Error("baseline not linearizable "+JSON.stringify({schedule,operations,init,actual}));
          rejected[mode]++;
          if(!examples[mode])examples[mode]={schedule,operations,init,actual};
        }
      }
    }
  }
  if(schedules.length!==1680||histories!==322560||Object.values(rejected).some(n=>n===0))throw Error("coverage failure");
  return {schedules:schedules.length,histories,orderedWitnesses,rejected,examples};
}
console.log(JSON.stringify(checkConcurrent()));
