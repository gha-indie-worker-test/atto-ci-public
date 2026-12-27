import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {MEMORY_METRICS} from '../src/actor-runtime-memory-observation.mjs';
import {createActorMemoryStream} from '../src/actor-runtime-memory-stream-v1.mjs';
const p={processId:'p',processGeneration:'550e8400-e29b-41d4-a716-446655440000'}, a={actorId:'a',actorGeneration:'1'};
const max=9223372036854775807n;
function sample(t, pair, valid=true) {
  const metrics=Object.fromEntries(MEMORY_METRICS.map(k=>[k,{state:'unsupported'}]));
  if(pair) for(const [k,v] of [['allocated_total_bytes',pair[0]],['freed_total_bytes',pair[1]]]) metrics[k]={state:'supported',value:String(v)};
  return {process:{process_id:valid?'p':'other',process_generation:p.processGeneration},actor:{actor_id:'a',actor_generation:'1'},sampled_at_monotonic_ns:String(t),metrics,attribution:{disjoint:false,categories:[]}};
}
const stream=()=>createActorMemoryStream(p,a,{stableAllocationLedger:true});
test('immutable values, unavailable gaps, and atomic denial',()=>{
  const s=stream(), input=sample(1,[max,max-1n]);const first=s.admit(input);
  assert.equal(first.metricValues.allocated_total_bytes,String(max));
  assert.equal(first.metricValues.native_attributed_bytes,null);
  input.metrics.allocated_total_bytes.value='0';assert.equal(first.metricValues.allocated_total_bytes,String(max));
  assert.ok(Object.isFrozen(first.metricValues));assert.ok(Object.isFrozen(s.ledgerHighWater));
  s.admit(sample(2,null));const before=s.latest,high=s.ledgerHighWater;
  for(const x of [sample(3,[max-1n,max-1n]),sample(3,[max,max-2n]),sample(3,[max,max],false),sample(2,[max,max])]) {
    assert.throws(()=>s.admit(x));assert.equal(s.latest,before);assert.equal(s.ledgerHighWater,high);
  }
  s.admit(sample(3,[max,max]));assert.equal(s.ledgerHighWater.freed,String(max));
  const plain=createActorMemoryStream(p,a);plain.admit(sample(1,[2,1]));plain.admit(sample(2,[1,0]));assert.equal(plain.ledgerHighWater,null);
  assert.throws(()=>createActorMemoryStream(p,a,{stableAllocationLedger:'true'}));
});
test('bounded histories against independent bigint oracle and native/Wasm probes',async()=>{
  const pairs=[null,[0n,0n],[1n,0n],[1n,1n],[2n,0n],[2n,1n],[2n,2n],[0n,1n],[max,max],[max+1n,0n]];
  const events=[];for(const t of [0n,1n,2n,9007199254740992n,9007199254740993n,18446744073709551614n,18446744073709551615n])for(const pair of pairs)for(const valid of [true,false])events.push([t,pair,valid]);
  let cases=0,accepted=0;const lines=[], expected=[];
  // Full two-event histories, plus a third event following every history to test retained high water across missing samples.
  for(const x of events)for(const y of events)for(const z of [[3n,null,true],[3n,[0n,0n],true],[18446744073709551615n,[max,max],true]]) {
    const s=stream();let tick=null,high=null;lines.push('reset 0 0 0 0');
    for(const [t,pair,valid] of [x,y,z]) {
      const before=s.latest,oldHigh=s.ledgerHighWater;
      const ok=valid&&(tick===null||t>tick)&&(!pair||(pair[1]<=pair[0]&&pair[0]<=max&&(!high||(pair[0]>=high[0]&&pair[1]>=high[1]))));
      if(ok){s.admit(sample(t,pair,valid));tick=t;if(pair)high=pair;accepted++;}
      else {assert.throws(()=>s.admit(sample(t,pair,valid)));assert.equal(s.latest,before);assert.equal(s.ledgerHighWater,oldHigh);}
      assert.equal(s.latest?.sampledAtMonotonicNs,tick===null?undefined:String(tick));
      assert.deepEqual(s.ledgerHighWater,high?{allocated:String(high[0]),freed:String(high[1])}:null);
      lines.push(`${t} ${valid?31:30} ${pair?1:0} ${pair?.[0]??0} ${pair?.[1]??0}`);
      expected.push(`${+ok} ${+(tick!==null)} ${tick??0} ${+!!high} ${high?.[0]??0} ${high?.[1]??0}`);cases++;
    }
  }
  if(process.env.ATTO_LEDGER_PROBE){const r=spawnSync(process.env.ATTO_LEDGER_PROBE,[],{input:lines.join('\n')+'\n',encoding:'utf8',timeout:60000,maxBuffer:32*1024*1024});assert.ifError(r.error);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');assert.deepEqual(r.stdout.trimEnd().split('\n'),expected);}
  if(process.env.ATTO_LEDGER_WASM){
    const {instance}=await WebAssembly.instantiate(readFileSync(process.env.ATTO_LEDGER_WASM));
    const w=instance.exports; const encoder=new TextEncoder(); let i=0;
    for(const line of lines){
      const [tick,flags,present,allocated,freed]=line.split(' ');
      if(tick==='reset'){w.ledger_reset();continue;}
      const digits=encoder.encode(tick);
      new Uint8Array(w.memory.buffer,w.ledger_input(),20).set(digits);
      const ok=w.ledger_admit(digits.length,+flags,+present,BigInt(allocated),BigInt(freed));
      const u=v=>BigInt.asUintN(64,v);
      assert.equal(`${ok} ${w.ledger_initialized()} ${u(w.ledger_tick())} ${w.ledger_known()} ${u(w.ledger_allocated())} ${u(w.ledger_freed())}`,expected[i++]);
    }
    assert.equal(i,cases);
  }
  if(process.env.ATTO_LEDGER_JAVA){
    const r=spawnSync(process.env.ATTO_LEDGER_JAVA,[fileURLToPath(new URL('./ActorMemoryLedgerOracle.java',import.meta.url))],{input:lines.join('\n')+'\n',encoding:'utf8',timeout:120000,maxBuffer:32*1024*1024});
    assert.ifError(r.error);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');assert.deepEqual(r.stdout.trimEnd().split('\n'),expected);
  }
  assert.equal(cases,176400);console.log('LEDGER_HISTORY_PASS',cases,'accepted',accepted,'native',!!process.env.ATTO_LEDGER_PROBE,'wasm',!!process.env.ATTO_LEDGER_WASM,'java',!!process.env.ATTO_LEDGER_JAVA);
});
