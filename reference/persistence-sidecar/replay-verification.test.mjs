import test from 'node:test';
import assert from 'node:assert/strict';
import {replayAndDigest,verifyAnchor} from './replay-verification.mjs';
const b=n=>Buffer.from(String(n));
const ev=(version,n,opId='a')=>({version,schemaVersion:1,opId,payload:b(n)});
const base={scope:['t','a','main'],initial:b(0),reduce:(s,e)=>b(Number(s)+Number(e)),schemaVersion:1};
const run=(events,extra={})=>replayAndDigest({...base,events,version:events.length,...extra});
test('ordered replay, prefix checkpoint and stable chain',()=>{
  const events=[ev(1,3),ev(2,5),ev(3,-2,'b')];const a=run(events,{checkpoint:{version:2,payload:b(8)}});
  assert.equal(a.state.toString(),'6');assert.deepEqual(a,run(events));assert.equal(a.head.length,64);assert.notEqual(a.head,run(events,{scope:['t','other','main']}).head);
});
test('valid-looking wrong checkpoint and changed event order fail',()=>{
  const events=[ev(1,3),ev(2,5)];assert.throws(()=>run(events,{checkpoint:{version:2,payload:b(7)}}),/CHECKPOINT_REPLAY_MISMATCH/);
  assert.throws(()=>run([events[1],events[0]]),/INVALID_REPLAY_EVENT/);assert.notEqual(run(events).head,run([ev(1,5),ev(2,3)]).head);
});
test('missing rows, schema mismatch and oversized payload fail closed',()=>{
  assert.throws(()=>run([ev(1,2)],{version:2}),/JOURNAL_GAP/);assert.throws(()=>run([{...ev(1,2),schemaVersion:2}]),/INVALID_REPLAY_EVENT/);
  assert.throws(()=>run([{...ev(1,2),payload:Buffer.alloc(1048577)}]),/INVALID_REPLAY_EVENT/);
});
test('reducer cannot mutate source bytes and must return bounded synchronous bytes',()=>{
  const events=[ev(1,2)];assert.equal(run(events,{reduce:(s,e)=>{e.fill(0);return b(9)}}).state.toString(),'9');assert.equal(events[0].payload.toString(),'2');
  assert.throws(()=>run(events,{reduce:async()=>b(0)}),/INVALID_REDUCER_RESULT/);
});
test('external exact-version anchor rejects rollback, alternate history and scope',()=>{
  const events=[ev(1,3),ev(2,5)];const anchor=run(events);assert.equal(verifyAnchor(run(events),anchor),true);
  for(const other of [run(events.slice(0,1)),run([ev(1,4),ev(2,4)]),run(events,{scope:['other','a','main']})])assert.throws(()=>verifyAnchor(other,anchor),/ANCHOR_MISMATCH/);
});
