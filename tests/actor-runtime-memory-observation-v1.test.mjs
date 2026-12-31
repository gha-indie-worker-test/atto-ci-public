import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MEMORY_METRICS,
  validateActorRuntimeMemoryObservation as validateObservation
} from "../src/actor-runtime-memory-observation.mjs";

const contract = JSON.parse(readFileSync(
  new URL("../contracts/actor-runtime-memory-observation-v1.json", import.meta.url), "utf8"
));
const processGeneration = "550e8400-e29b-41d4-a716-446655440000";
function validate(record, expectedGeneration = processGeneration,
    expectedActorIdentity = {
      actorId:"actor-7",
      actorGeneration:"7"
    }) {
  return validateObservation(record, {processId:"runtime-a",processGeneration:expectedGeneration}, expectedActorIdentity);
}
const supported = value => ({ state:"supported", value:String(value) });
const unsupported = () => ({ state:"unsupported" });

function sample() {
  const metrics = Object.fromEntries(MEMORY_METRICS.map(key => [key, unsupported()]));
  metrics.private_heap_used_bytes = supported(0);
  metrics.private_heap_limit_bytes = supported(4096);
  metrics.private_shard_reserved_bytes = supported(0);
  metrics.shared_mailbox_queued_bytes = supported(0);
  metrics.allocated_total_bytes = supported(0);
  metrics.freed_total_bytes = supported(0);
  return {
    process:{process_id:"runtime-a",process_generation:processGeneration},
    actor:{actor_id:"actor-7",actor_generation:"7"},
    sampled_at_monotonic_ns:"123456",
    metrics,
    attribution:{disjoint:false,categories:[]}
  };
}

test("contract inventory names all nine compiler backends and three additional profiles", () => {
  assert.equal(contract.schema, "atto.actor-runtime-memory-observation.v1");
  assert.equal(contract.status, "TARGET_CONTRACT_ONLY_NOT_BACKEND_PARITY");
  const required = ["java", "llvm", "net", "forge", "wasm", "wasmtime", "rs", "cranelift", "js", "atto", "hdl", "realtime"];
  assert.deepEqual([...contract.backend_inventory].sort(), required.sort());
  assert.equal(new Set(contract.backend_inventory).size, 12);
  assert.deepEqual(Object.keys(contract.backend_evidence).sort(), [...contract.backend_inventory].sort());
  for (const backend of contract.backend_inventory) {
    assert.notEqual(contract.backend_evidence[backend].status, "PASS_EXECUTED");
  }
});

test("known zero is supported and remains different from unsupported", () => {
  const record = sample();
  const result = validate(record, processGeneration);
  assert.ok(result.supportedMetrics.includes("private_heap_used_bytes"));
  assert.equal(record.metrics.private_heap_used_bytes.value, "0");
  assert.ok(!result.supportedMetrics.includes("native_attributed_bytes"));
  assert.deepEqual(record.metrics.native_attributed_bytes, {state:"unsupported"});
});

test("unsupported metric cannot carry a synthetic zero value", () => {
  const record = sample();
  record.metrics.native_attributed_bytes = {state:"unsupported",value:"0"};
  assert.throws(() => validate(record, processGeneration), /forbidden fields/);
});

test("combined actor shard reservations are observable but not an aggregate category", () => {
  const record = sample();
  record.metrics.actor_shard_reserved_bytes = supported(32);
  const result = validate(record, processGeneration);
  assert.ok(result.supportedMetrics.includes("actor_shard_reserved_bytes"));
  record.attribution = {disjoint:true,categories:["actor_shard_reserved_bytes"]};
  record.metrics.attributed_total_bytes = supported(32);
  assert.throws(() => validate(record, processGeneration), /unknown attribution category/);
});

