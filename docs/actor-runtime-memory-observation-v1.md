# Actor runtime memory observation v1

Status: **target contract only; no backend parity is claimed**.

This contract standardizes host/supervisor observation of process and actor memory metadata. It deliberately distinguishes logical language-heap charges from process RSS and only permits an aggregate when the producer can prove its categories are disjoint.

## Identity and access

Every sample is bound to a stable process ID plus a fresh process-generation UUID, and an actor ID plus a positive actor-generation value. A consumer compares both actor ID and actor generation against the live actor registry identity and rejects either a different actor ID or a stale actor generation. It also rejects a sample from a different process ID or process generation. The expected process and actor identities must originate in the trusted registry, never in the untrusted sample itself. The sample time is monotonic nanoseconds. A weakly consistent observation is allowed; a globally atomic snapshot must not be claimed unless a backend proves one.

Only the host or authorized supervisor may obtain this information. Guest actor code receives no memory-inspection capability. The payload contains scalar identity, lifecycle, queue and accounting metadata only. It never contains actor state, mailbox values, exception messages, stack traces, native addresses, heap handles or raw pointers.

## Accounting categories

Counters are canonical unsigned decimal strings in bytes, bounded to signed i64:

- private heap used and configured limit;
- private and shared actor-shard reservations where the backend can split them; a combined `actor_shard_reserved_bytes` may be reported when it cannot, but that combined counter is not an aggregate-eligible category;
- shared mailbox queued bytes and actor output queued bytes;
- directly attributed native and stack bytes;
- actor-attributed but otherwise unclassified bytes;
- cumulative allocation and free totals in one explicitly named ledger domain;
- process RSS and process-unattributed bytes, kept distinct from language-heap accounting.

Each counter has an explicit availability state. `{"state":"supported","value":"0"}` is a supported zero. `{"state":"unsupported"}` has no value. An unsupported measurement must never be represented as zero or as a guess.

Private heap usage and limit must be reported together or both be unsupported. If both cumulative allocation/free counters are present in the same domain, freed bytes must not exceed allocated bytes.

## Aggregate rule

A backend may emit `attributed_total_bytes` only when it declares the included categories pairwise disjoint, every included metric is supported, and the total is the checked sum of exactly those categories. If category overlap is possible, omit the total. In particular, do not add process RSS, private heap usage, and mailbox bytes together by assumption. Any sum outside signed i64 must be rejected or marked unavailable; it must not wrap or saturate silently.

## Reference and proof boundary

`src/actor-runtime-memory-observation.mjs` validates the canonical metadata envelope without access to a compiler or runtime. The unit tests mutate malformed, stale-process, stale-actor, unsupported, overlapping and overflowing observations. `formal/ActorRuntimeMemoryObservation.smt2` states eighteen bounded arithmetic/identity obligations (fourteen expected UNSAT safety queries and four expected SAT witness/non-vacuity queries); the hosted workflow records the exact solver output. The model covers all eight aggregate-eligible categories and shares the private heap variable between quota and aggregate checks. The workflow also replays ten definition-only mutations against the pinned SMT blob, requiring each targeted safety query to become SAT without changing the query text. These artifacts prove only their abstract contract. They do not prove implementation refinement, compiler behavior, native allocations, OS RSS attribution, or guest isolation in any backend.

The backend inventory explicitly names nine compiler/runtime targets (including separate Wasm and Wasmtime entries) and three additional profiles, for twelve entries. A Wasm result is not evidence of Wasmtime parity. Java PR #3344 is source-authored but not yet executed; all other implementations remain unverified. A backend can claim support only with exact source/tree identity, actual test steps, a runtime snapshot from that backend, a negative guest-access test, a stale-process-generation test, and per-metric unit/category provenance. Host-only reference tests and source manifests do not count as guest or runtime parity.
