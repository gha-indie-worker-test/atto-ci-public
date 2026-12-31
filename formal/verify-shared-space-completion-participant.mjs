// Bounded abstract enrolled-pump lifecycle; no proof of external I/O settlement.
// Records abstract ticket generations and FIFO; this model checks root debt and active exclusion.
function verifyEnrolledPump(){
 const check=(b,m)=>{if(!b)throw Error(m)};
 function explore(cap,mutant=""){
  // Two enrolled pumps and one scheduler participant. Each pump has cap
  // one-shot records. Trusted producer settlement is an abstract premise.
  const init={actor:true,closed:false,retired:[false,false],sealed:[false,false],slots:[Array(cap).fill(0),Array(cap).fill(0)],active:-1};
  const key=s=>JSON.stringify(s),states=[init],seen=new Set([key(init)]);
  const actions=[["retire-actor",0,0],["seal-root",0,0]];
  for(let p=0;p<2;p++){
   for(const op of ["seal","retire","finish"])actions.push([op,p,0]);
   for(let i=0;i<cap;i++)for(const op of ["reserve","complete","cancel","enter"])actions.push([op,p,i]);
  }
  let edges=0,accepted=0,denied=0;
  const inv=s=>{
   const running=s.slots.flatMap((a,p)=>a.filter(v=>v===3).map(()=>p));
   check(running.length<=1&&((running[0]??-1)===s.active),"shared callback exclusion");
   for(let p=0;p<2;p++)check(!s.retired[p]||(s.sealed[p]&&s.slots[p].every(v=>v===0)),"retired pump with admission or live debt");
   check(!s.closed||(!s.actor&&s.retired.every(Boolean)),"root sealed with participants");
  };
  for(let k=0;k<states.length;k++)for(const [op,p,i] of actions){
   const s=states[k],n=JSON.parse(key(s));const v=s.slots[p][i];let ok=false;
   if(op==="reserve"&&v===0&&(!s.sealed[p]||mutant==="late-reserve")&&!s.retired[p]&&!s.closed){check(!s.sealed[p],"reserve after seal");n.slots[p][i]=1;ok=true;}
   if(op==="complete"&&v===1){n.slots[p][i]=2;ok=true;}
   if(op==="cancel"&&(v===1||(mutant==="cancel-active"&&v===3))){n.slots[p][i]=0;ok=true;}
   if(op==="enter"&&v===2&&(s.active===-1||mutant==="nested")&&!s.retired[p]&&!s.closed){n.slots[p][i]=3;n.active=p;ok=true;}
   if(op==="finish"&&s.active===p){n.slots[p][s.slots[p].indexOf(3)]=0;n.active=-1;ok=true;}
   if(op==="seal"&&!s.sealed[p]){n.sealed[p]=true;ok=true;}
   if(op==="retire"&&!s.retired[p]&&s.sealed[p]&&s.active===-1&&(s.slots[p].every(v=>v===0)||mutant==="early-retire")){n.retired[p]=true;ok=true;}
   if(op==="retire-actor"&&s.actor&&s.active===-1){n.actor=false;ok=true;}
   if(op==="seal-root"&&!s.closed&&!s.actor&&(s.retired.every(Boolean)||mutant==="ignore-pumps")){n.closed=true;ok=true;}
   inv(n);edges++;if(ok)accepted++;else{denied++;check(key(n)===key(s),"denial mutated state");}
   const id=key(n);if(!seen.has(id)){seen.add(id);states.push(n);}
  }
  return {cap,states:states.length,edges,accepted,denied};
 }
 const profiles=[1,2,3].map(c=>explore(c)),controls={};
 for(const m of ["late-reserve","cancel-active","nested","early-retire","ignore-pumps"]){try{explore(2,m);controls[m]="ESCAPED"}catch(e){controls[m]=e.message}check(controls[m]!=="ESCAPED","undetected "+m);}
 return {profiles,controls};
}
console.log(JSON.stringify(verifyEnrolledPump()));
