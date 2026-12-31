// Exhaustive finite model: two distinct physical credits, pending ticket,
// logical STOP, independent execution release. Host fence, not a scheduler proof.
import assert from 'node:assert/strict';
const init={pending:true,held:0,closed:false,retired:false};
function explore(mutant='none'){
 const key=s=>JSON.stringify(s), queue=[[init,[]]],seen=new Set([key(init)]);
 let edges=0,both=false,stoppedHeld=false,retired=false;
 for(let i=0;i<queue.length;i++){
  const [s,trace]=queue[i],next=[];
  const emit=(event,patch)=>next.push([event,{...s,...patch}]);
  if(!s.closed&&s.pending)emit('claim',{pending:false,held:s.held|1});
  if((!s.closed||mutant==='post-stop-retain')&&!(s.held&2)&&!s.retired)
   emit('retain',{held:s.held|2});
  if(!s.closed)emit('stop',{closed:true,pending:false,held:mutant==='forge-release'?0:s.held});
  for(const bit of [1,2])if(s.held&bit)emit('release'+bit,{held:s.held&~bit});
  if(s.closed&&!s.retired&&(s.held===0||mutant==='early-retire'))emit('retire',{retired:true});
  if(s.held===3)both=true;
  if(s.closed&&s.held)stoppedHeld=true;
  if(s.retired)retired=true;
  for(const [event,t] of next){
   edges++;const path=[...trace,event];
   if(s.closed&&(t.held&~s.held))return {violation:'post-stop-retain',path};
   if(event==='stop'&&t.held!==s.held)return {violation:'forge-release',path};
   if(t.retired&&t.held)return {violation:'early-retire',path};
   assert.ok(!(t.closed&&t.pending));
   assert.ok(Number(t.pending)+Number(!!(t.held&1))+Number(!!(t.held&2))<=2);
   if(!seen.has(key(t))){seen.add(key(t));queue.push([t,path]);}
  }
 }
 assert.ok(both&&stoppedHeld&&retired);
 return {states:seen.size,edges};
}
const base=explore();assert.equal(base.violation,undefined);
console.log('PHYSICAL_STOP_MODEL_PASS',JSON.stringify(base));
for(const m of ['post-stop-retain','forge-release','early-retire']){
 const r=explore(m);assert.equal(r.violation,m);console.log('PHYSICAL_STOP_MUTANT_REJECTED',m,r.path.join(' -> '));
}
