// Source-free executable reference for the actor runtime memory observation contract.
// This validates a metadata envelope only; it does not inspect or certify a backend.
export const MEMORY_METRICS = Object.freeze([
  "private_heap_used_bytes",
  "private_heap_limit_bytes",
  "private_shard_reserved_bytes",
  "shared_shard_reserved_bytes",
  "actor_shard_reserved_bytes",
  "shared_mailbox_queued_bytes",
  "output_queued_bytes",
  "native_attributed_bytes",
  "stack_attributed_bytes",
  "unattributed_actor_bytes",
  "allocated_total_bytes",
  "freed_total_bytes",
  "process_rss_bytes",
  "process_unattributed_bytes",
  "attributed_total_bytes"
]);

export const ATTRIBUTION_CATEGORIES = Object.freeze([
  "private_heap_used_bytes",
  "private_shard_reserved_bytes",
  "shared_shard_reserved_bytes",
  "shared_mailbox_queued_bytes",
  "output_queued_bytes",
  "native_attributed_bytes",
  "stack_attributed_bytes",
  "unattributed_actor_bytes"
]);

export const I64_MAX = 9223372036854775807n;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECIMAL = /^(0|[1-9][0-9]*)$/;

function fail(message) {
  throw new Error("actor runtime memory observation: " + message);
}

function exactKeys(value, expected, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(label + " must be an object");
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) fail(label + " has missing or forbidden fields");
}

// Snapshot own enumerable data fields exactly once. Accessors are not JSON
// data; reject rather than invoking them. A hostile live Proxy is not an
// isolation boundary: decode untrusted wire input as JSON before admission.
function data(value, key, label) {
  const field = Object.getOwnPropertyDescriptor(value, key);
  if (!field || !field.enumerable || !Object.hasOwn(field, "value")) {
    fail(label + " must use own data fields");
  }
  return field.value;
}

function snapshot(value, keys, label) {
  exactKeys(value, keys, label);
  return Object.fromEntries(keys.map(key => [key, data(value, key, label)]));
}

function metric(metrics, key) {
  const item = metrics[key];
  if (!item || typeof item !== "object" || Array.isArray(item)) fail(key + " must declare availability");
  const state = data(item, "state", key);
  if (state === "unsupported") {
    exactKeys(item, ["state"], key);
    return null;
  }
  if (state !== "supported") fail(key + " state must be supported or unsupported");
  exactKeys(item, ["state", "value"], key);
  const raw = data(item, "value", key);
  if (typeof raw !== "string") fail(key + " value must be a canonical unsigned decimal string");
  // Every admissible signed-i64 decimal has at most 19 digits. Reject
  // oversized input before regex scanning or BigInt conversion.
  if (raw.length > 19) fail(key + " exceeds signed i64");
  if (!DECIMAL.test(raw)) fail(key + " value must be a canonical unsigned decimal string");
  const value = BigInt(raw);
  if (value > I64_MAX) fail(key + " exceeds signed i64");
  return value;
}

