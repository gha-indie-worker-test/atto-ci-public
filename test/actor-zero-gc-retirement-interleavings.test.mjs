import test from 'node:test';
import assert from 'node:assert/strict';

// Finite abstract sequentially-consistent transition system, not runtime refinement.
// Two task roots, two generations, explicit physical I/O exit, and scoped loans.
function checkModel(mutant = "none") {
  // stage: 0 absent, 1 running, 2 waiting, 3 ready. phase: 0 live, 1 stopping, 2 reclaimed, 3 done.
  const start = {g:0,p:0,t:[0,0],loan:0,io:0};
  const key = s => JSON.stringify(s);
  const queue=[start], seen=new Set([key(start)]); let edges=0, stale=0, rejected=0;
  const bad = s => ((s.p>=2)&&(s.t.some(Boolean)||s.loan||s.io)) ||
    s.t.some((t,i)=>(s.loan&(1<<i))&&t!==1);
  for(let at=0;at<queue.length;at++){
    const s=queue[at];
    const emit=(name,change)=>{
      const q={...s,t:[...s.t]};
      change(q);edges++;
      if(bad(q))return {bad:name,states:seen.size,edges,stale,rejected};
      const k=key(q);if(!seen.has(k)){seen.add(k);queue.push(q);}
      return null;
    };
    let actions=[];
    if(s.p===0)actions.push(["STOP",q=>q.p=1]);
    if(s.p===1&&(mutant==="early-reclaim"||(!s.t.some(Boolean)&&!s.loan&&!s.io)))actions.push(["reclaim",q=>q.p=2]);
    if(s.p===2)actions.push(["DONE",q=>q.p=3]);
    if(s.p===3&&s.g===0)actions.push(["restart",q=>{q.g++;q.p=0;}]);
    for(let i=0;i<2;i++){
      const bit=1<<i, stage=s.t[i], loan=!!(s.loan&bit), io=!!(s.io&bit);
      if(s.p===0&&stage===0)actions.push(["admit",q=>q.t[i]=1]);
      if(s.p===0&&stage===1&&!loan)actions.push(["borrow",q=>q.loan|=bit]);
      if(loan)actions.push(["release-loan",q=>q.loan&=~bit]);
      if(s.p===0&&stage===1&&!io)actions.push(["pin-io",q=>q.io|=bit]);
      if(io)actions.push(["physical-io-exit",q=>q.io&=~bit]);
      if(s.p===0&&stage===1&&(!loan||mutant==="suspend-loan"))actions.push(["suspend",q=>q.t[i]=2]);
      if(s.p===0&&stage===2)actions.push(["callback-current",q=>q.t[i]=3]);
      if(s.p===0&&stage===3)actions.push(["carrier-resume",q=>q.t[i]=1]);
      if(stage!==0&&!loan&&(s.p===1||stage===1))actions.push(["retire-root",q=>q.t[i]=0]);
      for(let g=0;g<=1;g++){
        if(g===s.g)continue;
        stale++;
        // A stale generation cannot modify roots or pins; mutation makes a stale completion admit a root.
        if(mutant==="stale-callback"&&s.p>=2)actions.push(["callback-stale",q=>q.t[i]=3]);
        else rejected++;
      }
    }
    for(const [name,change] of actions){const result=emit(name,change);if(result)return result;}
  }
  return {bad:null,states:seen.size,edges,stale,rejected};
}

test('bounded actor retirement safety: all reachable interleavings', () => {
  const r = checkModel();
  assert.equal(r.bad, null);
  assert.ok(r.states > 100);
  assert.ok(r.stale > 0);
  assert.equal(r.stale, r.rejected);
  console.log('ZERO_GC_RETIREMENT_MODEL', JSON.stringify(r));
});
for (const mutant of ['early-reclaim','suspend-loan','stale-callback']) {
  test('negative control: '+mutant, () => assert.notEqual(checkModel(mutant).bad, null));
}
