import test from 'node:test';
import assert from 'node:assert/strict';
import { MEMORY_METRICS } from '../src/actor-runtime-memory-observation.mjs';
import { createActorMemoryStream } from '../src/actor-runtime-memory-stream-v1.mjs';
const process = {processId:'p',processGeneration:'550e8400-e29b-41d4-a716-446655440000'};
const actor = {actorId:'a',actorGeneration:'1'};
const sample = (time, kind=0) => ({
  process:{process_id:kind===1?'other':process.processId,process_generation:kind===2?'550e8400-e29b-41d4-a716-446655440001':process.processGeneration},
  actor:{actor_id:kind===3?'other':actor.actorId,actor_generation:kind===4?'2':actor.actorGeneration},
  sampled_at_monotonic_ns:String(time),
  metrics:Object.fromEntries(MEMORY_METRICS.map(k=>[k,{state:'unsupported'}])),
  attribution:{disjoint:false,categories:kind===5?['bogus']:[]}
});
test('exhaustive three-sample histories: exact admission and failure atomicity',()=>{
  const events = Array.from({length:24},(_,i)=>[i%4,Math.floor(i/4)]);
  let histories=0, transitions=0;
  for(const a of events) for(const b of events) for(const c of events) {
    const stream=createActorMemoryStream(process,actor); let last=-1;
    for(const [time,kind] of [a,b,c]) {
      const before=stream.latest;
      if(kind===0&&time>last) {
        const accepted=stream.admit(sample(time,kind));
        assert.equal(accepted.sampledAtMonotonicNs,String(time));
        assert.equal(stream.latest,accepted);last=time;
      } else {
        assert.throws(()=>stream.admit(sample(time,kind)));
        assert.equal(stream.latest,before);
      }
      transitions++;
    }
    histories++;
  }
  assert.equal(histories,13824);assert.equal(transitions,41472);
  console.log('STREAM_HISTORY_PASS',histories,transitions);
});
test('u64 boundaries, exact ordering beyond 2^53, no wrap',()=>{
  const stream=createActorMemoryStream(process,actor);
  for(const t of ['0','9','10','9007199254740992','9007199254740993','18446744073709551615']) stream.admit(sample(t));
  const before=stream.latest;
  for(const t of ['18446744073709551616','9'.repeat(100000),'0','18446744073709551615','01','-1']) {
    assert.throws(()=>stream.admit(sample(t)));assert.equal(stream.latest,before);
  }
});
test('identity snapshot is immutable; restart requires a new consumer',()=>{
  const p={...process},a={...actor};const stream=createActorMemoryStream(p,a);
  p.processId='other';a.actorGeneration='2';
  stream.admit(sample(3));assert.throws(()=>stream.admit(sample(4,1)));assert.throws(()=>stream.admit(sample(4,4)));
  const next=createActorMemoryStream(process,{...actor,actorGeneration:'2'});
  assert.equal(next.admit(sample(0,4)).sampledAtMonotonicNs,'0');
  assert.equal(stream.latest.sampledAtMonotonicNs,'3');
  assert.ok(Object.isFrozen(stream.latest));assert.ok(Object.isFrozen(stream.latest.supportedMetrics));
});

test('nested admission through a live proxy is rejected and guard is released',()=>{
  const stream=createActorMemoryStream(process,actor);stream.admit(sample(1));
  const before=stream.latest;
  const proxy=new Proxy(sample(2),{ownKeys(){stream.admit(sample(3));return [];}});
  assert.throws(()=>stream.admit(proxy),/reentrant telemetry admission/);
  assert.equal(stream.latest,before);
  assert.equal(stream.admit(sample(2)).sampledAtMonotonicNs,'2');
});
