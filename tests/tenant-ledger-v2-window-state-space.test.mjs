import test from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../src/tenant-ledger-v2.mjs';

// Independent finite accounting oracle: two tenants, one live ticket each,
// two resource dimensions, three CPU budget windows. Replay every discovered
// state against the actual serialized Ledger; this is not a concurrency proof.
const initial = () => ({epoch:0, tenants:[{open:true, spent:0, slot:null},{open:true, spent:0, slot:null}]});
const actions = [0,1].flatMap(i => ['reserve','commit','cancel','close','settle0','settle1','unretired'].map(op=>({i,op}))).concat([{op:'roll',expected:0},{op:'roll',expected:1}]);
const totals = s => ({cpu:s.tenants.reduce((n,t)=>n+t.spent+(t.slot?1:0),0),memory:s.tenants.filter(t=>t.slot).length});
function oracle(s,{i,op,expected}) {
  const next=structuredClone(s);
  if(op==='roll') {
    if(expected!==s.epoch || s.epoch>=2)return null;
    next.epoch++; for(const t of next.tenants)t.spent=0; return next;
  }
  const t=next.tenants[i];
  switch(op) {
    case 'reserve': if(!t.open || t.slot || totals(s).cpu>=2 || totals(s).memory>=2) return null; t.slot='reserved'; break;
    case 'commit': if(!t.open || t.slot!=='reserved') return null; t.slot='committed'; break;
    case 'cancel': if(!t.slot || t.slot==='cancelling') return null; t.slot='cancelling'; break;
    case 'close': if(!t.open) return null; t.open=false; if(t.slot)t.slot='cancelling'; break;
    case 'settle0': case 'settle1': if(!t.slot || t.slot==='reserved') return null; t.slot=null; t.spent+=Number(op==='settle1'); break;
    default:return null;
  }
  return next;
}
function setup() {
  const l=new Ledger({cpu:2,memory:2}); const tenants=[l.create({cpu:2,memory:2}),l.create({cpu:2,memory:2})], tickets=[null,null];
  return {l,tenants,tickets};
}
function apply({l,tenants,tickets},{i,op,expected},s) {
  if(op==='roll')return l.advanceCpuWindow(expected);
  const t=tenants[i], x=tickets[i];
  switch(op) {
    case 'reserve': if(s.tenants[i].slot)return false; {const y=l.reserve(t,{cpu:1,memory:1});if(y)tickets[i]=y;return !!y;}
    case 'commit':return l.commit(t,x);
    case 'cancel':return l.cancel(t,x);
    case 'close':return l.close(t);
    default:return l.settle(t,x,{retired:op!=='unretired',consumedCpu:Number(op==='settle1')});
  }
}
function check({l,tenants},s) {
  assert.equal(l.cpuEpoch(),s.epoch);
  const host=l.hostUsage(); assert.equal(host.cpu,totals(s).cpu);assert.equal(host.memory,totals(s).memory);
  for(let i=0;i<2;i++){const u=l.usage(tenants[i]);assert.equal(u.cpu,s.tenants[i].spent+Number(!!s.tenants[i].slot));assert.equal(u.memory,Number(!!s.tenants[i].slot));}
}
test('finite state exploration: oracle agreement, rollover and conservation',()=>{
  const start=initial(), seen=new Set([JSON.stringify(start)]), queue=[{s:start,path:[]}]; let edges=0,accepted=0;
  for(let j=0;j<queue.length;j++){
    const {s,path}=queue[j];
    for(const a of actions){
      const runtime=setup();let cur=initial();
      for(const p of path){assert.equal(apply(runtime,p,cur),true);cur=oracle(cur,p);}
      const n=oracle(s,a);assert.equal(apply(runtime,a,s),!!n,JSON.stringify({s,a}));check(runtime,n??s);edges++;
      if(n){accepted++;const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);queue.push({s:n,path:[...path,a]});}}
    }
  }
  assert.equal(edges,seen.size*actions.length);assert(seen.size>50);assert(accepted>100);
  console.log(JSON.stringify({states:seen.size,edges,accepted,rejected:edges-accepted}));
});