export function validateActorRuntimeMemoryObservation(record, expectedProcessIdentity, expectedActorIdentity) {
  record = snapshot(record, ["process", "actor", "sampled_at_monotonic_ns", "metrics", "attribution"], "record");
  record.process = snapshot(record.process, ["process_id", "process_generation"], "process");
  record.actor = snapshot(record.actor, ["actor_id", "actor_generation"], "actor");

  if (typeof record.process.process_id !== "string" || !record.process.process_id.trim()) fail("missing process identity");
  if (typeof record.process.process_generation !== "string" || !UUID.test(record.process.process_generation)) fail("invalid process generation");
  expectedProcessIdentity = snapshot(expectedProcessIdentity, ["processId", "processGeneration"], "expected process identity");
  if (typeof expectedProcessIdentity.processId !== "string" || !expectedProcessIdentity.processId.trim()
      || typeof expectedProcessIdentity.processGeneration !== "string"
      || !UUID.test(expectedProcessIdentity.processGeneration)) fail("invalid expected process identity");
  if (record.process.process_id !== expectedProcessIdentity.processId
      || record.process.process_generation !== expectedProcessIdentity.processGeneration) fail("stale process incarnation");
  if (typeof record.actor.actor_id !== "string" || !record.actor.actor_id.trim()) fail("missing actor identity");
  if (typeof record.actor.actor_generation !== "string" || !DECIMAL.test(record.actor.actor_generation)
      || record.actor.actor_generation === "0") fail("actor generation must be positive");
  expectedActorIdentity = snapshot(expectedActorIdentity, ["actorId", "actorGeneration"], "expected actor identity");
  if (typeof expectedActorIdentity.actorId !== "string" || !expectedActorIdentity.actorId.trim()
      || typeof expectedActorIdentity.actorGeneration !== "string"
      || !DECIMAL.test(expectedActorIdentity.actorGeneration)
      || expectedActorIdentity.actorGeneration === "0") fail("invalid expected actor identity");
  if (record.actor.actor_id !== expectedActorIdentity.actorId
      || record.actor.actor_generation !== expectedActorIdentity.actorGeneration) {
    fail("stale actor incarnation");
  }
  if (typeof record.sampled_at_monotonic_ns !== "string" || !DECIMAL.test(record.sampled_at_monotonic_ns)) {
    fail("sample time must be a canonical monotonic nanosecond string");
  }

  record.metrics = snapshot(record.metrics, MEMORY_METRICS, "metrics");
  const values = Object.create(null);
  for (const key of MEMORY_METRICS) values[key] = metric(record.metrics, key);

  const privateUsed = values.private_heap_used_bytes;
  const privateLimit = values.private_heap_limit_bytes;
  if ((privateUsed === null) !== (privateLimit === null)) fail("private heap used and limit must be available together");
  if (privateUsed !== null && privateUsed > privateLimit) fail("private heap usage exceeds its limit");

  const allocated = values.allocated_total_bytes;
  const freed = values.freed_total_bytes;
  if ((allocated === null) !== (freed === null)) fail("allocated and freed totals must be available together");
  if (allocated !== null && freed > allocated) fail("freed total exceeds allocated total");

  record.attribution = snapshot(record.attribution, ["disjoint", "categories"], "attribution");
  if (typeof record.attribution.disjoint !== "boolean") fail("attribution disjoint flag must be boolean");
  if (!Array.isArray(record.attribution.categories)) fail("attribution categories must be an array");
  const sourceCategories = record.attribution.categories;
  // Bound iteration and allocation before inspecting untrusted category lists.
  const length = Object.getOwnPropertyDescriptor(sourceCategories, "length")?.value;
  if (!Number.isInteger(length) || length < 0 || length > ATTRIBUTION_CATEGORIES.length) fail("too many attribution categories");
  const seenCategories = new Set();
  const categories = [];
  for (let i = 0; i < length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(sourceCategories, String(i));
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) fail("unknown attribution category");
    const key = descriptor.value;
    if (!ATTRIBUTION_CATEGORIES.includes(key)) fail("unknown attribution category");
    if (seenCategories.has(key)) fail("duplicate attribution category");
    seenCategories.add(key);
    categories.push(key);
  }

  const total = values.attributed_total_bytes;
  if (total !== null) {
    if (!record.attribution.disjoint) fail("overlapping categories cannot have a total");
    if (categories.length === 0) fail("attributed total requires at least one category");
    let sum = 0n;
    for (const key of categories) {
      const value = values[key];
      if (value === null) fail("attributed category is unsupported: " + key);
      sum += value;
      if (sum > I64_MAX) fail("attributed total sum overflows signed i64");
    }
    if (sum !== total) fail("attributed total does not equal its disjoint category sum");
  }

  return Object.freeze({
    processId: record.process.process_id,
    processGeneration: record.process.process_generation,
    actorId: record.actor.actor_id,
    actorGeneration: record.actor.actor_generation,
    sampledAtMonotonicNs: record.sampled_at_monotonic_ns,
    // Preserve the validated values without exposing mutable source objects.
    metricValues: Object.freeze(Object.fromEntries(MEMORY_METRICS.map(key =>
      [key, values[key] === null ? null : values[key].toString()]))),
    supportedMetrics: Object.freeze(MEMORY_METRICS.filter(key => values[key] !== null)),
    attributedTotalBytes: total === null ? null : total.toString()
  });
}
