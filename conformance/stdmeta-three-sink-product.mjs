// Finite serialized host model, not guest or weak-memory refinement.
function verify(mutant=""){
 // Two tagged records per sink, one physical slot. Finite interleaving model.
 const init=()=>({phase:"open",r:["new","new"],accepted:[],delivered:[]});
 const key=JSON.stringify;
 function next(s){
  const es=[];const add=(op,f)=>{let t=JSON.parse(key(s));f(t);es.push([op,t]);};
  const slot=s.r.some(x=>x==="queued"||x==="active"||x==="aborted-active");
  for(let i=0;i<2;i++){
   if(s.phase==="open"&&s.r[i]==="new")add("submit "+i,t=>{if(slot||s.r.includes("waiting"))t.r[i]="waiting";else{t.r[i]="queued";t.accepted.push(i);}});
   if(s.r[i]==="waiting")add("cancel "+i,t=>{t.r[i]="cancelled";});
   if(s.phase==="open"&&!slot&&s.r[i]==="waiting")add("promote "+i,t=>{t.r[i]="queued";t.accepted.push(i);});
   if(s.r[i]==="queued")add("start "+i,t=>{t.r[i]="active";});
   if(s.r[i]==="active")add("complete "+i,t=>{t.r[i]="delivered";t.delivered.push(i);});
   if(s.r[i]==="aborted-active")add("late completion "+i,t=>{t.r[i]=mutant==="late-success"?"delivered":"failed";if(mutant==="late-success")t.delivered.push(i);});
   if(mutant==="cancel-committed"&&s.r[i]==="queued")add("bad cancel "+i,t=>{t.r[i]="cancelled";});
  }
  if(s.phase==="open")add("seal",t=>{t.phase="sealed";t.r=t.r.map(x=>x==="waiting"?"rejected":x);});
  if(s.phase!=="aborted"&&(s.phase==="open"||slot))add("abort",t=>{t.phase="aborted";t.r=t.r.map(x=>x==="active"?(mutant==="early-credit"?"failed":"aborted-active"):x==="queued"?"failed":x==="waiting"?"rejected":x);});
  return es;
 }
 function inv(s){
  const committed=["queued","active","aborted-active","delivered","failed"];
  if(s.r.filter(x=>["queued","active","aborted-active"].includes(x)).length>1)return "slot bound";
  if(s.accepted.length!==new Set(s.accepted).size)return "duplicate admission";
  if(s.delivered.length!==new Set(s.delivered).size)return "duplicate delivery";
  for(let i=0;i<2;i++)if(s.accepted.includes(i)!==committed.includes(s.r[i]))return "admission conservation";
  if(s.delivered.some((x,i)=>x!==s.accepted[i]||s.r[x]!=="delivered"))return "FIFO";
  if(s.phase!=="open"&&s.r.includes("waiting"))return "post-seal waiter";
  if(s.phase==="aborted"&&s.r.some(x=>x==="active"||x==="queued"))return "post-abort live receipt";
  return "";
 }
 const states=[init()],seen=new Set([key(states[0])]);let edges=0;
 for(let i=0;i<states.length;i++)for(const [op,t] of next(states[i])){
  edges++;const s=states[i];let error=inv(t);
  if(s.phase==="aborted"&&(t.phase!=="aborted"||key(t.delivered)!==key(s.delivered)))error="sticky abort";
  if(op==="abort"&&s.r.includes("active")&&!t.r.includes("aborted-active"))error="physical credit released early";
  if(error)return {error,op};
  if(!seen.has(key(t))){seen.add(key(t));states.push(t);}
 }
 // Independent product: for every reachable local state, both peer slots
 // are arbitrary reachable states. Each action changes only its selected sink.
 let productTransitions=0;
 for(const s of states)for(const [op,t] of next(s))for(const peer of states){
   const before=[s,peer,peer],after=[t,peer,peer];
   if(mutant==="cross-sink"&&op==="abort")after[1]=t;
   if(key(before[1])!==key(after[1])||key(before[2])!==key(after[2]))return {error:"cross-sink mutation",op};
   productTransitions+=3*states.length;
 }
 return {states:states.length,edges,productStates:states.length**3,productTransitions};
}
const normal=verify();
const mutants=['late-success','early-credit','cancel-committed','cross-sink'].map(m=>({m,...verify(m)}));
if(normal.error||mutants.some(m=>!m.error))throw Error('formal control failed');
console.log(JSON.stringify({normal,mutants}));
