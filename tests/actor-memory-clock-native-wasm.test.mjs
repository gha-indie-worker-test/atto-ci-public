// Standalone differential test: actual JS consumer, native C, and freestanding
// LLVM/Clang Wasm running under Node. Not Atto compiler/backend qualification.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { MEMORY_METRICS } from '../src/actor-runtime-memory-observation.mjs';
import { createActorMemoryStream } from '../src/actor-runtime-memory-stream-v1.mjs';
assert.equal(process.argv.length,4,'pass native executable and wasm module');
const [native, wasm] = process.argv.slice(2);
const {instance} = await WebAssembly.instantiate(readFileSync(wasm), {});
const w = instance.exports;
const p={processId:'p',processGeneration:'550e8400-e29b-41d4-a716-446655440000'};
const a={actorId:'a',actorGeneration:'1'};
const sample=(time,flags)=>({
  process:{process_id:flags&1?p.processId:'other',process_generation:flags&2?p.processGeneration:'550e8400-e29b-41d4-a716-446655440001'},
  actor:{actor_id:flags&4?a.actorId:'other',actor_generation:flags&8?a.actorGeneration:'2'},
  sampled_at_monotonic_ns:time,
  metrics:Object.fromEntries(MEMORY_METRICS.map(k=>[k,{state:'unsupported'}])),
  attribution:{disjoint:false,categories:flags&16?[]:['bogus']}
});
const ticks=['0','1','9','10','9007199254740991','9007199254740992','9007199254740993','9223372036854775807','9223372036854775808','18446744073709551614','18446744073709551615'];
const candidates=[...ticks,'','00','01','-1','+1','1e3','18446744073709551616','184467440737095516150','９',' 1','1 ','0x1'];
const cases=[],expected=[];let accepted=0;
for(const prev of ['-',...ticks]) for(const candidate of candidates) for(let flags=0;flags<32;flags++) {
  const stream=createActorMemoryStream(p,a);
  if(prev!=='-')stream.admit(sample(prev,31));
  const before=stream.latest;
  let admit=0;
  try {stream.admit(sample(candidate,flags));admit=1;} catch {assert.equal(stream.latest,before);}
  accepted+=admit;
  const latest=stream.latest?.sampledAtMonotonicNs;
  const want=`${admit}\t${latest===undefined?0:1}\t${latest??'0'}`;
  const bytes=Buffer.from(candidate,'utf8');
  const buffer=new Uint8Array(w.memory.buffer,w.clock_input(),20);
  buffer.fill(0);buffer.set(bytes.subarray(0,20));
  w.clock_reset(prev==='-'?0:1,prev==='-'?0n:BigInt(prev));
  const got=w.clock_admit(bytes.length,flags);
  const actual=`${got}\t${w.clock_initialized()}\t${BigInt.asUintN(64,w.clock_tick())}`;
  assert.equal(actual,want,`Wasm ${prev}/${candidate}/${flags}`);
  cases.push(`${prev}\t${candidate}\t${flags}`);expected.push(want);
}
const r=spawnSync(native,[],{input:cases.join('\n')+'\n',encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
assert.ifError(r.error);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');
assert.deepEqual(r.stdout.trimEnd().split('\n'),expected);
// Noncanonical flag bits and corrupt state are rejected without mutation.
for(const [init,flags] of [[2,31],[1,32],[1,63]]) {
  w.clock_reset(init,7n);new Uint8Array(w.memory.buffer,w.clock_input(),20)[0]=56;
  assert.equal(w.clock_admit(1,flags),0);assert.equal(w.clock_initialized(),init);assert.equal(w.clock_tick(),7n);
}
console.log('JS_NATIVE_WASM_CLOCK_PASS',cases.length,'accepted',accepted,'rejected',cases.length-accepted,'comparisons',2*cases.length);
