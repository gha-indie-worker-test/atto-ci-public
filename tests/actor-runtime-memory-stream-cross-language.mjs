// Optional portable oracle check: Node 22 and JDK 11+ (Java source-file launcher).
// Run from any working directory; no source checkout or external dependencies.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MEMORY_METRICS } from '../src/actor-runtime-memory-observation.mjs';
import { createActorMemoryStream } from '../src/actor-runtime-memory-stream-v1.mjs';
const p={processId:'p',processGeneration:'550e8400-e29b-41d4-a716-446655440000'};
const a={actorId:'a',actorGeneration:'1'};
const sample=(time,kind=0)=>({
  process:{process_id:kind===1?'foreign':p.processId,process_generation:kind===2?'550e8400-e29b-41d4-a716-446655440001':p.processGeneration},
  actor:{actor_id:kind===3?'foreign':a.actorId,actor_generation:kind===4?'2':a.actorGeneration},
  sampled_at_monotonic_ns:time,
  metrics:Object.fromEntries(MEMORY_METRICS.map(k=>[k,{state:'unsupported'}])),
  attribution:{disjoint:false,categories:kind===5?['bogus']:[]}
});
const valid=['0','1','9','10','9007199254740991','9007199254740992','9007199254740993','9223372036854775807','9223372036854775808','18446744073709551614','18446744073709551615'];
const candidates=[...valid,'','00','01','-1','+1','1e3','18446744073709551616','184467440737095516150','９'];
const cases=[];const actual=[];
for(const previous of ['-',...valid]) for(const candidate of candidates) for(let kind=0;kind<6;kind++) {
  cases.push([previous,candidate,kind].join('\t'));
  const stream=createActorMemoryStream(p,a);
  if(previous!=='-') stream.admit(sample(previous));
  const before=stream.latest;
  let accepted=false;
  try { stream.admit(sample(candidate,kind)); accepted=true; }
  catch { assert.equal(stream.latest,before); }
  actual.push(accepted?'1':'0');
}
const oracle=spawnSync('java',[fileURLToPath(new URL('./ActorMemoryStreamClockOracle.java',import.meta.url))],{
  input:cases.join('\n')+'\n',encoding:'utf8',timeout:60000,maxBuffer:1024*1024
});
assert.ifError(oracle.error);assert.equal(oracle.status,0,oracle.stderr);assert.equal(oracle.stderr,'');
const expected=oracle.stdout.trimEnd().split('\n');
assert.equal(expected.length,cases.length);
for(let i=0;i<cases.length;i++) assert.equal(actual[i],expected[i],cases[i]);
console.log('JS_JVM_STREAM_ORACLE_PASS',cases.length,'accepted',actual.filter(x=>x==='1').length,'rejected',actual.filter(x=>x==='0').length);
