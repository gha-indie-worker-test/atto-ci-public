import assert from 'node:assert/strict';
// Finite host lifecycle reference; abstract work only, not an authorization broker.
// Two peer grants, each at most two pending units; generation at most two.
const initial = () => ({g:[0,1].map(()=>({epoch:0,phase:"absent",pending:0})),total:0});
const actions=[0,1].flatMap(i=>[{i,op:'open'}, {i,op:'close'}, {i,op:'destroy'}, ...[1,2].flatMap(epoch=>['admit','retire'].map(op=>({i,op,epoch}))) ]);
function step(s,{i,op,epoch},mutant='') {
  const n=structuredClone(s),g=n.g[i];
  switch(op){
    case 'open': if(g.phase!=="absent"||g.pending||g.epoch===2)return null; g.epoch++;g.phase="open";break;
    case 'close': if(g.phase!=="open")return null;g.phase="closed";if(mutant==='refund-close'){n.total-=g.pending;g.pending=0;}break;
    case 'destroy': if(g.phase!=="closed"||g.pending)return null;g.phase="absent";break;
    case 'admit': if(g.phase!=="open"||(epoch!==g.epoch&&mutant!=='stale')||g.pending===2||n.total===3)return null;g.pending++;n.total++;break;
    case 'retire': if(epoch!==g.epoch||!g.pending)return null;g.pending--;n.total--;break;
    default: throw Error('unknown transition');
  }return n;
}
function verify(s,a,n){
  assert(s.total>=0&&s.total<=3);assert.equal(s.total,s.g.reduce((v,g)=>v+g.pending,0));
  for(const g of s.g){assert(g.pending>=0&&g.pending<=2);assert(g.epoch>=0&&g.epoch<=2);if(g.phase!=="absent"||g.pending)assert(g.epoch>0);if(g.phase==="absent")assert.equal(g.pending,0);}
  if(!a||!n)return;
  const g=s.g[a.i],next=n.g[a.i];assert.deepEqual(n.g[1-a.i],s.g[1-a.i]);
  if(a.op==='close'){assert.equal(next.phase,"closed");assert.equal(next.pending,g.pending);assert.equal(n.total,s.total);}
  if(a.op==='admit'){assert.equal(g.phase,"open");assert.equal(a.epoch,g.epoch);assert.equal(next.pending,g.pending+1);}
  if(a.op==='retire'){assert.equal(a.epoch,g.epoch);assert.equal(next.pending,g.pending-1);}
  if(a.op==='destroy'){assert.equal(g.phase,"closed");assert.equal(g.pending,0);assert.equal(next.phase,"absent");}
  if(a.op==='open'){assert(g.phase==="absent"&&g.pending===0);assert.equal(next.epoch,g.epoch+1);}
}
function explore(mutant=''){
  const start=initial(),queue=[start],seen=new Set([JSON.stringify(start)]);let edges=0,accepted=0;
  for(const s of queue){verify(s);for(const a of actions){edges++;const n=step(s,a,mutant);if(!n)continue;accepted++;verify(s,a,n);verify(n);const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push(n);}}}
  return {states:seen.size,edges,accepted,rejected:edges-accepted};
}
console.log(JSON.stringify(explore()));
for(const m of ['refund-close','stale']){assert.throws(()=>explore(m),assert.AssertionError);console.log('detected mutant: '+m);}
