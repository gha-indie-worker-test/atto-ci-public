import test from 'node:test';
import assert from 'node:assert/strict';
import {checkpoint,schedule} from '../scripts/deterministic-actor-model.mjs';

const scenario={
  actors:[{id:'worker',handlers:{inc:[{op:'sleep',after:2},{op:'add',key:'count'}]}}],
  tasks:['left','right'].map(id=>({id,steps:[
    {op:'send',to:'worker',tag:'inc'},
    {op:'timer_send',after:3,to:'worker',tag:'inc'},
    {op:'sleep',after:4}
  ]})),
  shared:{count:0}
};

test('every cut retains the random cursor, pending work and complete trace',()=>{
  for(let seed=0;seed<32;seed++){
    const direct=schedule(scenario,{seed});
    assert.equal(direct.status,'completed');
    assert.equal(direct.final_state.shared.count,4);
    for(let k=0;k<=direct.events.length;k++){
      const image=checkpoint(scenario,k,{seed});
      assert.deepEqual(image.resume(),direct);
    }
  }
});

test('fork, inspect, mutate a result and restore without cross-branch state',()=>{
  const image=checkpoint(scenario,1,{predicate:s=>s.mailbox.length===1});
  const direct=schedule(scenario);
  const other=direct.events[1].enabled.find(c=>c!==direct.events[1].choice);
  assert.ok(other);
  const branch=image.resume([other]);
  assert.equal(branch.events[1].choice,other);
  assert.deepEqual(schedule(scenario,{replay:branch}),branch);
  branch.events[0].enabled.length=0;
  branch.final_state.shared.count=999;
  image.inspect().mailbox.length=0;
  assert.deepEqual(image.resume(),direct);
  assert.throws(()=>image.resume(['step:missing']),/not enabled/);
});

test('a checkpoint cannot replenish step budget or accept missing work',()=>{
  assert.throws(()=>checkpoint(scenario,1,{predicate:()=>false}),/unreached/);
  assert.throws(()=>checkpoint(scenario,100),/unreached/);
  const n=schedule(scenario).events.length;
  assert.throws(()=>checkpoint(scenario,n-2,{maxSteps:n-1}).resume(),/budget/);
  assert.throws(()=>checkpoint(scenario,n).resume(['step:left']),/unused/);
});

test('restart fences timers and releases ownership across restored cuts',()=>{
  const input = {
    actors:[{id:'a',handlers:{inc:[{op:'sleep',after:2},{op:'add',key:'count'}]}}],
    tasks:[
      {id:'work',steps:[{op:'timer_send',after:2,to:'a',tag:'inc'},{op:'send',to:'a',tag:'inc'}]},
      {id:'recovery',steps:[{op:'sleep',after:1},{op:'restart',target:'a'}]}
    ],
    shared:{count:0},owners:{resource:'a'}
  };
  for(let seed=0;seed<128;seed++){
    const direct=schedule(input,{seed});
    assert.equal(direct.status,'completed');
    assert.equal(direct.final_state.actors.a.generation,2);
    assert.equal(direct.final_state.owners.resource,undefined);
    assert.equal(direct.final_state.shared.count,0);
    assert.ok(direct.final_state.fenced>0);
    for(let k=0;k<=direct.events.length;k++){
      assert.deepEqual(checkpoint(input,k,{seed}).resume(),direct);
    }
  }
});

test('invalid replay inputs cannot silently start a new schedule',()=>{
  for(const replay of [false,0,'',null,undefined,NaN,[]]){
    assert.throws(()=>schedule(scenario,{replay}),/invalid replay input/);
  }
  const trace=schedule(scenario);
  assert.deepEqual(schedule(scenario,{replay:trace}),trace);
  assert.throws(()=>checkpoint(scenario,1,{replay:trace}),/seeded runs only/);
  assert.throws(()=>checkpoint(scenario,1,{prefix:['step:missing']}),/seeded runs only/);
});
