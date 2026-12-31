import test from "node:test";
import assert from "node:assert/strict";
import {
  MEMORY_METRICS, ATTRIBUTION_CATEGORIES,
  validateActorRuntimeMemoryObservation as validate
} from "../src/actor-runtime-memory-observation.mjs";

const processIdentity = {processId:"runtime-a", processGeneration:"550e8400-e29b-41d4-a716-446655440000"};
const actorIdentity = {actorId:"actor-7", actorGeneration:"7"};
const sample = (categories = [], generation = "7") => ({
  process:{process_id:processIdentity.processId, process_generation:processIdentity.processGeneration},
  actor:{actor_id:actorIdentity.actorId, actor_generation:generation},
  sampled_at_monotonic_ns:"1",
  metrics:Object.fromEntries(MEMORY_METRICS.map(k => [k, {state:"unsupported"}])),
  attribution:{disjoint:false, categories}
});

test("positive canonical generation admission agrees with lexical reference", () => {
  const alphabet = ["0", "1", "2", "9", "-", "+", " ", "e", "\n", "９"];
  let cases = 0;
  function walk(s, depth) {
    const run = () => validate(sample([], s), processIdentity, {actorId:"actor-7", actorGeneration:s});
    if (/^[1-9][0-9]*$/.test(s)) assert.equal(run().actorGeneration, s);
    else assert.throws(run, /actor generation must be positive/);
    cases++;
    if (depth) for (const c of alphabet) walk(s + c, depth - 1);
  }
  walk("", 5);
  assert.equal(cases, 111111);
});

test("generation comparison preserves exact identity without a new wire bound", () => {
  const long = "9".repeat(100000);
  assert.equal(validate(sample([], long), processIdentity, {actorId:"actor-7", actorGeneration:long}).actorGeneration, long);
  assert.throws(() => validate(sample([], long), processIdentity, actorIdentity), /stale actor incarnation/);
  assert.throws(() => validate(sample(), processIdentity, {actorId:"actor-7", actorGeneration:"0"}), /invalid expected actor identity/);
});

test("all category subsets and duplicate additions", () => {
  let cases = 0;
  for (let mask = 0; mask < 256; mask++) {
    const list = ATTRIBUTION_CATEGORIES.filter((_, i) => mask & (1 << i));
    assert.equal(validate(sample(list), processIdentity, actorIdentity).attributedTotalBytes, null);
    cases++;
    for (const k of ATTRIBUTION_CATEGORIES) {
      const run = () => validate(sample([...list, k]), processIdentity, actorIdentity);
      if (list.includes(k)) assert.throws(run, /duplicate attribution category|too many attribution categories/);
      else assert.equal(run().attributedTotalBytes, null);
      cases++;
    }
  }
  assert.equal(cases, 2304);
});

test("oversized categories rejected before iteration or allocation", () => {
  let accessed = 0;
  const categories = new Proxy(Array(1000000), {get(t, k, r) {
    if (k === Symbol.iterator || /^\d+$/.test(String(k))) accessed++;
    return Reflect.get(t, k, r);
  }});
  assert.throws(() => validate(sample(categories), processIdentity, actorIdentity), /too many attribution categories/);
  assert.equal(accessed, 0);
});

test("sparse or unknown categories cannot bypass validation", () => {
  for (const categories of [Array(1), ["invalid"], [undefined]]) {
    assert.throws(() => validate(sample(categories), processIdentity, actorIdentity), /unknown attribution category/);
  }
});

test('accessor-backed fields cannot change an admitted identity or measurement', () => {
  const cases = [
    [r=>r, 'sampled_at_monotonic_ns', '18446744073709551616'],
    [r=>r.process, 'process_id', 'wrong'],
    [r=>r.actor, 'actor_generation', '0'],
    [r=>r.metrics.native_attributed_bytes, 'state', 'supported'],
    [r=>r.attribution, 'disjoint', true],
    [r=>r.metrics, 'native_attributed_bytes', {state:'supported',value:'0'}]
  ];
  let calls=0;
  for(const [target,key,changed] of cases){
    const r=sample();const object=target(r);const initial=object[key];
    Object.defineProperty(object,key,{enumerable:true,get(){return calls++===0?initial:changed;}});
    assert.throws(()=>validate(r,processIdentity,actorIdentity),/own data fields/);
  }
  assert.equal(calls,0);
  const r=sample();r.metrics.native_attributed_bytes={state:'supported',get value(){calls++;return '0';}};
  assert.throws(()=>validate(r,processIdentity,actorIdentity),/own data fields/);
  const categories=['private_heap_used_bytes'];
  Object.defineProperty(categories,'0',{get(){calls++;return 'private_heap_used_bytes';}});
  assert.throws(()=>validate(sample(categories),processIdentity,actorIdentity),/unknown attribution category/);
  assert.equal(calls,0);
});

test('custom array iterator cannot substitute attribution categories',()=>{
  const categories=['private_heap_used_bytes'];
  categories[Symbol.iterator]=function*(){yield 'native_attributed_bytes';};
  const r=sample(categories);r.metrics.private_heap_used_bytes={state:'supported',value:'1'};
  r.metrics.private_heap_limit_bytes={state:'supported',value:'2'};
  r.metrics.native_attributed_bytes={state:'supported',value:'9'};
  r.metrics.attributed_total_bytes={state:'supported',value:'9'};r.attribution.disjoint=true;
  assert.throws(()=>validate(r,processIdentity,actorIdentity),/does not equal/);
});
