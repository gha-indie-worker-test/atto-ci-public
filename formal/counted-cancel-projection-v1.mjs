// Finite-state abstraction: one tracked task, at most two winning
// projections. Cancellation can settle its result before physical exit.
// No claim about implementation refinement or unbounded scheduler liveness.
import assert from 'node:assert/strict';
const initial={phase:'ready',cancelled:false,result:'pending',done:false,commits:0,exits:0,peer:1};
const key=s=>JSON.stringify(s);
function transitions(s,mutant){
  const out=[];
  const emit=(event,patch)=>out.push([event,{...s,...patch}]);
  if(s.phase==='ready'&&(!s.cancelled||mutant==='late-entry')&&!s.done&&s.commits<2)
    emit('commit',{phase:'projecting',commits:s.commits+1,peer:mutant==='consume-peer'?0:s.peer});
  if(s.result==='pending')
    emit('cancel',{cancelled:true,result:'cancelled',phase:s.phase==='ready'?'retired':s.phase});
  if(s.phase==='projecting'){
    const end=s.cancelled||s.commits===2;
    emit('projection-exit',{phase:end?'retired':'ready',exits:s.exits+1,
      result:s.cancelled?'cancelled':end?'success':'pending'});
    if(!s.cancelled)emit('projection-fail',{phase:'retired',exits:s.exits+1,result:'failed'});
  }
  if(!s.done&&s.result!=='pending'&&(s.phase==='retired'||mutant==='early-done'))
    emit('publish-done',{done:true});
  // A stale producer wake must not acquire another turn after cancellation.
  if(mutant==='late-entry'&&s.cancelled&&s.phase==='retired'&&!s.done&&s.commits<2)
    emit('stale-wake',{phase:'projecting',commits:s.commits+1});
  return out;
}
function explore(mutant='none'){
  const queue=[[initial,[]]],seen=new Set([key(initial)]);let edges=0;
  let during=false,doneAfter=false,success=false,failed=false;
  for(let i=0;i<queue.length;i++){
    const [s,trace]=queue[i];
    if(s.done&&(s.phase!=='retired'||s.exits!==s.commits))return {violation:'early-done',trace};
    if(s.peer!==1)return {violation:'consume-peer',trace};
    if(s.cancelled&&s.result!=='cancelled')return {violation:'cancel-replaced',trace};
    if(s.phase==='projecting'&&s.cancelled)during=true;
    if(s.done&&s.cancelled&&s.commits>0)doneAfter=true;
    if(s.done&&s.result==='success')success=true;
    if(s.done&&s.result==='failed')failed=true;
    for(const [event,t] of transitions(s,mutant)){
      edges++;
      const next=[...trace,event];
      if(s.cancelled&&t.commits!==s.commits)return {violation:'late-entry',trace:next};
      if(s.done&&key(s)!==key(t))return {violation:'post-done',trace:next};
      if(!seen.has(key(t))){seen.add(key(t));queue.push([t,next]);}
    }
  }
  assert.ok(during&&doneAfter&&success&&failed,'nonvacuity');
  return {states:seen.size,edges};
}
const base=explore();assert.equal(base.violation,undefined);
console.log('COUNTED_CANCEL_MODEL_PASS',JSON.stringify(base));
for(const mutant of ['early-done','late-entry','consume-peer']){
  const result=explore(mutant);
  assert.equal(result.violation,mutant);
  console.log('COUNTED_CANCEL_MUTANT_REJECTED',mutant,result.trace.join(' -> '));
}
