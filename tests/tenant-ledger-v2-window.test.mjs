import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../src/tenant-ledger-v2.mjs';
test('rollover preserves all live reservations and non-CPU charges',()=>{
  const l=new Ledger({cpu:5,memory:5}),a=l.create({cpu:5,memory:5}),b=l.create({cpu:5,memory:5});
  const spent=l.reserve(a,{cpu:2}); assert(l.commit(a,spent));assert(l.settle(a,spent,{retired:true,consumedCpu:2}));
  const pending=l.reserve(b,{cpu:3,memory:4});assert(l.cancel(b,pending));
  assert.equal(l.reserve(a,{cpu:1}),null);assert(l.advanceCpuWindow(0));assert.equal(l.cpuEpoch(),1);
  assert.equal(l.hostUsage().cpu,3);assert.equal(l.hostUsage().memory,4);assert.equal(l.usage(a).cpu,0);assert.equal(l.usage(b).cpu,3);
  assert(!l.advanceCpuWindow(0));assert(!l.advanceCpuWindow(2));assert.equal(l.hostUsage().cpu,3);
  assert.equal(l.reserve(a,{cpu:3}),null);assert(l.reserve(a,{cpu:2}));
  assert(l.settle(b,pending,{retired:true,consumedCpu:2}));assert.equal(l.hostUsage().cpu,4);assert.equal(l.hostUsage().memory,0);
});
test('destroyed tenant spend resets only on the next accepted window',()=>{
  const l=new Ledger({cpu:1}),a=l.create({cpu:1});const x=l.reserve(a,{cpu:1});assert(l.commit(a,x));assert(l.settle(a,x,{retired:true,consumedCpu:1}));assert(l.close(a));assert(l.destroy(a));
  const b=l.create({cpu:1});assert.equal(l.reserve(b,{cpu:1}),null);assert(l.advanceCpuWindow(0));assert(l.reserve(b,{cpu:1}));
});
