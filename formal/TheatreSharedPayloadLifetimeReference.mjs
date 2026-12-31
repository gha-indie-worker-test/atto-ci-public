// Shared immutable payload: reserve one backing cost, charge each recipient logically.
// Abstract bounded reference; no allocator overhead, native refcount, memory ordering or actual guest proof.
function verify(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const limits={physical:3,logical:3,slots:2,epochs:2};
 const bit=(m,i)=>(m&(1<<i))!==0, pop=m=>Number(bit(m,0))+Number(bit(m,1));
 const key=JSON.stringify, clone=s=>JSON.parse(JSON.stringify(s));
 const actions=[{kind:"close"}];
 for(let slot=0;slot<2;slot++){
  for(let mask=1;mask<=3;mask++)for(let size=1;size<=2;size++)actions.push({kind:"reserve",slot,mask,size});
  for(let epoch=1;epoch<=3;epoch++){
   for(const kind of ["commit","cancel","allocationFailure"])actions.push({kind,slot,epoch});
   for(let i=0;i<2;i++)for(const kind of ["claim","finish","discard"])actions.push({kind,slot,epoch,i});
  }
 }
 function walk(mutant=""){
  const initial={closed:false,physical:0,logical:[0,0],slots:[0,1].map(()=>({epoch:0,size:0,allocated:false,reserved:0,ready:0,active:0}))};
  const states=[initial],seen=new Set([key(initial)]);let transitions=0,denials=0;
  const coverage={allocationRollback:0,sharedActive:0,lastRelease:0,activeAfterClose:0,staleReceipt:0,physicalDenial:0,logicalDenial:0};
  function step(s,a){
   const t=clone(s),p=t.slots[a.slot??0],old=s.slots[a.slot??0],live=p.reserved|p.ready|p.active;
   let accepted=false;
   function release(mask){
    for(let i=0;i<2;i++)if(bit(mask,i))t.logical[i]-=p.size;
    if(!(p.reserved|p.ready|p.active)){
     if(mutant!=="leakLast")t.physical-=p.size;
     p.size=0;p.allocated=false;
    }else if(mutant==="earlyFree")t.physical-=p.size;
   }
   if(a.kind==="close"){if(!s.closed){t.closed=true;accepted=true}}
   else if(a.kind==="reserve"){
    const logicalOK=t.logical.every((n,i)=>!bit(a.mask,i)||n+a.size<=limits.logical);
    if(!s.closed&&!live&&p.epoch<limits.epochs&&logicalOK&&(t.physical+a.size<=limits.physical||mutant==="ignorePhysical")){
     p.epoch++;p.size=a.size;p.reserved=a.mask;p.allocated=false;
     t.physical+=mutant==="chargeCopies"?a.size*pop(a.mask):a.size;
     for(let i=0;i<2;i++)if(bit(a.mask,i))t.logical[i]+=a.size;
     accepted=true;
    }else if(!s.closed&&!live&&p.epoch<limits.epochs){
     if(logicalOK&&t.physical+a.size>limits.physical)coverage.physicalDenial++;
     if(!logicalOK)coverage.logicalDenial++;
    }
   }else if(a.epoch===p.epoch||(mutant==="stale"&&a.epoch<p.epoch)){
    if(a.kind==="commit"&&p.reserved&&!s.closed){p.ready=p.reserved;p.reserved=0;p.allocated=true;accepted=true}
    if((a.kind==="cancel"||a.kind==="allocationFailure")&&p.reserved){
     const m=p.reserved;p.reserved=0;release(m);accepted=true;
     if(a.kind==="allocationFailure")coverage.allocationRollback++;
    }
    if(a.kind==="claim"&&!s.closed&&bit(p.ready,a.i)){p.ready&=~(1<<a.i);p.active|=1<<a.i;accepted=true;if(pop(p.active)===2)coverage.sharedActive++}
    if(a.kind==="finish"&&bit(p.active,a.i)){p.active&=~(1<<a.i);release(1<<a.i);accepted=true;if(s.closed)coverage.activeAfterClose++}
    if(a.kind==="discard"&&s.closed&&bit(p.ready,a.i)){p.ready&=~(1<<a.i);release(1<<a.i);accepted=true}
   }else if(a.epoch<old.epoch&&live)coverage.staleReceipt++;
   if(!accepted)assert(key(s)===key(t),"denial atomicity");
   if(accepted&&a.epoch!==undefined)assert(a.epoch===old.epoch,"exact epoch");
   if(accepted&&a.kind==="claim")assert(t.physical===s.physical&&key(t.logical)===key(s.logical),"claim retains charge");
   if(accepted&&live&&!(p.reserved|p.ready|p.active))coverage.lastRelease++;
   return {t,accepted};
  }
  for(let k=0;k<states.length;k++)for(const a of actions){
   const s=states[k],{t,accepted}=step(s,a);transitions++;if(!accepted)denials++;
   let physical=0;const logical=[0,0];
   for(const p of t.slots){
    const live=p.reserved|p.ready|p.active;
    assert(!(p.reserved&p.ready)&&!(p.reserved&p.active)&&!(p.ready&p.active),"exclusive references");
    assert(!p.reserved||(!p.ready&&!p.active&&!p.allocated),"unpublished reservation");
    assert(!live||p.size>0,"live payload size");
    assert(p.allocated===Boolean(p.ready|p.active),"physical lifetime");
    assert(live||p.size===0,"retired payload state");
    if(live)physical+=p.size;
    for(let i=0;i<2;i++)if(bit(live,i))logical[i]+=p.size;
   }
   assert(t.physical===physical,"physical conservation");
   assert(t.physical<=limits.physical&&t.physical>=0,"physical capacity");
   assert(key(t.logical)===key(logical),"logical conservation");
   assert(t.logical.every(n=>n>=0&&n<=limits.logical),"logical capacity");
   const id=key(t);if(!seen.has(id)){seen.add(id);states.push(t);assert(states.length<100000,"state budget")}
  }
  if(!mutant)for(const [name,n] of Object.entries(coverage))assert(n>0,"uncovered "+name);
  return {states:states.length,transitions,denials,coverage};
 }
 const positive=walk(),controls={};
 for(const [m,want] of [["leakLast","physical conservation"],["earlyFree","physical conservation"],["ignorePhysical","physical capacity"],["chargeCopies","physical conservation"],["stale","exact epoch"]]){
  let got;try{walk(m)}catch(e){got=e.message}assert(got===want,`${m}: ${got} != ${want}`);controls[m]=got;
 }
 return {scope:"SHARED_PAYLOAD_RESERVATION_AND_ACTIVE_REFERENCE_ONLY",limits,positive,controls};
}
console.log(JSON.stringify(verify(), null, 2));
