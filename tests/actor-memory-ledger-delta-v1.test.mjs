import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {checkedLedgerDelta} from '../src/actor-memory-ledger-delta-v1.mjs';
import {MEMORY_METRICS} from '../src/actor-runtime-memory-observation.mjs';
import {createActorMemoryStream} from '../src/actor-runtime-memory-stream-v1.mjs';
const max=9223372036854775807n, umax=18446744073709551615n;
test('checked deltas across numeric boundaries and invalid pairs',async()=>{
  const values=[0n,1n,2n,3n,9007199254740991n,9007199254740992n,9007199254740993n,max-1n,max,max+1n,umax];
  const input=[],expected=[];let accepted=0;
  const wasm=process.env.ATTO_DELTA_WASM ? (await WebAssembly.instantiate(readFileSync(process.env.ATTO_DELTA_WASM))).instance.exports:null;
  for(const a of values)for(const f of values)for(const b of values)for(const g of values){
    const valid=f<=a && g<=b && a<=max && b<=max && b>=a && g>=f;
    // Oracle uses the balance difference, not subtraction of gross deltas.
    const row=valid?`1 ${b-a} ${g-f} ${(b-g)-(a-f)}`:`0 ${umax} ${umax} ${-max-1n}`;
    if(valid){const d=checkedLedgerDelta(...[a,f,b,g].map(String));assert.equal(`1 ${d.allocated} ${d.freed} ${d.net}`,row);assert.ok(Object.isFrozen(d));accepted++;}
    else assert.throws(()=>checkedLedgerDelta(...[a,f,b,g].map(String)),RangeError);
    if(wasm){const ok=wasm.delta(a,f,b,g);assert.equal(`${ok} ${BigInt.asUintN(64,wasm.allocated())} ${BigInt.asUintN(64,wasm.freed())} ${wasm.net()}`,row);}
    input.push(`${a} ${f} ${b} ${g}`);expected.push(row);
  }
  if(process.env.ATTO_DELTA_NATIVE){const r=spawnSync(process.env.ATTO_DELTA_NATIVE,[],{input:input.join('\n')+'\n',encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024});assert.ifError(r.error);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');assert.deepEqual(r.stdout.trimEnd().split('\n'),expected);}
  assert.equal(input.length,14641);console.log('DELTA_PASS',input.length,'accepted',accepted,'native',!!process.env.ATTO_DELTA_NATIVE,'wasm',!!wasm);
  for(const bad of ['-1','00','1\n','+1','1e1','9'.repeat(100000),0,null]) assert.throws(()=>checkedLedgerDelta(bad,'0','0','0'),RangeError);
});
test('stream deltas span unsupported samples but do not publish on rejection',()=>{
  const p={processId:'p',processGeneration:'550e8400-e29b-41d4-a716-446655440000'},a={actorId:'a',actorGeneration:'1'};
  function sample(t,pair){const metrics=Object.fromEntries(MEMORY_METRICS.map(k=>[k,{state:'unsupported'}]));if(pair){metrics.allocated_total_bytes={state:'supported',value:pair[0]};metrics.freed_total_bytes={state:'supported',value:pair[1]};}return {process:{process_id:'p',process_generation:p.processGeneration},actor:{actor_id:'a',actor_generation:'1'},sampled_at_monotonic_ns:t,metrics,attribution:{disjoint:false,categories:[]}};}
  const s=createActorMemoryStream(p,a,{stableAllocationLedger:true});s.admit(sample('1',['10','2']));assert.equal(s.latestLedgerDelta,null);s.admit(sample('2',null));assert.equal(s.latestLedgerDelta,null);s.admit(sample('3',['11','8']));assert.deepEqual(s.latestLedgerDelta,{allocated:'1',freed:'6',net:'-5',fromMonotonicNs:'1',toMonotonicNs:'3'});const before=s.latestLedgerDelta;assert.ok(Object.isFrozen(before));assert.throws(()=>s.admit(sample('4',['9','8'])));assert.equal(s.latestLedgerDelta,before);s.admit(sample('4',null));assert.equal(s.latestLedgerDelta,null);s.admit(sample('5',['11','8']));assert.deepEqual(s.latestLedgerDelta,{allocated:'0',freed:'0',net:'0',fromMonotonicNs:'3',toMonotonicNs:'5'});
  const plain=createActorMemoryStream(p,a);plain.admit(sample('1',['10','2']));plain.admit(sample('2',['11','8']));assert.equal(plain.latestLedgerDelta,null);
});