test("private heap usage and limit must be paired and within bound", () => {
  const missingLimit = sample();
  missingLimit.metrics.private_heap_limit_bytes = unsupported();
  assert.throws(() => validate(missingLimit, processGeneration), /together/);

  const overLimit = sample();
  overLimit.metrics.private_heap_used_bytes = supported(4097);
  assert.throws(() => validate(overLimit, processGeneration), /exceeds its limit/);
});

test("cumulative frees cannot exceed allocations", () => {
  const record = sample();
  record.metrics.allocated_total_bytes = supported(3);
  record.metrics.freed_total_bytes = supported(4);
  assert.throws(() => validate(record, processGeneration), /freed total exceeds allocated total/);
});

test("stale or malformed process generations fail closed", () => {
  const stale = sample();
  stale.process.process_generation = "550e8400-e29b-41d4-a716-446655440001";
  assert.throws(() => validate(stale, processGeneration), /stale process incarnation/);

  const malformed = sample();
  malformed.process.process_generation = "not-a-uuid";
  assert.throws(() => validate(malformed, processGeneration), /invalid process generation/);
});

test("stale actor identity and generation fail closed", () => {
  const record = sample();
  assert.throws(
    () => validate(record, processGeneration, {actorId:"actor-7",actorGeneration:"6"}),
    /stale actor incarnation/
  );
  assert.throws(
    () => validate(record, processGeneration, {actorId:"reused-id",actorGeneration:"7"}),
    /stale actor incarnation/
  );
});

test("actor identity and sample time are explicit canonical values", () => {
  const actorZero = sample();
  actorZero.actor.actor_generation = "0";
  assert.throws(() => validate(actorZero, processGeneration), /must be positive/);

  const badTime = sample();
  badTime.sampled_at_monotonic_ns = "-1";
  assert.throws(() => validate(badTime, processGeneration), /monotonic nanosecond/);
});

test("disjoint supported categories produce the exact checked aggregate", () => {
  const record = sample();
  record.metrics.shared_mailbox_queued_bytes = supported(8);
  record.attribution = {
    disjoint:true,
    categories:["private_heap_used_bytes","shared_mailbox_queued_bytes"]
  };
  record.metrics.attributed_total_bytes = supported(8);
  const result = validate(record, processGeneration);
  assert.equal(result.attributedTotalBytes, "8");
});

test("overlapping categories cannot produce a total", () => {
  const record = sample();
  record.metrics.attributed_total_bytes = supported(0);
  record.attribution = {disjoint:false,categories:["private_heap_used_bytes"]};
  assert.throws(() => validate(record, processGeneration), /overlapping categories/);
});

test("unsupported categories cannot be hidden inside an aggregate", () => {
  const record = sample();
  record.attribution = {disjoint:true,categories:["native_attributed_bytes"]};
  record.metrics.attributed_total_bytes = supported(0);
  assert.throws(() => validate(record, processGeneration), /category is unsupported/);
});

test("aggregate must match the exact sum and reject signed-i64 overflow", () => {
  const wrong = sample();
  wrong.metrics.private_heap_used_bytes = supported(10);
  wrong.attribution = {disjoint:true,categories:["private_heap_used_bytes"]};
  wrong.metrics.attributed_total_bytes = supported(9);
  assert.throws(() => validate(wrong, processGeneration), /does not equal/);

  const overflow = sample();
  overflow.metrics.private_heap_used_bytes = supported("9223372036854775807");
  overflow.metrics.private_heap_limit_bytes = supported("9223372036854775807");
  overflow.metrics.shared_mailbox_queued_bytes = supported(1);
  overflow.attribution = {
    disjoint:true,
    categories:["private_heap_used_bytes","shared_mailbox_queued_bytes"]
  };
  overflow.metrics.attributed_total_bytes = supported("9223372036854775807");
  assert.throws(() => validate(overflow, processGeneration), /overflows signed i64/);
});

