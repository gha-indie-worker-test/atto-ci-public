// Abstract Atto reservation ticket safety: bounded generation counters, stale
// completion callbacks and closure. Ghost owner IDs identify logical admissions;
// production implementations need not store them. Atomic transitions assumed.
// No implementation refinement, fairness, callback delivery or GC proof.
import assert from 'node:assert/strict';
function explore(capacity, maxGeneration, budget, mutation='none') {
  const init={closed:false,next:0,slots:Array.from({length:capacity},()=>({gen:0,owner:-1,phase:'free'})),history:[]};
  const queue=[{s:init,parent:-1,edge:'initial'}], seen=new Set([JSON.stringify(init)]);
  let edges=0, staleChecks=0, exhausted=0, terminal=0;
  function result(i, violation){const trace=[];for(let j=i;j>=0;j=queue[j].parent)trace.push(queue[j].edge);return {capacity,maxGeneration,budget,mutation,states:queue.length,edges,staleChecks,exhausted,terminal,violation,trace:trace.reverse()};}
  for(let i=0;i<queue.length;i++){
    const {s}=queue[i];
    const active=s.slots.filter(x=>x.owner>=0);
    if(new Set(active.map(x=>x.owner)).size!==active.length)return result(i,'duplicate owner');
    if(active.some(x=>!['pending','buffered'].includes(x.phase)))return result(i,'owner in non-live phase');
    if(s.slots.some(x=>x.gen<0||x.gen>maxGeneration))return result(i,'generation outside domain');
    if(s.slots.some(x=>x.owner<0&&x.phase!=='free'))return result(i,'nonempty phase without owner');
    for(let k=0;k<capacity;k++){
      const x=s.slots[k];
      if(x.owner>=0&&s.history.some(t=>t.slot===k&&t.gen===x.gen&&t.owner!==x.owner))return result(i,'reused ticket aliases retired owner');
    }
    if(s.slots.some(x=>x.owner<0&&x.gen===maxGeneration))exhausted++;
    if(s.closed&&active.length===0)terminal++;
    function emit(edge, fn){const t=structuredClone(s);fn(t);edges++;let key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);queue.push({s:t,parent:i,edge});}}
    if(!s.closed)emit('close admission',t=>{t.closed=true;});
    if(s.closed&&active.length===0&&mutation==='reset-on-reopen')emit('reopen resets generation',t=>{t.closed=false;for(const x of t.slots)x.gen=0;});
    for(let k=0;k<capacity;k++){
      const x=s.slots[k];
      if(!s.closed&&s.next<budget&&x.owner<0&&(x.gen<maxGeneration||mutation==='wrap-generation')){
        emit(`reserve slot ${k} generation ${x.gen===maxGeneration?1:x.gen+1} owner ${s.next}`,t=>{const z=t.slots[k];z.gen=z.gen===maxGeneration?1:z.gen+1;z.owner=t.next++;z.phase='pending';});
      }
      if(x.phase==='pending'&&!s.closed)emit(`buffer owner ${x.owner}`,t=>{t.slots[k].phase='buffered';});
      if(x.owner>=0)emit(`settle owner ${x.owner} generation ${x.gen}`,t=>{const z=t.slots[k];t.history.push({slot:k,gen:z.gen,owner:z.owner});t.history.sort((a,b)=>a.owner-b.owner);z.owner=-1;z.phase='free';});
    }
    for(const ticket of s.history){
      const current=s.slots[ticket.slot];
      if(current.owner<0)continue;
      staleChecks++;
      const matches=mutation==='slot-only'||current.gen===ticket.gen;
      if(matches&&current.owner!==ticket.owner)return result(i,`stale callback owner ${ticket.owner} may settle current owner ${current.owner}`);
      // A stale mismatch is a no-op; count the checked transition but do not enqueue.
      edges++;
    }
  }
  return {capacity,maxGeneration,budget,mutation,states:queue.length,edges,staleChecks,exhausted,terminal,violation:null};
}
const baselines=[[1,2,4],[1,3,5],[2,2,5],[2,3,6]].map(args=>explore(...args));
for(const r of baselines){assert.equal(r.violation,null);assert.ok(r.staleChecks>0);assert.ok(r.exhausted>0);assert.ok(r.terminal>0);}
const mutations=['wrap-generation','slot-only','reset-on-reopen'].map(m=>explore(1,2,4,m));
for(const r of mutations)assert.ok(r.violation,`undetected ${r.mutation}`);
console.log(JSON.stringify({scope:'finite generation counter, bounded admissions, stale callbacks; atomic model only',baselines,mutations},null,2));
