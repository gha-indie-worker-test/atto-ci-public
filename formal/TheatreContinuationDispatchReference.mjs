// Bounded serialized continuation dispatch, not physical actor execution or weak memory proof.
function verify(){
 const N=3,C=2,E=2, key=JSON.stringify,copy=x=>JSON.parse(key(x)),check=(v,m)=>{if(!v)throw Error(m)};
 const actions=[{k:"close"}];
 for(let i=0;i<N;i++){actions.push({k:"request",i});for(let e=1;e<=E+1;e++)for(const k of ["park","dispatch","resume","cancel","finish"])actions.push({k,i,e});}
 function run(mutant=""){
  const init={closed:false,used:0,wait:[],ready:[],p:Array.from({length:N},()=>({e:0,phase:0,continuation:0}))};
  // phase idle/wait/granted/active/cancelled; continuation none/registered/queued/claimed
  const todo=[init],seen=new Set([key(init)]);let transitions=0,denied=0;
  const cover={early:0,parked:0,dispatch:0,resume:0,cancelQueued:0,cancelClaimed:0,finish:0,closeActive:0,stale:0};
  function resolve(t,i,phase){
   const p=t.p[i];p.phase=phase;
   if(p.continuation===1&&mutant!=="lost"){p.continuation=2;t.ready.push(i);}
   else if(mutant==="duplicate"&&p.continuation===2)t.ready.push(i);
  }
  function pump(t){while(!t.closed&&t.used<C&&t.wait.length){const i=t.wait.shift();resolve(t,i,2);t.used++;}}
  for(let n=0;n<todo.length;n++)for(const a of actions){
   const s=todo[n],t=copy(s),i=a.i??0,p=t.p[i],old=s.p[i],exact=a.e===old.e;let ok=false;
   if(a.k==="request"&&!s.closed&&!old.phase&&old.e<E){p.e++;p.phase=1;t.wait.push(i);pump(t);ok=true;}
   if(a.k==="park"&&exact&&!old.continuation&&[1,2,4].includes(old.phase)){
    if(old.phase===1){p.continuation=1;cover.parked++;}
    else{cover.early++;if(mutant==="blind")p.continuation=1;}
    ok=true;
   }
   if(a.k==="dispatch"&&exact&&(old.continuation===2||(mutant==="redispatch"&&old.continuation===3))&&s.ready[0]===i){
    t.ready.shift();p.continuation=3;ok=true;cover.dispatch++;
   }else if(a.k==="dispatch"&&exact&&mutant==="redispatch"&&old.continuation===3){ok=true;}
   if(a.k==="resume"&&exact&&[2,4].includes(old.phase)&&(old.continuation===0||old.continuation===3)){
    p.phase=old.phase===2?3:0;p.continuation=0;ok=true;cover.resume++;
   }
   if(a.k==="cancel"&&(exact||mutant==="stale")&&[1,2].includes(old.phase)){
    if(old.phase===1)t.wait.splice(t.wait.indexOf(i),1);else t.used--;
    if(old.continuation===2)cover.cancelQueued++;
    if(old.continuation===3)cover.cancelClaimed++;
    resolve(t,i,4);pump(t);ok=true;
   }
   if(a.k==="finish"&&exact&&old.phase===3){p.phase=0;t.used--;pump(t);ok=true;cover.finish++;}
   if(a.k==="close"&&!s.closed){t.closed=true;t.wait=[];for(let j=0;j<N;j++){const q=t.p[j];if(q.phase===2)t.used--;if([1,2].includes(q.phase))resolve(t,j,4);if(q.phase===3)cover.closeActive++;}ok=true;}
   if(a.e!==undefined&&!exact&&old.phase){cover.stale++;check(!ok,"exact epoch");}
   if(!ok){denied++;check(key(s)===key(t),"denial atomicity");}
   if(ok&&a.k==="dispatch")check(old.continuation===2&&p.continuation===3,"exclusive dispatch");
   check(t.used===t.p.filter(q=>q.phase===2||q.phase===3).length&&t.used<=C,"credit conservation");
   check(new Set(t.wait).size===t.wait.length&&t.p.every((q,j)=>(q.phase===1)===t.wait.includes(j)),"wait conservation");
   check(new Set(t.ready).size===t.ready.length&&t.p.every((q,j)=>(q.continuation===2)===t.ready.includes(j)),"ready conservation");
   check(t.p.every(q=>q.continuation!==1||q.phase===1),"no lost wake");
   check(t.p.every(q=>q.continuation<2||[2,4].includes(q.phase)),"dispatch result durable");
   check(!t.closed||!t.p.some(q=>[1,2].includes(q.phase)),"close ingress");
   check(t.closed||t.used===C||!t.wait.length,"eager grant");
   transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);todo.push(t);check(todo.length<100000,"state budget");}
  }
  if(!mutant)for(const [k,v] of Object.entries(cover))check(v>0,"uncovered "+k);
  return {states:seen.size,transitions,denied,cover};
 }
 const positive=run(),controls={};
 for(const [m,w] of [["lost","no lost wake"],["blind","no lost wake"],["duplicate","ready conservation"],["redispatch","exclusive dispatch"],["stale","exact epoch"]]){
  let got;try{run(m)}catch(e){got=e.message}check(got===w,m+": "+got);controls[m]=got;
 }
 return {scope:"BOUNDED_CONTINUATION_DISPATCH_REFERENCE",bounds:{producers:N,credits:C,epochs:E},positive,controls};
}
console.log(JSON.stringify(verify(),null,2));
