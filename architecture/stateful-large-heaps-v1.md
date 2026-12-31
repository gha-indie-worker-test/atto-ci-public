# Stateful actors and elastic process memory v1

**Owner-directed TARGET (2026-12-17); backend qualification NOT_EXECUTED.** This supplements [chapter 27](../spec/27-actor-heaps-stacks-and-hot-upgrade.md) and [chapter 24](../spec/24-aot-zero-gc-controlled-dynamism.md). No new syntax or ABI is ratified.

## P0: Capacity and isolation

Atto targets heavily stateful, long-lived actors. Preserve exactly one private heap per actor incarnation, unsigned 32-bit actor-relative offsets, and a maximum of 4 GiB (2^32 bytes of address space, potentially less usable). Do not widen private offsets or silently bypass maxHeapBytes. SHARED dispatch does not authorize heap aliasing.

The process aggregate guest-memory qualification milestone is at least 108 GiB (115964116992 bytes) of simultaneously live, accessed state on a suitably provisioned host. This exceeds 108 decimal GB and is not a ceiling. Support growth toward 256 GiB, 512 GiB and TiB scale without changing private heap representation. Physical RAM, OS/container limits, host overhead and quotas remain constraints. No single actor-private heap or contiguous allocation of 108 GiB is required.

Large state lives in explicitly admitted external regions outside private heaps. A single actor may logically own more than 4 GiB through such regions. Aggregate memory includes private heaps and external regions, counted once per physical backing. Runtime and host overhead must be measured separately and included in total process budgeting.

## P0: External memory authority

- Exclusive actor-owned external regions: checked ownership, transfer and retirement; no foreign access without authorized transfer or loan.
- Shared immutable regions: publish only after freeze and validation; reclaim after all authorized references and pins retire.
- Shared mutable regions: explicit existing synchronization/ownership contracts, scoped loans and capability checks; no unrestricted mutable aliasing.
- Runtime-owned regions: scheduler, transport, continuation storage, allocator metadata; no implicit guest authority.
- File-backed/DOP/sharded regions: explicit mapping and durability policies; no implicit permission or persistence guarantee.

External references are opaque checked capabilities with region identity, generation, rights, bounds and lifetime. Use checked 64-bit logical lengths/offsets or equivalent segmented addressing; never reinterpret a private offset as an external pointer. Validate tenant, owner, rights, generation, alignment and offset+length without overflow. No raw pointers in messages or snapshots. Revocation and physical quiescence precede reuse; stale handles fail closed. Separate heap isolation is not proof of native tenant fault containment.

## P0: Elastic allocation without tracing GC

Allocation and garbage collection are independent. Native page allocation (mmap/VirtualAlloc or equivalent) can reserve, commit and touch memory on demand. Actor-local allocators and external region pools reuse freed blocks; return unused pages where supported. Do not reserve physical maximum at startup. Separate long-lived state, temporary arenas, mailboxes, frames and metadata. Compiler-emitted drops, scoped arenas and governed reference counting are valid; reject or explicitly govern strong cycles. Run required destructors exactly once, prevent escaping loans, and reclaim only after physical quiescence of tasks, I/O and FFI pins. Quarantine unsafe-to-retire memory. Termination-only reclamation is insufficient for long-lived actors.

Use checked 64-bit process and region accounting, lengths, indexing, size multiplication, alignment and narrowing. Document per-object and wire limits and provide chunked alternatives. Atomically reserve against actor, external-region, tenant and process quotas; charge shared backing once while separately tracking each holder's authorization/admission. Account for pending allocations, metadata, cleanup and temporary coexistence. Failure rolls back unpublished state and charges; distinguish quota refusal from OS allocation failure and unrecoverable host OOM. Report pressure to supervisors with bounded queues. Zero GC does not imply hard real time.

## Backend strategy and GC claim boundaries

| Backend | Candidate external memory mechanism |
| --- | --- |
| Rust / LLVM / Cranelift / Forge | Native allocator and OS page pools; checked large regions. |
| Java | Off-heap FFM/native allocator; JVM heap remains separate. Epsilon commits heap up to -Xmx and never reclaims Java objects; System.gc cannot reclaim under Epsilon. Strict process zero-GC needs bounded cumulative host allocations (wrappers, boxing, closures, exceptions, continuations, FFI). |
| .NET | NativeMemory/unmanaged regions. TryStartNoGCRegion is conditional, runtime-wide, nonnested and budget-limited; NativeAOT does not remove host GC. |
| JS / Node / browser | Segmented buffers or WASM memories; engine-specific limits must be qualified. V8 --expose-gc permits explicit requests, not disabling automatic collection. |
| WASM / Wasmtime | Memory64 where supported or segmented memories; wasm32 has 4 GiB per-memory addressability. Linear memory grows but does not shrink; recycle blocks and track retained backing. |

Guest zero tracing-GC and process zero-GC are independent claims under chapter 24. Best-effort scheduled host GC is not enforced exclusion. Epsilon alone cannot support indefinite state churn: replacing 1 GB/minute without reclaiming dead host objects adds 60 GB/hour. Atto-managed external memory must recycle retired state. Host heap limits are not guest capacity targets. No host AOT claim implies guest AOT or zero GC.

## Durability and performance

Checkpoint, fork, migrate, recover and hot-upgrade large logical state through bounded streaming or verified incremental/copy-on-write mechanisms. Serialize values and versioned schemas, not addresses; validate lengths, checksums, provenance and quotas. Preserve generation fencing, atomic publication, rollback and pin safety. Do not require a second full in-memory copy as the sole migration path. P1: fragmentation telemetry, page decommit, NUMA placement, low-contention pools and pressure notifications. P2: huge pages and file-backed regions.

## Qualification (all NOT_EXECUTED)

Run canonical compiled guests in single- and multi-threaded modes on exact compiler/runtime/fixture SHAs. Test 1, 2, 4, 8, 32, 64, 108 and 128+ GiB aggregate/region capacity on provisioned hosts; touch and verify data across boundaries, not just virtual reservation. Reject private heap growth beyond 4 GiB and private offset overflow; accept authorized external access beyond 4 GiB. Test sustained state churn, reclamation, fragmentation, quota races, OOM injection, cancellation, stale/forged handles, cross-tenant denial, pin retirement, shared accounting, checkpoint/recovery and migration. Record live, reserved, committed, resident, reusable, host and metadata bytes separately; record host/guest GC events. A constrained target may report UNSUPPORTED with reason, not fabricated parity. Zero-step CI is NOT_EXECUTED.

Formal targets: prove private bounds, external capability non-escalation, checked arithmetic, atomic budget conservation, unique physical backing charge, exactly-once retirement and no reuse before quiescence. Prove failure leaves published state unchanged and generation fencing prevents stale access. Bounded models are not compiled guest or 108 GiB physical execution evidence.
