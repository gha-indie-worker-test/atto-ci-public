// Finite closure environment reference model, NOT compiler execution evidence.
// Conservative borrowed-closure profile: no escape or suspend. Owned captures
// represent destruction obligations, not necessarily heap allocations.
// Exhaustive reachable-state exploration over 0..4 owned captures.
// Return allows re-invocation; raise/cancel/discard retire the environment.
import test from 'node:test';
import assert from 'node:assert/strict';

function verifyClosureModel(mutation = 'none') {
  const check=(condition,message)=>{if(!condition) throw new Error(message)};
  const events=['capture','seal','move','invoke','suspend','resume','return','raise','cancel','discard','fail_capture','end_scope'];
  const initial=(count,borrowed)=>({count,borrowed,phase:'building',acquired:0,live:0,dropped:[],owner:0,scope:true});
  function cleanup(s){
    const dropped=[...s.dropped];
    const order=Array.from({length:s.acquired},(_,i)=>i).filter(i=>s.live&(1<<i));
    if(mutation!=='forward_drop') order.reverse();
    for(const i of order){if(mutation==='skip_drop'&&i===0) continue;dropped.push(i);if(mutation==='double_drop'&&i===0)dropped.push(i)}
    return {...s,phase:'closed',live:0,owner:-1,dropped};
  }
  function step(s,e){
    const p=s.phase;
    if(e==='capture'&&p==='building'&&s.acquired<s.count)return {...s,acquired:s.acquired+1,live:s.live|(1<<s.acquired)};
    if(e==='seal'&&p==='building'&&s.acquired===s.count)return {...s,phase:'ready'};
    if(e==='move'&&p==='ready'&&s.owner===0&&(!s.borrowed||mutation==='borrow_escape'))return {...s,owner:1};
    if(e==='invoke'&&(p==='ready'||(p==='closed'&&mutation==='closed_invoke')))return {...s,phase:'running'};
    if(e==='suspend'&&p==='running'&&(!s.borrowed||mutation==='borrow_suspend'))return {...s,phase:'suspended'};
    if(e==='resume'&&p==='suspended')return {...s,phase:'running'};
    if(e==='return'&&p==='running')return {...s,phase:'ready'};
    if(e==='raise'&&p==='running')return cleanup(s);
    if(e==='cancel'&&['running','suspended'].includes(p))return cleanup(s);
    if(e==='discard'&&['ready','building'].includes(p))return cleanup(s);
    if(e==='fail_capture'&&p==='building'&&s.acquired<s.count)return cleanup(s);
    if(e==='end_scope'&&s.scope&&(!s.borrowed||p==='closed'||mutation==='early_scope'))return {...s,scope:false};
    return null;
  }
  function invariant(s){
    check(s.acquired>=0&&s.acquired<=s.count,'capture prefix bounds');
    const closed=s.phase==='closed';
    check(closed?s.owner===-1:[0,1].includes(s.owner),'unique owner');
    check(s.live===(closed?0:(1<<s.acquired)-1),'live capture prefix');
    const expected=closed?Array.from({length:s.acquired},(_,i)=>s.acquired-i-1):[];
    check(JSON.stringify(s.dropped)===JSON.stringify(expected),'exactly-once reverse-order destruction');
    if(s.borrowed&&!closed){
      check(s.scope,'borrow outlives scope');
      check(s.owner===0,'borrow escapes environment');
      check(s.phase!=='suspended','borrow crosses suspension');
    }
    if(['ready','running','suspended'].includes(s.phase))check(s.acquired===s.count,'partial closure published');
  }
  let states=0, transitions=0, rejected=0, terminal=0;
  for(let count=0;count<=4;count++)for(const borrowed of [false,true]){
    const first=initial(count,borrowed), queue=[first], seen=new Set([JSON.stringify(first)]);
    for(let q=0;q<queue.length;q++){
      const s=queue[q]; invariant(s);states++;if(s.phase==='closed')terminal++;
      for(const e of events){
        const n=step(s,e);
        if(n===null){rejected++;continue}
        transitions++;
        invariant(n);
        if(s.phase==='closed')check(e==='end_scope'&&n.phase==='closed','closed closure resurrected');
        if(e==='move')check(n.live===s.live&&n.acquired===s.acquired&&n.dropped.length===0,'move must preserve ownership obligations');
        const key=JSON.stringify(n);
        if(!seen.has(key)){seen.add(key);queue.push(n)}
      }
    }
  }
  return {states,transitions,rejected,terminal};
}

test('bounded closure lifecycle reference model', () => {
  assert.deepEqual(verifyClosureModel(), {"states":175,"transitions":390,"rejected":1710,"terminal":60});
});
test('independent mutation controls detect invalid closure lifecycle', () => {
  for (const mutation of ["forward_drop","skip_drop","double_drop","borrow_escape","borrow_suspend","early_scope","closed_invoke"]) {
    assert.throws(() => verifyClosureModel(mutation), Error, mutation);
  }
});
