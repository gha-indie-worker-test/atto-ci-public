---
layout: whitepaper
title: "Custom Heap Allocations: Actor-Owned Arenas, Slabs and Pools"
permalink: /whitepapers/52-custom-heap-allocations.html
description: "A general-purpose allocator cannot know every domain lifetime. Actor ownership can supply useful boundaries for allocation and bulk reclamation."
---

# Custom Heap Allocations: Actor-Owned Arenas, Slabs and Pools

**Technical Papers · Paper 52 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

A general-purpose allocator cannot know every domain lifetime. Actor ownership can supply useful boundaries for allocation and bulk reclamation.

## The AttoLang direction

Use per-actor arenas for phase lifetimes, slabs for fixed-size objects, pools for reuse and a bounded fallback for large allocations. Track alignment, checked size arithmetic, provenance, generation and outstanding borrows; transfers must move ownership or copy safely. Reset only after quiescence, including cancelled I/O.

<figure class="wp-figure">
  <img src="/whitepapers/assets/52-custom-heap-allocations.svg" alt="Allocation policy follows ownership: Actor-owned allocation; Lifetime and provenance checks; Reclaim or transfer. Arena: phase lifetimes; Slab and pool: bounded reuse." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/52-custom-heap-allocations.svg" aria-label="Open full-size SVG diagram for paper 52">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

Consider an order-processing actor that parses a request into temporary arena storage, allocates a fixed-size order record from a slab, and transfers an immutable response buffer to an outbound mailbox. The arena cannot reset until the parser and any outstanding I/O stop referring to its storage; the record and response have separate lifetimes.

## Allocation domains

An actor's temporary storage, persistent state and transferred messages serve different lifetimes.

- **Design or comparison obligation:** Choose a domain explicitly at allocation time and carry its provenance through destruction.
- **Failure mode:** A temporary pointer escapes into a persistent record.
- **Proposed evaluation:** Exercise phase completion with references that remain live.


## Arena checkpoints

A bump arena can reclaim a region collectively instead of individually freeing every object.

- **Design or comparison obligation:** Require proof or runtime confirmation that the checkpoint's descendants are dead.
- **Failure mode:** Resetting while a continuation is suspended invalidates the continuation.
- **Proposed evaluation:** Suspend a task across an attempted reset and check rejection.


## Fixed-size slabs

Slabs organize equal-sized slots and can simplify locality and free-list operations.

- **Design or comparison obligation:** Choose size classes from measured object distributions and maintain correct alignment.
- **Failure mode:** Internal fragmentation grows when a size class is poorly matched.
- **Proposed evaluation:** Report useful bytes, slot bytes and resident pages.


## Object pools

Reusable objects can avoid repeated allocation and initialization.

- **Design or comparison obligation:** Define a complete reset operation and distinguish initialized from free slots.
- **Failure mode:** Stale fields or capabilities leak into a new object.
- **Proposed evaluation:** Exercise reuse with distinct payloads and check initialization.


## Large allocations

Oversized objects may not fit a bounded slab or arena.

- **Design or comparison obligation:** Use an explicit fallback policy with accounting and allocation failure semantics.
- **Failure mode:** An unbounded fallback defeats the actor memory budget.
- **Proposed evaluation:** Test exhaustion and oversize requests at budget boundaries.


## Checked sizing

Size and alignment calculations precede memory access.

- **Design or comparison obligation:** Check multiplication, rounding and capacity arithmetic before requesting storage.
- **Failure mode:** Overflow produces an undersized allocation.
- **Proposed evaluation:** Test near-limit counts and alignments with a small reference oracle.


## Ownership transfer

An allocation may move from an actor to a channel or another actor.

- **Design or comparison obligation:** Transfer only when domains support the same deallocation contract, otherwise copy.
- **Failure mode:** The receiver frees memory through the wrong allocator.
- **Proposed evaluation:** Check transfer and destruction across configured domains.


## Cross-worker frees

Execution context and allocation owner need not be the same worker.

- **Design or comparison obligation:** Use a documented owner-return mechanism or a thread-safe allocator contract.
- **Failure mode:** Concurrent free-list changes corrupt allocator state.
- **Proposed evaluation:** Run mixed transfer and reclamation workloads.


## Destruction

Reclaiming raw storage is not equivalent to releasing all resources.

- **Design or comparison obligation:** Run required destructors before reclaiming a region, exactly once per live resource.
- **Failure mode:** Reset leaks external handles or invokes a destructor twice.
- **Proposed evaluation:** Count open and close operations across normal and exceptional exits.


## Generation tracking

A reused address does not identify the same logical allocation.

- **Design or comparison obligation:** Associate valid handles with generation or other lifetime evidence where required.
- **Failure mode:** An old handle accesses a newly occupied slot.
- **Proposed evaluation:** Reuse a slot and attempt access through its retired handle.


## Pressure and residency

Reserved virtual memory, committed pages and live payload bytes are different quantities.

- **Design or comparison obligation:** Measure each separately and define backpressure when a budget is reached.
- **Failure mode:** A small live heap retains a large resident footprint.
- **Proposed evaluation:** Replay burst and idle phases and record peak and post-idle memory.


## Comparative evidence

Allocator benefits depend on workload, target and lifetime distribution.

