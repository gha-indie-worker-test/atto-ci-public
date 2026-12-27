import test from 'node:test';
import assert from 'node:assert/strict';

// Non-authoritative reference for a planner over one already-admitted head per actor.
// Input order is oldest eligible head first; caller establishes actual age and authority.
// No device submission, production capability, or guarantee of temporal fairness.
const fields=['tenant','isolation','kernel','abi','layout','numeric','device','queue','providerGeneration'];
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const same=(a,b)=>fields.every(f=>a[f]===b[f]);
function recommend(heads,{maxTurns,maxBytes}) {
  if (!Array.isArray(heads)||heads.length>4096||!natural(maxTurns)||maxTurns<1||maxTurns>4096||!natural(maxBytes)) throw new RangeError('INVALID_BUDGET');
  const seen=new Set();
  for(const h of heads) {
    if (!h||!natural(h.actor)||!natural(h.generation)||!natural(h.sequence)||h.sequence<1||seen.has(h.actor)) throw new Error('INVALID_MAILBOX_HEADS');
    seen.add(h.actor);
  }
  const chosen=[]; let used=0;
  for(const h of heads) {
    if (h.eligible!==true||!natural(h.bytes)||h.bytes===0||h.bytes>maxBytes) continue;
    if (!fields.every(f=>typeof h[f]==='string'&&h[f].length>0&&h[f].length<=128)) continue;
    if(chosen.length&&!same(chosen[0],h)) continue;
    if(chosen.length===maxTurns||h.bytes>maxBytes-used) break;
    chosen.push(h); used+=h.bytes;
  }
  return {kind:'CANDIDATE_ONLY',used,turns:chosen.map(({actor,generation,sequence})=>({actor,generation,sequence}))};
}
const head=(actor,extra={})=>({actor,generation:1,sequence:1,eligible:true,bytes:8,tenant:'t',isolation:'private',kernel:'k1',abi:'a',layout:'soa',numeric:'strict',device:'d',queue:'q',providerGeneration:'1',...extra});

test('each independent compatibility dimension prevents grouping',()=>{
  for(const f of fields) {
    const result=recommend([head(0),head(1,{[f]:'other'}),head(2)],{maxTurns:4,maxBytes:32});
    assert.deepEqual(result.turns.map(x=>x.actor),[0,2],f);
  }
});
test('oldest eligible compatible head cannot be bypassed to fit a newer one',()=>{
  const r=recommend([head(0),head(1,{bytes:16}),head(2,{bytes:4})],{maxTurns:3,maxBytes:20});
  assert.deepEqual(r,{kind:'CANDIDATE_ONLY',used:8,turns:[{actor:0,generation:1,sequence:1}]});
});
test('unknown footprint, unsupported effects and missing key are not eligible',()=>{
  const r=recommend([head(0,{bytes:null}),head(1,{eligible:false}),head(2,{kernel:''}),head(3,{bytes:33}),head(4)],{maxTurns:4,maxBytes:32});
  assert.deepEqual(r.turns.map(x=>x.actor),[4]);
});
test('duplicate actor heads and invalid integer budget reject the entire candidate',()=>{
  assert.throws(()=>recommend([head(0),head(0,{generation:2})],{maxTurns:2,maxBytes:16}),/INVALID_MAILBOX_HEADS/);
  for(const maxBytes of [-1,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>recommend([],{maxTurns:1,maxBytes}),/INVALID_BUDGET/);
});
test('safe-integer boundary cannot overflow byte capacity',()=>{
  const r=recommend([head(0,{bytes:Number.MAX_SAFE_INTEGER-1}),head(1,{bytes:2})],{maxTurns:2,maxBytes:Number.MAX_SAFE_INTEGER});
  assert.equal(r.used,Number.MAX_SAFE_INTEGER-1); assert.equal(r.turns.length,1);
});
test('1024 heads, count and byte budgets retain a deterministic bounded prefix',()=>{
  const heads=Array.from({length:1024},(_,i)=>head(i,{generation:2,sequence:7,bytes:17}));
  const r=recommend(heads,{maxTurns:64,maxBytes:1000});
  assert.equal(r.turns.length,58); assert.equal(r.used,986);
  assert.deepEqual(r.turns,heads.slice(0,58).map(({actor,generation,sequence})=>({actor,generation,sequence})));
});
