// Bounded reference model, not compiler or scheduler refinement.
// Monotonic logical ticks, one resource guard, two nested deadline scopes.
// A deadline wins ties in this model only; the normative tie rule is pending.
import assert from 'node:assert/strict';
const min = Math.min;
function explore(mutant = '') {
  const initial = { now:0, outer:0, inner:0, due:0, phase:'start',
    pending:false, resumed:0, acquired:0, closed:0, terminal:null };
  const key = s => JSON.stringify(s);
  const queue = [[initial,[]]], seen = new Set([key(initial)]);
  const witnesses = new Set();
  let edges=0;
  for (let i=0;i<queue.length;i++) {
    const [s,trace]=queue[i], next=[];
    const emit=(event,patch)=>next.push([event,{...s,...patch}]);
    const bound = s.inner ? (mutant==='max-deadline' ? Math.max(s.outer,s.inner) : min(s.outer,s.inner)) : s.outer;
    if(s.phase==='start') {
      for(const outer of [1,2,3]) emit('enter:'+outer,{outer,acquired:1,phase:'outer'});
    }
    if(s.phase==='outer') {
      for(const duration of [1,2,3]) emit('nested:'+duration,{inner:s.now+duration,phase:'inner'});
    }
    if(s.phase==='inner') {
      for(const delay of [0,1,2,5]) emit('sleep:'+delay,{due:s.now+delay,pending:true,phase:'waiting'});
    }
    if(['outer','inner','waiting','ready'].includes(s.phase)) {
      if(s.now<5) emit('tick',{now:s.now+1});
      if(s.now>=bound) emit('timeout',{terminal:'timeout',pending:false,phase:'cleanup'});
      else if(s.phase==='waiting' && s.now>=s.due)
        emit('ready',{pending:false,phase:'ready'});
      if(s.phase==='ready' && s.now<bound) emit('resume',{resumed:1,phase:'cleanup',terminal:'ok'});
      emit('cancel',{terminal:'cancel',pending:mutant==='leak-timer'?s.pending:false,phase:'cleanup'});
    }
    if(s.phase==='cleanup') {
      if(mutant==='late-resume' && s.terminal!=='ok') emit('late-resume',{resumed:1});
      emit('close',{closed:s.closed+1,phase:'done'});
    }
    if(s.phase==='done' && mutant==='double-close') emit('close-again',{closed:s.closed+1});
    if(s.phase==='done') witnesses.add(s.terminal);
    if(s.phase==='waiting' && s.due>bound) witnesses.add('longer-sleep');
    if(s.phase==='waiting' && s.due===bound) witnesses.add('tie');
    for(const [event,t] of next) {
      edges++;
      const path=[...trace,event];
      const actualBound=t.inner?min(t.outer,t.inner):t.outer;
      let violation=null;
      if(t.closed>t.acquired) violation='double-close';
      else if(t.terminal && t.pending) violation='leak-timer';
      else if(t.terminal && t.terminal!=='ok' && t.resumed) violation='late-resume';
      else if(t.resumed && event==='resume' && t.now>=actualBound) violation='max-deadline';
      else if(event==='ready' && t.now<t.due) violation='early-ready';
      if(violation) return {violation,path};
      assert.ok(t.now>=s.now);
      assert.ok(t.resumed<=1);
      if(t.phase==='done') assert.equal(t.closed,t.acquired);
      if(s.terminal) assert.equal(t.terminal,s.terminal);
      if(!seen.has(key(t))) {seen.add(key(t));queue.push([t,path]);}
    }
  }
  for(const w of ['ok','timeout','cancel','longer-sleep','tie']) assert.ok(witnesses.has(w),w);
  return {states:seen.size,edges,witnesses:[...witnesses].sort()};
}
const base=explore();
assert.equal(base.violation,undefined);
console.log('SCOPED_TIMEOUT_MODEL_PASS',JSON.stringify(base));
for(const m of ['max-deadline','leak-timer','late-resume','double-close']) {
  const r=explore(m);assert.equal(r.violation,m);console.log('MUTANT_REJECTED',m,r.path.join(' -> '));
}