- **Design or comparison obligation:** Compare equivalent implementations with the same allocation trace and safety checks.
- **Failure mode:** A synthetic allocation loop hides message and destruction costs.
- **Proposed evaluation:** Include throughput, tail latency, fragmentation and cleanup in the same report.

## Select an allocator by lifetime and ownership, not fashion

An actor heap can organize allocations by semantic lifetime while allowing different backend representations. A request-local parse tree, a persistent actor-state record and an outbound payload have different escape and cleanup requirements. Allocating all three in a single bump arena makes reclamation difficult if the persistent or transferred object outlives the request.

| Candidate domain | Appropriate workload | Main costs and restrictions |
|---|---|---|
| Frame / phase arena | Temporary objects with common lifetime | Escape checking, destructor tracking, retained pages |
| Fixed-size slab | Many records of a small set of sizes | Internal fragmentation, free-list synchronization |
| Reusable pool | Expensive initialization with repeat use | Complete reset, capability removal, bounded idle retention |
| Transfer-capable allocation | Payload crossing actor lifetime boundaries | Provenance, cross-worker release, charging |
| Large-object fallback | Variable-size buffers outside slab classes | Alignment, fragmentation, hard quota and failure behavior |

These are implementation options, not promises that a managed backend can expose the same allocator or that a browser linear-memory allocator can release physical pages on demand. The [compiler/runtime editor's draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md#5-ownership-and-allocation-across-managed-and-native-runtimes) deliberately distinguishes ownership semantics from representation.

## Checked allocation and a numerical example

For an array of n elements of size s, reject overflow in n × s before adding metadata or padding. For power-of-two alignment a, compute round_up only if a is nonzero, a is supported, and size + (a−1) is representable; then clear the low bits. Validate the final result against both the target allocator's maximum request and the domain budget. A check after overflowing native arithmetic may already be too late. Zero-size allocation and zero-length arrays need a documented policy independent of pointer identity.

Consider a hypothetical slab holding 1,000 live objects of 72 useful bytes in 96-byte slots. Ignoring slab metadata and page rounding, payload is 72,000 bytes and slots consume 96,000 bytes, a difference of 24,000 bytes (25% of slot capacity). If objects require a larger alignment, the slot size must be reconsidered. A smaller size class might improve density but could increase allocator complexity, internal metadata or cache contention. Report internal fragmentation as slot bytes minus useful bytes, and separately report idle slots, committed pages, reserved address space and total process residency; these are not interchangeable.

## Transfer and remote free

An actor can migrate to a different worker while allocation provenance remains attached to the allocation domain. Returning a pointer to the current worker's local free list just because that worker runs the destructor is unsafe unless the allocator explicitly supports it. A native design may use a remote-free queue to return ownership to the original allocator, a thread-safe allocator, or a copy into a destination-owned allocation. A remote-free queue must itself be bounded and included in accounting; if the original actor terminates, a surviving reclamation authority must exist.

Define an allocation identity as domain, slot or object identity and a freshness witness. A delayed remote-free message must not free a reused slot or be accepted twice. Finite generation counters require a wrap policy or another lifetime proof; simply incrementing a small counter does not rule out ABA indefinitely. Before destroying an actor arena, settle in-flight transfers and outstanding remote frees or move their obligations to a documented orphan-reclamation domain. A foreign pointer with an arbitrary deallocator must not be routed through a default arena destructor.

## Budget and reset invariants

Maintain disjoint accounting categories for live charged allocations, retained free capacity, reserved in-flight allocations and pending remote reclamation where the chosen allocator requires them. A quota on charged live payload alone cannot bound retained physical memory. Admission should reserve the charge before allocation, refund it on failure exactly once and transfer it without creating uncharged storage. A copy fallback may need simultaneous source and destination charges until ownership settles.

An arena checkpoint reset needs evidence that every affected object is dead or promoted, every host access lease has ended and every required destructor has run or been explicitly assigned a valid cleanup path. Bulk reset may be constant-time for the cursor but not for destructors, decommit or memory scrubbing. Reuse across security domains requires initialization and, where applicable, sanitization of retained storage before exposure. See [Paper 25](25-deterministic-reclamation.html) for the difference between logical retirement and physical release.

## Comparative research protocol

Replay the same recorded or synthetic lifetime trace against a general allocator and candidate actor-local strategies. Include short-lived parse buffers, long-lived state, variable message payloads, cross-worker frees, burst/idle cycles and failed allocation attempts. Keep compiler mode, correctness checks and workload semantics constant. Record useful live bytes, slot overhead, committed and reserved capacity, post-idle retained memory, allocation and reclamation latency, migration, page faults and end-to-end request percentiles. Compare process RSS only with the relevant runtime/OS configuration; it includes costs beyond the actor heap.

A small model should include two domains, two reusable slots, one outstanding external lease, one remote-free message and actor termination. Assert no wrong-allocator release, no double release, no reset with live references and no over-budget committed reservation. Deliberately remove generation validation and omit remote frees from the quota; require counterexamples. Follow with actual guest execution, failure injection and sanitizers where available. A sound allocation-size check and a clean stress run are different evidence from a proof of a concurrent free list. No universal performance or zero-GC claim follows.

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Measure allocation rate, fragmentation, high-water RSS, cross-thread frees, cache misses and p99. Stress exhaustion, stale handles, double free and actor termination. No universal zero-GC or custom allocator implementation claim.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 03](03-memory-ownership-and-zero-gc.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
