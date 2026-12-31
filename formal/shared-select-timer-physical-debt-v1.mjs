// MODEL_ONLY: two logical waits, two physical slots, three registration IDs, virtual clock 0..2.
// Claimed callback is separately retired; stale advisory tokens have no live authority.
// Not an implementation, weak memory, time-provider or fairness/liveness proof.
function verifySharedTimerQueueV1(){
 const initial={time:0,issued:0,closed:false,waits:[{g:0,kind:0,d:0},{g:0,kind:0,d:0}],slots:[null,null]};
 const actions=['tick','begin0','begin1','retire0','retire1','arm0','arm1','cancel1','cancel2','cancel3','claim','notify','drain','close'];
 const isDebt=e=>e&&e.phase>0;
 const clone=s=>JSON.parse(JSON.stringify(s));
 function next(s,a,m){
  const n=clone(s),i=Number(a.slice(-1));
  if(a==='tick'&&s.time<2)n.time++;
  if(a.startsWith('begin')&&!s.closed&&s.waits[i].kind===0&&s.waits[i].g<2&&s.time<2)n.waits[i]={g:s.waits[i].g+1,kind:1,d:s.time+1};
  if(a.startsWith('retire')&&s.waits[i].kind!==0)n.waits[i].kind=0;
  if(a.startsWith('arm')&&!s.closed&&s.waits[i].kind===1&&s.issued<3){
   const w=s.waits[i],slot=s.slots.indexOf(null),dup=s.slots.some(e=>e&&e.w===i&&e.g===w.g);
   if(slot>=0&&(!dup||m==='duplicate-arm'))n.slots[slot]={id:++n.issued,w:i,g:w.g,d:w.d,phase:0};
  }
  if(a.startsWith('cancel')){
   const slot=s.slots.findIndex(e=>e&&(e.id===i||m==='wrong-cancel')&&(e.phase===0||m==='cancel-claimed'));
   if(slot>=0)n.slots[slot]=null;
  }
  if(a==='claim'&&!s.closed&&!s.slots.some(isDebt)){
   const eligible=s.slots.filter(e=>e&&e.phase===0&&(e.d<=s.time||m==='early-claim')).sort((a,b)=>a.d-b.d||a.id-b.id);
   const e=m==='wrong-order'?eligible.at(-1):eligible[0];
   if(e)n.slots[s.slots.indexOf(e)].phase=1;
  }
  if(a==='notify'){
   const j=s.slots.findIndex(e=>e?.phase===1);
   if(j>=0){const e=s.slots[j],w=s.waits[e.w];
    if(w.kind===1&&(w.g===e.g||m==='stale-notify')&&s.time>=e.d)n.waits[e.w].kind=2;
    if(m==='release-before-drain')n.slots[j]=null;else n.slots[j].phase=2;
   }
  }
  if(a==='drain'){const j=s.slots.findIndex(e=>e?.phase===2);if(j>=0)n.slots[j]=null;}
  if(a==='close'&&!s.closed){n.closed=true;for(let j=0;j<2;j++)if(n.slots[j]&&(n.slots[j].phase===0||m==='close-claimed'))n.slots[j]=null;}
  return n;
 }
 function check(s,n,a){
  const must=(ok,why)=>{if(!ok)throw Error(why);};
  const live=n.slots.filter(Boolean);
  must(live.length<=2&&live.filter(isDebt).length<=1,'bounded physical capacity');
  must(new Set(live.map(e=>e.id)).size===live.length,'duplicate identity');
  must(new Set(live.map(e=>e.w+':'+e.g)).size===live.length,'duplicate token registration');
  for(let j=0;j<2;j++){
   const e=s.slots[j],f=n.slots[j];
   if(isDebt(e)&&!(a==='drain'&&e.phase===2))must(f?.id===e.id,'claimed callback lost before physical drain');
   if(e?.phase===0&&f?.phase===1){
    const due=s.slots.filter(x=>x&&x.phase===0&&x.d<=s.time).sort((a,b)=>a.d-b.d||a.id-b.id);
    must(a==='claim'&&due[0]?.id===e.id,'claim before deadline or out of order');
   }
   if(a.startsWith('cancel')&&e&&!f)must(e.phase===0&&e.id===Number(a.slice(-1)),'cancel wrong identity');
  }
  if(a==='notify'){
   const e=s.slots.find(x=>x?.phase===1);
   for(let i=0;i<2;i++){
    const w=s.waits[i],expected=e&&e.w===i&&w.kind===1&&w.g===e.g&&s.time>=e.d?2:w.kind;
    must(n.waits[i].kind===expected,'stale or early notification changes live wait');
   }
  }else if(!a.startsWith('begin')&&!a.startsWith('retire'))must(JSON.stringify(n.waits)===JSON.stringify(s.waits),'non-notification changed wait');
  if(n.closed)must(live.every(isDebt),'closed service retains unclaimed timer');
 }
 function explore(m='none'){
  const key=JSON.stringify,seen=new Set([key(initial)]),q=[{s:initial,path:[]}];let edges=0,late=0,closedDebt=0,drains=0,claims=0;
  for(let k=0;k<q.length;k++){
   if(q.length>250000)throw Error('state budget exceeded');
   const {s,path}=q[k];
   for(const a of actions){const n=next(s,a,m);edges++;
    try{check(s,n,a);}catch(e){return {failure:e.message,path:[...path,a]};}
    if(a==='notify'){const e=s.slots.find(e=>e?.phase===1);if(e&&s.waits[e.w].g!==e.g)late++;}
    if(a==='close'&&!s.closed&&s.slots.some(isDebt))closedDebt++;
    if(a==='drain'&&s.slots.some(e=>e?.phase===2))drains++;
    if(a==='claim'&&!s.slots.some(isDebt)&&n.slots.some(isDebt))claims++;
    const k=key(n);if(!seen.has(k)){seen.add(k);q.push({s:n,path:[...path,a]});}
   }
  }
  return {states:seen.size,edges,late,closedDebt,drains,claims};
 }
 const baseline=explore();
 if(baseline.failure||!baseline.late||!baseline.closedDebt||!baseline.drains||!baseline.claims)throw Error(JSON.stringify(baseline));
 const mutations={};
 for(const m of ['duplicate-arm','wrong-cancel','cancel-claimed','early-claim','wrong-order','stale-notify','release-before-drain','close-claimed']){
  const result=explore(m);if(!result.failure)throw Error('undetected mutant: '+m);mutations[m]=result;
 }
 return {baseline,mutations};
}
console.log(JSON.stringify(verifySharedTimerQueueV1(),null,2));
