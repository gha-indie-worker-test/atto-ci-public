import assert from 'node:assert/strict';
// Host-only finite reference: four isolated domain lanes, nonwrapping epochs 0..2.
// CONTROL is lane 3. Credits are CPU execution permits, not memory authority.
const N=4, CONTROL=3, MAX_EPOCH=2;
const idle=()=>({phase:0,epoch:0});
const key=s=>JSON.stringify(s);
const live=s=>s.lanes.filter(l=>l.phase!==0).length;
const initial=()=>({used:0,pending:false,lanes:Array.from({length:N},idle)});
function transition(s,a,cap,mutant=''){
  const n=structuredClone(s);
  if(a.op==='pending'){n.pending=a.value;return n;}
  const l=n.lanes[a.lane];
  if(a.op==='acquire'){
    if(l.phase!==0||l.epoch===MAX_EPOCH||s.used>=cap)return s;
    if(mutant!=='ignore_control'&&a.lane!==CONTROL&&s.pending&&s.used===cap-1)return s;
    l.phase=1;l.epoch++;n.used++;
  }else{
    if(l.phase===0||(mutant!=='stale_receipt'&&a.epoch!==l.epoch)||a.owner!==a.lane)return s;
    if(a.op==='cancel'){
      if(l.phase===2)return s;
      l.phase=2;
      if(mutant==='early_release')n.used--;
    }else if(a.op==='finish'){
      if(!a.quiescent&&mutant!=='unquiesced')return s;
      l.phase=0;n.used--;
    }else throw Error('bad action');
  }
  return n;
}
function* actions(){
  for(const value of [false,true])yield {op:'pending',value};
  for(let lane=0;lane<N;lane++){
    yield {op:'acquire',lane};
    for(let epoch=0;epoch<=MAX_EPOCH;epoch++){
      for(const owner of [lane,(lane+1)%N]){
        yield {op:'cancel',lane,epoch,owner};
        for(const quiescent of [false,true])yield {op:'finish',lane,epoch,owner,quiescent};
      }
    }
  }
}
const ops=[...actions()];
function verify(s,a,n,cap){
  assert.equal(n.used,live(n),'physical credit conservation');
  assert(n.used>=0&&n.used<=cap,'capacity');
  if(a.op==='pending'){
    assert.deepEqual(n.lanes,s.lanes);assert.equal(n.used,s.used);return;
  }
  const l=s.lanes[a.lane], next=n.lanes[a.lane];
  const authentic=a.epoch===l.epoch&&a.owner===a.lane;
  let allowed;
  if(a.op==='acquire')allowed=l.phase===0&&l.epoch<MAX_EPOCH&&s.used<cap&&!(a.lane!==CONTROL&&s.pending&&s.used===cap-1);
  else if(a.op==='cancel')allowed=l.phase===1&&authentic;
  else allowed=l.phase!==0&&authentic&&a.quiescent;
  if(!allowed){assert.deepEqual(n,s,'denied action changed state');return;}
  for(let i=0;i<N;i++)if(i!==a.lane)assert.deepEqual(n.lanes[i],s.lanes[i],'cross-lane mutation');
  assert.equal(n.pending,s.pending);
  if(a.op==='acquire'){assert.deepEqual(next,{phase:1,epoch:l.epoch+1});assert.equal(n.used,s.used+1);}
  else if(a.op==='cancel'){assert.deepEqual(next,{phase:2,epoch:l.epoch});assert.equal(n.used,s.used);}
  else {assert.deepEqual(next,{phase:0,epoch:l.epoch});assert.equal(n.used,s.used-1);}
}
const totals={states:0,edges:0,denied:0,mutants:{}};
const mutants=['early_release','stale_receipt','unquiesced','ignore_control'];
for(let cap=1;cap<=N;cap++){
  const start=initial(), queue=[start], seen=new Set([key(start)]);
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    for(const a of ops){
      const n=transition(s,a,cap);verify(s,a,n,cap);totals.edges++;
      if(n===s)totals.denied++;
      const k=key(n);if(!seen.has(k)){seen.add(k);queue.push(n);}
      for(const m of mutants)if(!(m in totals.mutants)){
        try{verify(s,a,transition(s,a,cap,m),cap);}catch(e){totals.mutants[m]={cap,action:a,witness:e.message.split('\n')[0]};}
      }
    }
  }
  totals.states+=seen.size;
}
assert.equal(Object.keys(totals.mutants).length,mutants.length);
console.log(JSON.stringify(totals));
