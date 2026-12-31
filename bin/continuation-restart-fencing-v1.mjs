// Serialized reference only; not a scheduler, compiler, or allocator proof.
function verifyRestartFencing(){
 const assert=(b,m)=>{if(!b)throw Error(m)};
 const key=JSON.stringify;
 const init={epoch:1,serial:0,life:'open',phase:'free',pin:false};
 const events=[{op:'admit'},{op:'stop'},{op:'retire'},{op:'restart'}];
 for(const op of ['dispatch','park','wake','pin','unpin','finish','cleanup'])
  for(let domain=0;domain<2;domain++)for(let epoch=1;epoch<=2;epoch++)for(let serial=1;serial<=2;serial++)
   events.push({op,domain,epoch,serial});
 function exact(s,e){return e.domain===0&&e.epoch===s.epoch&&e.serial===s.serial&&s.phase!=='free';}
 function step(s,e,mut='none'){
  const n={...s};
  if(e.op==='admit'&&s.life==='open'&&s.phase==='free'&&s.serial<2){n.serial++;n.phase='ready';}
  if(e.op==='stop'&&s.life==='open'){n.life='closing';if(['ready','parked'].includes(s.phase))n.phase='drain';}
  if(e.op==='retire'&&s.life==='closing'&&(s.phase==='free'||mut==='early-retire'))n.life='retired';
  if(e.op==='restart'&&s.life==='retired'&&s.epoch<2){n.epoch++;n.serial=0;n.life='open';}
  const match=exact(s,e)||(mut==='ignore-epoch'&&e.domain===0&&e.serial===s.serial&&s.phase!=='free')||(mut==='ignore-domain'&&e.epoch===s.epoch&&e.serial===s.serial&&s.phase!=='free')||(mut==='ignore-serial'&&e.domain===0&&e.epoch===s.epoch&&s.phase!=='free');
  if(match){
   if(e.op==='dispatch'&&s.life==='open'&&s.phase==='ready')n.phase='running';
   if(e.op==='park'&&s.phase==='running')n.phase=s.life==='open'?'parked':'drain';
   if(e.op==='wake'&&s.life==='open'&&s.phase==='parked'&&!s.pin)n.phase='ready';
   if(e.op==='pin'&&s.life==='open'&&s.phase==='running'&&!s.pin)n.pin=true;
   if(e.op==='unpin'&&s.pin)n.pin=false;
   if(e.op==='finish'&&s.phase==='running')n.phase='drain';
   if(e.op==='cleanup'&&s.phase==='drain'&&(!s.pin||mut==='drop-pin')){n.phase='free';n.pin=false;}
  }
  return n;
 }
 function check(s,e,n){
  assert(n.epoch>=1&&n.epoch<=2&&n.serial>=0&&n.serial<=2,'bounded identities');
  assert(n.phase!=='free'||!n.pin,'free with pin');
  assert(n.life!=='retired'||n.phase==='free','premature retirement');
  if(e.domain!==undefined&&!exact(s,e))assert(key(s)===key(n),'foreign or stale ticket changed state');
  if(n.epoch!==s.epoch)assert(e.op==='restart'&&s.life==='retired'&&s.phase==='free'&&!s.pin&&n.epoch===s.epoch+1&&n.serial===0,'invalid restart');
  else assert(n.serial>=s.serial,'serial reuse');
  if(s.life!=='open'&&n.epoch===s.epoch)assert(n.life!=='open'&&!(n.phase==='ready'||n.phase==='parked'),'closed admission');
  if(s.pin&&!n.pin)assert(e.op==='unpin'&&exact(s,e),'lost external pin');
  if(s.phase!=='free'&&n.phase==='free')assert(e.op==='cleanup'&&s.phase==='drain'&&!s.pin&&exact(s,e),'premature cleanup');
 }
 function explore(mut='none'){
  const q=[init],seen=new Set([key(init)]);let edges=0,denials=0,restarts=0,pinnedClosing=0;
  for(let i=0;i<q.length;i++){
   const s=q[i];if(s.life==='closing'&&s.pin)pinnedClosing++;
   for(const e of events){
    const n=step(s,e,mut);edges++;
    try{check(s,e,n)}catch(err){return {states:seen.size,edges,failure:String(err)}}
    if(e.domain!==undefined&&!exact(s,e))denials++;
    if(n.epoch>s.epoch)restarts++;
    const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n)}
   }
  }
  return {states:seen.size,edges,denials,restarts,pinnedClosing,failure:null};
 }
 const result=explore();assert(!result.failure&&result.restarts&&result.pinnedClosing,'reference failure or vacuity');
 const mutations={};for(const m of ['ignore-epoch','ignore-domain','ignore-serial','early-retire','drop-pin']){mutations[m]=explore(m);assert(mutations[m].failure,'surviving mutant '+m);}
 return {subject:'bounded actor restart and suspension pin reference',epochs:2,serials_per_epoch:2,domains:2,reference:result,mutations,backend_refinement:'NOT_PROVEN',assumption:'serialized transitions; one pin per slot; ticket identity authenticated by caller; no fairness proof'};
}
console.log(JSON.stringify(verifyRestartFencing()));
