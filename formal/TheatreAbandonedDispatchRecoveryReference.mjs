// Serialized bounded reference; claimed receipt is assumed linear and trusted.
// Callback entry and physical exit are distinct abstract transitions, not native or weak-memory refinement.
function verify(){
 const N=2,C=1,E=2,key=JSON.stringify,copy=x=>JSON.parse(key(x)),check=(v,m)=>{if(!v)throw Error(m)};
 const ops=[{k:"close"}];for(let i=0;i<N;i++){ops.push({k:"request",i});for(let e=1;e<=E+1;e++)for(const k of ["park","claim","drop","start","exit","cancel"])ops.push({k,i,e});}
 function explore(mutant=""){
  const init={closed:false,used:0,wait:[],ready:[],p:Array.from({length:N},()=>({e:0,phase:0,cont:0,registered:false,starts:0}))};
  // phases idle/wait/grant/cancel/runningGrant/runningCancel; cont none/parked/queued/claimed.
  const states=[init],seen=new Set([key(init)]);let transitions=0,denials=0;const cover={early:0,park:0,claim:0,drop:0,dropClosed:0,startGrant:0,startCancel:0,exit:0,runningClose:0,cancelClaimed:0,stale:0};
  function enqueue(t,i){t.p[i].cont=2;t.ready.push(i);}
  function resolve(t,i,phase){t.p[i].phase=phase;if(t.p[i].cont===1)enqueue(t,i);}
  function pump(t){while(!t.closed&&t.used<C&&t.wait.length){let i=t.wait.shift();t.used++;resolve(t,i,2);}}
  for(let n=0;n<states.length;n++)for(const a of ops){
   const s=states[n],t=copy(s),i=a.i??0,p=t.p[i],old=s.p[i],exact=a.e===old.e;let ok=false;
   if(a.k==="request"&&!s.closed&&(!old.phase||(mutant==="reenter"&&old.phase>=4))&&old.e<E){p.e++;p.phase=1;p.starts=0;t.wait.push(i);pump(t);ok=true;}
   if(a.k==="park"&&exact&&!old.registered&&[1,2,3].includes(old.phase)){
    p.registered=true;if(old.phase===1){p.cont=1;cover.park++;}else{enqueue(t,i);cover.early++;}ok=true;}
   if(a.k==="claim"&&exact&&old.cont===2&&s.ready[0]===i){t.ready.shift();p.cont=3;cover.claim++;ok=true;}
   if(a.k==="drop"&&exact&&old.cont===3){
    if(mutant==="lostDrop")p.cont=0;else{enqueue(t,i);if(mutant==="duplicateDrop")t.ready.push(i);}
    cover.drop++;if(s.closed)cover.dropClosed++;ok=true;
   }
   if(a.k==="start"&&exact&&(old.cont===3||(mutant==="bypassClaim"&&old.cont===2))&&[2,3].includes(old.phase)){
    p.phase=old.phase===2?4:5;p.cont=0;p.registered=false;p.starts++;if(p.phase===4)cover.startGrant++;else cover.startCancel++;ok=true;
   }
   if(a.k==="exit"&&exact&&[4,5].includes(old.phase)){if(old.phase===4)t.used--;p.phase=0;p.cont=0;cover.exit++;pump(t);ok=true;}
   if(a.k==="cancel"&&(exact||mutant==="staleCancel")&&[1,2].includes(old.phase)){
    if(old.phase===1)t.wait.splice(t.wait.indexOf(i),1);else t.used--;
    if(old.cont===3)cover.cancelClaimed++;resolve(t,i,3);pump(t);ok=true;
   }
   if(a.k==="close"&&!s.closed){t.closed=true;t.wait=[];for(let j=0;j<N;j++){const q=t.p[j];if(q.phase===2)t.used--;if([1,2].includes(q.phase))resolve(t,j,3);if(q.phase===4){cover.runningClose++;if(mutant==="earlyRefund")t.used--;}}ok=true;}
   if(a.e!==undefined&&!exact&&old.phase){cover.stale++;check(!ok,"exact epoch");}
   if(!ok){denials++;check(key(s)===key(t),"denial atomicity");}
   if(ok&&a.k==="request")check(old.phase===0,"nonreentrant request");
   if(ok&&a.k==="start")check(old.cont===3&&old.starts===0,"exclusive callback entry");
   if(ok&&a.k==="drop")check(t.used===s.used&&p.phase===old.phase,"drop preserves credit and result");
   check(t.used===t.p.filter(q=>q.phase===2||q.phase===4).length&&t.used<=C,"credit conservation");
   check(new Set(t.wait).size===t.wait.length&&t.p.every((q,j)=>(q.phase===1)===t.wait.includes(j)),"wait conservation");
   check(new Set(t.ready).size===t.ready.length&&t.p.every((q,j)=>(q.cont===2)===t.ready.includes(j)),"ready conservation");
   check(t.p.every(q=>q.registered===(q.cont!==0)),"durable registration");
   check(t.p.every(q=>q.cont!==1||q.phase===1),"park obligation");
   check(t.p.every(q=>q.cont<2||[2,3].includes(q.phase)),"terminal dispatch");
   check(t.p.every(q=>q.starts<=1&&(![4,5].includes(q.phase)||q.starts===1)),"exactly once entry");
   check(!t.closed||t.p.every(q=>![1,2].includes(q.phase)),"closed ingress");
   check(t.closed||t.used===C||!t.wait.length,"eager grant");
   transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);states.push(t);check(states.length<100000,"state budget");}
  }
  if(!mutant)for(const [k,v] of Object.entries(cover))check(v>0,"uncovered "+k);
  return {states:seen.size,transitions,denials,cover};
 }
 const positive=explore(),controls={};
 for(const [m,w] of [["lostDrop","durable registration"],["duplicateDrop","ready conservation"],["bypassClaim","exclusive callback entry"],["earlyRefund","credit conservation"],["reenter","nonreentrant request"],["staleCancel","exact epoch"]]){
  let got;try{explore(m)}catch(e){got=e.message}check(got===w,m+": "+got);controls[m]=got;
 }
 return {scope:"BOUNDED_ABANDONED_DISPATCH_AND_PHYSICAL_EXIT",bounds:{producers:N,credits:C,epochs:E},positive,controls};
}
console.log(JSON.stringify(verify(),null,2));
