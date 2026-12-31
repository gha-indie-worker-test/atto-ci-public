import assert from 'node:assert/strict';
// Exhaustive finite abstraction. Atomic transitions are assumed, not proved.
// Tickets never wrap; each slot may be reused twice.
const limits=[2,3], charges=[[1,0],[1,2],[1,2],[1,0]];
function explore(mutant='none'){
 const n=charges.length, queue=[{g:Array(n).fill(0),live:Array(n).fill(false),used:[0,0]}],seen=new Set();
 const coverage={countDenied:0,bytesDenied:0,stale:0,duplicate:0};let edges=0;
 while(queue.length){
  const s=queue.pop(),key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
  for(let k=0;k<2;k++){
   assert.equal(s.used[k],charges.reduce((sum,q,i)=>sum+(s.live[i]?q[k]:0),0));
   assert(s.used[k]>=0&&s.used[k]<=limits[k]);
  }
  for(let i=0;i<n;i++){
   const q=charges[i], fits=q.map((v,k)=>v<=limits[k]-s.used[k]);
   if(!s.live[i]&&s.g[i]<2){
    const t=structuredClone(s);
    if(!fits[0]&&fits[1])coverage.countDenied++;
    if(fits[0]&&!fits[1])coverage.bytesDenied++;
    if(fits.every(Boolean)||mutant==='ignore-count'&&fits[1]||mutant==='ignore-bytes'&&fits[0]){
     t.g[i]++;t.live[i]=true;t.used=t.used.map((v,k)=>v+q[k]);
    }else if(mutant==='partial-charge'&&fits[0])t.used[0]+=q[0];
    edges++;queue.push(t);
   }
   for(let ticket=1;ticket<=s.g[i];ticket++){
    const t=structuredClone(s);
    if(ticket!==s.g[i])coverage.stale++;
    if(ticket===s.g[i]&&!s.live[i])coverage.duplicate++;
    if((s.live[i]||mutant==='duplicate-refund')&&(ticket===s.g[i]||mutant==='stale-refund')){
     t.live[i]=false;t.used=t.used.map((v,k)=>v-q[k]);
     if(ticket!==s.g[i])assert.fail('stale ticket settled current reservation');
    }
    edges++;queue.push(t);
   }
  }
 }
 for(const v of Object.values(coverage))assert(v>0,'missing coverage');
 return {states:seen.size,edges,coverage};
}
console.log(JSON.stringify(explore()));
for(const m of ['ignore-count','ignore-bytes','partial-charge','duplicate-refund','stale-refund'])assert.throws(()=>explore(m),assert.AssertionError);
console.log('5 mutation controls rejected');
