# Concurrency boundary proof obligations v1

Status: proposed extension to #1119; NOT_EXECUTED. No new source syntax or backend certification.

## Boundary-specific judgments

Derive Send and Sync for native thread movement and shared reference access respectively. Neither grants actor transfer or tenant authority. Use existing ownership vocabulary and reference capability contracts. Task mobility is a property of the live continuation, including captures, deferred cleanup and thread-affine resources, not merely its result type.

| Boundary | Required proof |
|---|---|
| Inline task | lexical captures, effects, lifetime |
| Scoped concurrent task | disjoint mutable loans or compatible readers, physical join |
| Migrating task | live continuation Send, no incompatible thread affinity, same actor domain |
| Native thread | Send for moved values, Sync for shared references, lifetime and policy |
| Actor mailbox | transferable graph, allocator provenance, settlement, incarnation |
| Shared actor region | explicit admission, independent retention, reader/writer exclusion |
| TenantVM | mediated capability and representation admission; no guest native thread creation |
| Remote or durable | codec, reconstruction, fencing and resource-specific persistence |

Concurrent actors remain default. Serial limits live DATA receive invocations including suspension, not independently invoked methods. Neither profile waives local loan checks. All callable effects remain explicit. No interpreter or tracing GC dependency.

## MIR requirements

Record resolved type and canonical place, domain, allocation generation, capture mode, loan frontier, suspension effects, task mobility, transfer disposition and cleanup obligations. Unknown or forged proofs reject. Recursively inspect aggregates and closure environments with bounded analysis; budget exhaustion rejects rather than grants authority. Reserve admission before consuming captures; cancellation revokes admission but does not prove physical quiescence. No private actor reference escapes through generic substitution, erased types, FFI or copy hooks. copy! permits readers only with independently retained authorized backing; copy!! creates independent ownership without duplicating exclusive native resources.

## Qualification targets

Positive: scalar move, scoped disjoint tasks, migrating owned continuation, detached buffer transfer, deep copy, serial receive with suspension, concurrent independent receivers.
Negative: thread-affine continuation migration, escaped scoped borrow, private heap pointer in nested message, forged nominal Send, mutable alias under copy!, guest native thread spawn, stale incarnation, cancellation before capture reservation, retirement before physical exit, receiver death before acceptance, duplicated exclusive resource through copy!!.
Require identical positive and negative .atto fixtures and exact-head executed AOT evidence per backend. Host models are not guest evidence.

## Integration and caching

Reconcile Java #962, #971, #972, #1006, #1017; retain canonical structural trait checks, exact place/type witnesses, reservation-before-transfer and physical-exit fences. Review LLVM #728 and Rust #438/#621 for capture and inline-task parity. Common-source #531 governs durable settlement; do not replace it with a second protocol. Cache actor verification only with authenticated compiler/edition/target, actor body, imported contracts, generic instantiations, layout and effect dependencies; invalidate on any relevant change. Benchmark equivalent isolated and shared-memory programs, Rust threads and Tokio tasks; report cold/warm AOT, ownership phase time, constraints, peak memory and invalidation scope. No speedup claim before measurement.