test("observation envelopes reject heap handles, payloads and unknown metrics", () => {
  const handle = sample();
  handle.heap_handle = "0x1234";
  assert.throws(() => validate(handle, processGeneration), /forbidden fields/);

  const metric = sample();
  metric.metrics.heap_handle = supported(8);
  assert.throws(() => validate(metric, processGeneration), /missing or forbidden fields/);
});

test("an unknown aggregate remains unavailable rather than becoming zero", () => {
  const record = sample();
  record.attribution = {
    disjoint:true,
    categories:["private_heap_used_bytes","private_shard_reserved_bytes"]
  };
  assert.equal(validate(record, processGeneration).attributedTotalBytes, null);
});


test("signed-i64 wire counters preserve precision above the JS safe integer boundary", () => {
  for (const amount of ["9007199254740991", "9007199254740992", "9007199254740993", "9223372036854775807"]) {
    const record = sample();
    record.metrics.shared_mailbox_queued_bytes = supported(amount);
    record.metrics.attributed_total_bytes = supported(amount);
    record.attribution = {disjoint:true,categories:["shared_mailbox_queued_bytes"]};
    assert.equal(validate(JSON.parse(JSON.stringify(record))).attributedTotalBytes, amount);
  }
  const rounded = sample();
  rounded.metrics.shared_mailbox_queued_bytes = supported("9007199254740993");
  rounded.metrics.attributed_total_bytes = supported("9007199254740992");
  rounded.attribution = {disjoint:true,categories:["shared_mailbox_queued_bytes"]};
  assert.throws(() => validate(rounded), /does not equal/);
});

test("oversized decimal counters and JSON numeric substitutes fail closed", () => {
  for (const amount of ["9223372036854775808", "9".repeat(100000)]) {
    const record = sample();
    record.metrics.native_attributed_bytes = supported(amount);
    assert.throws(() => validate(record), /exceeds signed i64/);
  }
  const numeric = sample();
  numeric.metrics.native_attributed_bytes = {state:"supported",value:9007199254740993};
  assert.throws(() => validate(numeric), /canonical unsigned decimal string/);
});


test("a matching boot UUID cannot substitute for the expected process ID", () => {
  const record = sample();
  record.process.process_id = "runtime-b";
  assert.throws(() => validate(record), /stale process incarnation/);
  const identity = {actorId:"actor-7",actorGeneration:"7"};
  assert.throws(() => validateObservation(sample(), processGeneration, identity), /expected process identity/);
  assert.throws(() => validateObservation(sample(), {processId:"",processGeneration}, identity), /invalid expected process identity/);
  assert.equal(validate(sample()).processId, "runtime-a");
});


test("all eight attribution categories contribute exactly once", () => {
  const record = sample();
  const categories = [
    "private_heap_used_bytes", "private_shard_reserved_bytes",
    "shared_shard_reserved_bytes", "shared_mailbox_queued_bytes",
    "output_queued_bytes", "native_attributed_bytes",
    "stack_attributed_bytes", "unattributed_actor_bytes"
  ];
  categories.forEach((key, i) => { record.metrics[key] = supported(i + 1); });
  record.attribution = {disjoint:true,categories};
  record.metrics.attributed_total_bytes = supported(36);
  assert.equal(validate(record).attributedTotalBytes, "36");
  for (const key of categories) {
    const missing = JSON.parse(JSON.stringify(record));
    missing.metrics[key] = unsupported();
    if (key === "private_heap_used_bytes") missing.metrics.private_heap_limit_bytes = unsupported();
    assert.throws(() => validate(missing), /category is unsupported/);
  }
  const overflow = sample();
  overflow.metrics.private_shard_reserved_bytes = supported("9223372036854775807");
  overflow.metrics.stack_attributed_bytes = supported(1);
  overflow.metrics.attributed_total_bytes = supported("9223372036854775807");
  overflow.attribution = {disjoint:true,categories:["private_shard_reserved_bytes","stack_attributed_bytes"]};
  assert.throws(() => validate(overflow), /overflows signed i64/);
});
