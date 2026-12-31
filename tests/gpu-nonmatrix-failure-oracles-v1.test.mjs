import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuActorPopulationReference } from '../src/gpu-actor-population-reference-v0.mjs';

// Host-only, no physical device or compiler execution.
test('failure of one turn preserves FIFO and unrelated actor progress', () => {
  const p = new GpuActorPopulationReference({actorCount:2, mailboxCapacity:2});
  p.send(0,9); p.send(0,7); p.send(1,4);
  assert.throws(()=>p.send(0,1),/MAILBOX_FULL/);
  const jobs=p.dispatch(2);
  assert.deepEqual(jobs.map(j=>j.sequence),[1,1]);
  assert.deepEqual(p.dispatch(2),[]);
  assert.equal(p.complete(jobs[0],{deviceSuccess:false}).error,'KERNEL_FAILED');
  assert.equal(p.complete(jobs[1]).committed,true);
  const [next]=p.dispatch(2);
  assert.equal(next.actorId,0); assert.equal(next.sequence,2);
  assert.equal(p.complete(next).committed,true);
  assert.throws(()=>p.complete(next),/STALE_OR_FORGED_TICKET/);
  assert.deepEqual(p.snapshot().actors.map(a=>a.value),[7,4]);
});

test('device cohort loss fences every outstanding job and signals each supervisor once', () => {
  const p = new GpuActorPopulationReference({actorCount:3});
  for(let i=0;i<3;i++) p.send(i,1);
  const jobs=p.dispatch(2);
  assert.equal(p.loseDevice(),true); assert.equal(p.loseDevice(),false);
  assert.throws(()=>p.send(2,1),/DEVICE_LOST/);
  assert.throws(()=>p.dispatch(),/DEVICE_LOST/);
  for(const job of jobs) {
    assert.throws(()=>p.complete(job,{fenceObserved:false}),/DEVICE_NOT_QUIESCENT/);
    assert.equal(p.complete(job).error,'DEVICE_LOST');
  }
  const s=p.snapshot();
  assert.ok(s.actors.every(a=>a.closed&&!a.active&&a.value===0&&a.pending===0));
  assert.deepEqual(s.notifications.map(n=>n.actorId),[0,1,2]);
  assert.ok(s.notifications.every(n=>n.type==='SUPERVISOR_CONTROL_DEVICE_LOST'));
  assert.throws(()=>p.restart(0),/DEVICE_LOST/);
});
