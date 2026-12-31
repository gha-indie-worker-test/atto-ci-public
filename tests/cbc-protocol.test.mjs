import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyEffects,verifyDisposition,openSession} from '../verification/cbc-protocol.mjs';
const path=(...ops)=>ops.map((op,i)=>({op,next:i===ops.length-1?[]:[i+1]}));
const check=(...ops)=>verifyDisposition(path(...ops),[]);
test('ownership, borrowing, settlement and all explicit exits',()=>{
  for(const exit of ['return','cancel','error','panic']) {
    for(const terminal of ['commit','move','rollback']) {
      check('borrow','release',terminal,exit);
      assert.throws(()=>check('borrow',terminal,exit),{code:'E_TYPESTATE'});
      for(const reuse of ['read','move','commit','rollback','borrow','send'])
        assert.throws(()=>check(terminal,reuse,exit),{code:'E_TYPESTATE'});
    }
    assert.throws(()=>check('read',exit),{code:'E_LINEAR_EXIT'});
    assert.throws(()=>check('send','timeout',exit),{code:'E_LINEAR_EXIT'});
    check('send','timeout','recover','ack',exit);
    check('send','reject','rollback',exit);
    assert.throws(()=>check('send','ack','ack',exit),{code:'E_TYPESTATE'});
  }
});
test('branch join keeps both states and terminates on a loop',()=>{
  const g=path('branch','commit','return');
  g[0].next=[1,2];
  assert.throws(()=>verifyDisposition(g,[]),{code:'E_LINEAR_EXIT'});
  g[0].next=[0,1];
  assert.equal(verifyDisposition(g,[]),3);
});
test('transitive contracts across recursion and exceptional successors',()=>{
  const all=['suspend','throw','panic','cancel'];
  const f=[{id:'a',direct:[],calls:['b'],ceiling:all},
           {id:'b',direct:all,calls:['a'],ceiling:all}];
  const g=[{op:'call',callee:'a',next:[1,2,2,2]},
    {op:'commit',next:[3]},{op:'rollback',next:[4]},
    {op:'return',next:[]},{op:'error',next:[]}];
  verifyDisposition(g,f);
  assert.throws(()=>verifyDisposition([{...g[0],critical:true},...g.slice(1)],f),{code:'E_PARKING'});
  g[0].next[2]=4;
  assert.throws(()=>verifyDisposition(g,f),{code:'E_LINEAR_EXIT'});
  g[0].next.pop();
  assert.throws(()=>verifyDisposition(g,f),{code:'E_MISSING_EDGE'});
  f[0].ceiling=['throw','panic','cancel'];
  assert.throws(()=>verifyEffects(f),{code:'E_EFFECT_CEILING'});
  f[0].calls=['foreign'];
  assert.throws(()=>verifyEffects(f),{code:'E_UNKNOWN_CALL'});
});
test('every 3-node directed graph and all suspend sources match independent reachability',()=>{
  for(let mask=0;mask<512;mask++) for(let sources=0;sources<8;sources++){
    const ids=['a','b','c'];
    const fs=ids.map((id,i)=>({id,direct:sources&(1<<i)?['suspend']:[],
      ceiling:['suspend'],calls:ids.filter((_,j)=>mask&(1<<(3*i+j)))}));
    const result=verifyEffects(fs);
    const reaches=(id,visited=[])=>!visited.includes(id) && (fs[ids.indexOf(id)].direct.length>0 ||
      fs[ids.indexOf(id)].calls.some(t=>reaches(t,[...visited,id])));
    for(const id of ids) assert.equal(result.get(id).has('suspend'),reaches(id));
  }
});
test('fenced Proxy completion checks every identity coordinate and consumes once',()=>{
  const m={actor:1n,incarnation:2n,operation:3n,epoch:4n,decision:'commit'};
  for(const decision of ['commit','abort']){
    const s=openSession(1n,2n,3n,4n);
    for(const field of Object.keys(m)) assert.equal(s.settle({...m,[field]:0n}),false);
    assert.equal(s.recover(4n),false);
    assert.equal(s.recover(1n<<64n),false);
    assert.equal(s.recover(5n),true);
    assert.equal(s.settle(m),false);
    assert.equal(s.settle({...m,epoch:5n,decision}),true);
    assert.equal(s.settle({...m,epoch:5n}),false);
    assert.equal(s.recover(6n),false);
  }
});
test('live loan excludes transitive suspension, including on a back edge',()=>{
  const f=[{id:'io',direct:['suspend'],ceiling:['suspend'],calls:[]}];
  const g=path('borrow','call','release','rollback','return');
  g[1].callee='io';
  assert.throws(()=>verifyDisposition(g,f),{code:'E_PARKING'});
  g[1].next=[0];
  f[0].direct=[];
  assert.throws(()=>verifyDisposition(g,f),{code:'E_TYPESTATE'});
});
test('all four terminal edges are checked independently',()=>{
  const fx=['throw','cancel','panic'];
  const f=[{id:'work',direct:fx,calls:[],ceiling:fx}];
  const g=[{op:'call',callee:'work',next:[1,2,3,4]},
    ...['commit','rollback','rollback','rollback'].map((op,i)=>({op,next:[i+5]})),
    ...['return','error','cancel','panic'].map(op=>({op,next:[]}))];
  verifyDisposition(g,f);
  for(let i=0;i<4;i++) {
    const bad=structuredClone(g);
    bad[0].next[i]=i+5;
    assert.throws(()=>verifyDisposition(bad,f),{code:'E_LINEAR_EXIT'});
  }
});
test('graph metadata and every edge are checked before state deduplication',()=>{
  for(const graph of [
    [{op:'branch',next:['0',1]},...path('commit','return').map((n,i)=>({...n,next:i?[]:[2]}))],
    [{op:'commit',next:[1],callee:'ghost'},{op:'return',next:[]}],
    [{op:'send',next:[1],critcal:true},{op:'ack',next:[2]},{op:'return',next:[]}],
    [...path('commit','return'),{op:'read',next:[99]}],
    [...path('commit','return'),{op:'unknown',next:[]}],
    [null]
  ]) assert.throws(()=>verifyDisposition(graph,[]),{code:'E_GRAPH'});
  assert.throws(()=>verifyEffects([{id:'a',calls:[],direct:[],ceiling:[],effects:['panic']}]),
    {code:'E_SIGNATURE'});
});
test('raise requires its own successor even when throw is covered',()=>{
  const fx=['throw','raise'];
  const f=[{id:'a',direct:[],ceiling:fx,calls:['b']},{id:'b',direct:fx,ceiling:fx,calls:[]}];
  const graph=[{op:'call',callee:'a',next:[1,2,3]},
    {op:'commit',next:[4]},{op:'rollback',next:[5]},{op:'rollback',next:[6]},
    {op:'return',next:[]},{op:'error',next:[]},{op:'raise',next:[]}];
  verifyDisposition(graph,f);
  graph[0].next[2]=6;
  assert.throws(()=>verifyDisposition(graph,f),{code:'E_LINEAR_EXIT'});
  graph[0].next.pop();
  assert.throws(()=>verifyDisposition(graph,f),{code:'E_MISSING_EDGE'});
});
