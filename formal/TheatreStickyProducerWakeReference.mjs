// Bounded serialized protocol: sticky terminal results, atomic park registration and eager FIFO grant.
// No external scheduler dispatch, weak memory, wall-clock fairness, weighted quotas or native refinement claim.
function verify(){
 const N=3,C=2,E=2, check=(x,m)=>{if(!x)throw Error(m)},key=JSON.stringify,copy=x=>JSON.parse(key(x));
 const ops=[{k:"close"}];
 for(let i=0;i<N;i++){ops.push({k:"request",i});for(let e=1;e<=E+1;e++)for(const k of ["park","take","cancel","finish"])ops.push({k,i,e});}
 function run(mutant=""){
  const init={closed:false,queue:[],used:0,p:Array.from({length:N},()=>({e:0,phase:0,park:false,wake:false}))};
  const todo=[init],seen=new Set([key(init)]);let transitions=0,denied=0;
  const cover={earlyGrant:0,parkedGrant:0,parkedCancel:0,earlyResult:0,returnedCredit:0,stale:0,closedActive:0,grantRollback:0,fullWait:0};
  function terminal(p,phase){p.phase=phase;if(p.park&&mutant!=="dropWake")p.wake=true;}
  for(let n=0;n<todo.length;n++)for(const a of ops){
   const s=todo[n],t=copy(s),i=a.i??0,p=t.p[i],old=s.p[i],exact=a.e===old.e;let ok=false;
   function pump(){
    if(mutant==="noPump"&&a.k==="finish")return;
    while(!t.closed&&t.used<C&&t.queue.length){
     const j=t.queue.shift(),q=t.p[j];
     if(q.park)cover.parkedGrant++;else cover.earlyGrant++;
     terminal(q,2);t.used++;
    }
   }
   if(a.k==="request"&&!s.closed&&!old.phase&&old.e<E){p.e++;p.phase=1;t.queue.push(i);ok=true;pump();if(p.phase===1)cover.fullWait++;}
   if(a.k==="park"&&exact&&!old.park&&(old.phase===1||old.phase===2||old.phase===4)){
    if(old.phase===1)p.park=true;
    else {cover.earlyResult++;if(mutant==="blindPark")p.park=true;}
    ok=true;
   }
   if(a.k==="take"&&exact&&(old.phase===2||old.phase===4)){
    p.phase=old.phase===2?3:0;p.park=p.wake=false;ok=true;
   }
   if(a.k==="cancel"&&(exact||mutant==="staleCancel")&&(old.phase===1||old.phase===2)){
    if(old.phase===1)t.queue.splice(t.queue.indexOf(i),1);
    else{t.used--;cover.grantRollback++;}
    if(p.park)cover.parkedCancel++;
    terminal(p,4);ok=true;pump();
   }
   if(a.k==="finish"&&exact&&old.phase===3){p.phase=0;t.used--;ok=true;cover.returnedCredit++;pump();}
   if(a.k==="close"&&!s.closed){
    t.closed=true;t.queue=[];
    for(const q of t.p){if(q.phase===2)t.used--;if(q.phase===1||q.phase===2)terminal(q,4);if(q.phase===3)cover.closedActive++;}
    ok=true;
   }
   if(a.e!==undefined&&!exact&&old.phase){cover.stale++;check(!ok,"exact epoch");}
   if(!ok){denied++;check(key(s)===key(t),"denial atomicity");}
   check(t.used===t.p.filter(q=>q.phase===2||q.phase===3).length&&t.used<=C,"credit conservation");
   check(new Set(t.queue).size===t.queue.length&&t.p.every((q,j)=>(q.phase===1)===t.queue.includes(j)),"queue conservation");
   check(t.closed||t.used===C||!t.queue.length,"eager grant");
   check(t.p.every(q=>!q.park||q.phase===1||q.wake),"no lost wake");
   check(t.p.every(q=>!q.wake||(q.park&&(q.phase===2||q.phase===4))),"notification validity");
   check(!t.closed||t.p.every(q=>q.phase!==1&&q.phase!==2),"closed ingress");
   if(ok&&a.k==="close")check(s.p.every((q,j)=>q.phase!==3||t.p[j].phase===3),"active retention");
   transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);check(todo.length<100000,"state budget");}
  }
  if(!mutant)for(const [k,v] of Object.entries(cover))check(v>0,"uncovered "+k);
  return {states:seen.size,transitions,denied,cover};
 }
 const positive=run(),controls={};
 for(const [m,w] of [["dropWake","no lost wake"],["blindPark","no lost wake"],["noPump","eager grant"],["staleCancel","exact epoch"]]){
  let got;try{run(m)}catch(e){got=e.message}check(got===w,m+": "+got);controls[m]=got;
 }
 return {scope:"BOUNDED_STICKY_FIFO_WAKEUP_REFERENCE",bounds:{producers:N,capacity:C,epochs:E},positive,controls};
}
console.log(JSON.stringify(verify(),null,2));
