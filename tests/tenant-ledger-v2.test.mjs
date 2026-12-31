import test from 'node:test';
import assert from 'node:assert/strict';
import {Ledger,dimensions} from '../src/tenant-ledger-v2.mjs';
const full=n=>Object.fromEntries(dimensions.map(k=>[k,n]));
const setup=()=>{const l=new Ledger(full(5));return [l,l.create(full(4)),l.create(full(4))];};
const retire=(l,t,r,cpu=0)=>{assert(l.cancel(t,r));assert(l.settle(t,r,{retired:true,consumedCpu:cpu}));};
for(const key of dimensions) test(`atomic rejection for exhausted ${key}`,()=>{
 const [l,a,b]=setup(); const x=l.reserve(a,{[key]:4}); assert(x);
 const before=l.hostUsage(); assert.equal(l.reserve(b,{...full(1),[key]:2}),null);
 assert.deepEqual(l.hostUsage(),before); assert.deepEqual(l.usage(b),full(0));
 assert.equal(l.reserve(a,{...full(1),[key]:1}),null); assert.deepEqual(l.hostUsage(),before);
 retire(l,a,x); assert(l.reserve(b,full(2)));
});
test('cancel and close retain charges until retirement; peer remains active',()=>{
 const [l,a,b]=setup();const x=l.reserve(a,full(4)); assert(l.commit(a,x));assert(l.close(a));
 assert.equal(l.reserve(a,full(1)),null); assert(!l.destroy(a));assert(!l.settle(a,x,{retired:false,consumedCpu:0}));
 assert.deepEqual(l.hostUsage(),full(4));assert(l.reserve(b,full(1)));assert(l.settle(a,x,{retired:true,consumedCpu:3}));
 assert(!l.settle(a,x,{retired:true,consumedCpu:3}));assert(l.destroy(a)); assert.equal(l.hostUsage().cpu,4);assert.equal(l.hostUsage().memory,1);
});
test('stale and foreign tickets cannot commit or settle',()=>{
 const [l,a,b]=setup();const x=l.reserve(a,full(1));assert(!l.commit(b,x));assert(!l.cancel(b,x));assert(!l.commit(a,{}));
 assert(!l.settle(a,x,{retired:true,consumedCpu:0})); retire(l,a,x);const y=l.reserve(a,full(1));assert.notEqual(x,y);
 assert(!l.cancel(a,x)); assert(!l.settle(a,x,{retired:true,consumedCpu:0}));assert(l.commit(a,y));
});
test('bounded records, repeat allocation, and consumed CPU retained',()=>{
 const l=new Ledger(full(10),{maxTenants:1,maxTickets:1});const a=l.create(full(10));assert.equal(l.create(full(1)),null);
 for(let i=0;i<10;i++){const x=l.reserve(a,{cpu:1,memory:1});assert(x);assert.equal(l.reserve(a,{memory:1}),null);retire(l,a,x,1);}
 assert.equal(l.reserve(a,{cpu:1}),null); assert(l.close(a));assert(l.destroy(a));const b=l.create(full(10));assert.equal(l.reserve(b,{cpu:1}),null);assert(l.reserve(b,{memory:1}));
});
test('invalid requests are neutral',()=>{
 const [l,a]=setup(); for(const v of [{memory:-1},{cpu:Infinity},{timers:0.5},{handles:2**53},{unknown:1},{get cpu(){throw Error('must not invoke');}}]) assert.throws(()=>l.reserve(a,v),/invalid/);
 assert.equal(l.reserve(a,{}),null);assert.deepEqual(l.hostUsage(),full(0));
});
test('invalid CPU settlement and duplicate commit do not mutate balances',()=>{
 const [l,a]=setup();const x=l.reserve(a,{cpu:2,memory:2});assert(l.commit(a,x));assert(!l.commit(a,x));const before=l.hostUsage();
 for(const n of [-1,3,NaN,1.5])assert(!l.settle(a,x,{retired:true,consumedCpu:n}));assert.deepEqual(l.hostUsage(),before);
 assert(l.settle(a,x,{retired:true,consumedCpu:1}));assert.equal(l.hostUsage().cpu,1);assert.equal(l.hostUsage().memory,0);
});
