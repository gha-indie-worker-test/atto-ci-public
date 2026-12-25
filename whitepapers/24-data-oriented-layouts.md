---
layout: whitepaper
title: "Data-Oriented Programming: AoS, SoA and AoSoA"
permalink: /whitepapers/24-data-oriented-layouts.html
description: "Choose memory layout for access patterns. Array of structures favors whole-record operations; structure of arrays favors field-wise scans; tiled hybrids trade between them."
---

# Data-Oriented Programming: AoS, SoA and AoSoA

**Technical Papers · Paper 24 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Choose memory layout for access patterns. Array of structures favors whole-record operations; structure of arrays favors field-wise scans; tiled hybrids trade between them.

## The AttoLang direction

Define logical field semantics independently of physical layout; preserve alignment, initialization, owner lifetime and checked index arithmetic across layout changes.

<figure class="wp-figure">
  <img src="/whitepapers/assets/24-data-oriented-layouts.svg" alt="Choosing a data layout: AoS: records together; SoA: fields together; AoSoA: tiled fields. Whole-record access; Dense scans and vector lanes." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/24-data-oriented-layouts.svg" aria-label="Open full-size SVG diagram for paper 24">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Scope and worked example

Consider a particle system with position, velocity, mass and ID. A simulation step touches positions and velocities, but a lookup by ID retrieves an entire particle. These operations favor different layouts. A tile of sixteen particles is an illustrative option, not a universal optimum; the correct width depends on the target and measured workload.

## Access pattern

AoS groups the fields of a record; SoA groups one field across many records.

- **Design obligation:** Choose the layout for the dominant operation and retain a semantic row identity.
- **Failure mode:** Reading only one field can fetch unrelated bytes from AoS; reading all fields from SoA can require multiple streams.
- **Proposed evaluation:** Compare whole-record lookup and single-field scan with identical data.


## Tiled storage

AoSoA groups fixed-size tiles of records into field arrays.

- **Design obligation:** Choose tile width using target vector width and cache behavior; mask unused lanes.
- **Failure mode:** A final partial tile can accidentally expose nonexistent records.
- **Proposed evaluation:** Test every remainder size from zero through tile width minus one.


## Parallel arrays

A SoA row exists only when every participating field has its corresponding element.

- **Design obligation:** Append or remove all fields coherently; validate length and index correspondence.
- **Failure mode:** Allocation failure midway through append may corrupt correspondence.
- **Proposed evaluation:** Inject allocation failure at every field append and verify prior state.


## Stable identifiers

Compacting dense storage changes physical row indices.

- **Design obligation:** Maintain a stable logical key or explicitly invalidate physical indices.
- **Failure mode:** A cached index can silently refer to a different entity after removal.
- **Proposed evaluation:** Delete and compact rows while checking identity-based lookups.


## Borrowed views

Field and row views may alias the same storage.

- **Design obligation:** Require compatible borrows and prohibit resize while invalidating views remain live.
- **Failure mode:** A field view can survive relocation of the backing array.
- **Proposed evaluation:** Check stale views and overlapping mutable access as negative fixtures.


## Alignment

Vector loads may require or benefit from alignment on some targets.

- **Design obligation:** Use target-aware offsets and legal unaligned operations; never assume a universal cache line.
- **Failure mode:** Packed structures may cause misaligned accesses or extra instructions.
- **Proposed evaluation:** Inspect ABI layout and run aligned and misaligned test cases.


## Vectorization

Unit-stride fields can expose vectorization opportunities.

- **Design obligation:** Retain scalar tail handling and preserve numeric semantics including overflow and rounding.
- **Failure mode:** An aggressive reassociation may change floating-point results.
- **Proposed evaluation:** Compare vector and scalar outputs under the declared numeric mode.


## Partitioned work

An actor may own a range or tile of a collection.

- **Design obligation:** Disjoint mutable partitions must not overlap; combine reductions using a specified order.
- **Failure mode:** A miscomputed partition end can introduce a race or skipped record.
- **Proposed evaluation:** Exercise uneven partitions and compare with a serial reference.


## External representations

In-memory field placement is not a portable serialization format.

- **Design obligation:** Use versioned semantic encoding with checked offsets and lengths.
- **Failure mode:** Blindly serializing padding or pointers leaks data or produces invalid values.
- **Proposed evaluation:** Round-trip across target representations and reject malformed offsets.


## Sparse updates

Dense scans are not always the dominant workload.

- **Design obligation:** Compare tombstones, indexed rows and compaction for high-churn data.
- **Failure mode:** Tombstones can accumulate and make every scan expensive.
- **Proposed evaluation:** Measure scan cost and reclamation cost as deletion rate increases.


## Cost model

Layout conversion, allocation, alignment and fragmentation consume resources.

- **Design obligation:** Count useful bytes and total bytes moved; include conversion in end-to-end timing.
- **Failure mode:** A faster inner loop can lose overall after expensive conversion.
- **Proposed evaluation:** Sweep collection sizes and operation mixes including conversion.


## Verification

Layout lowering must preserve the language's ownership and field-access contract.

- **Design obligation:** Require positive and negative guest fixtures for each declared backend.
- **Failure mode:** A host-only vector benchmark does not demonstrate AttoLang lowering.
- **Proposed evaluation:** Compare scalar oracle, memory checks and target-specific ABI receipts.

## Logical records, physical layout and ownership

A collection of N logical records can be represented by a sequence of complete records (AoS), by one sequence per field (SoA), or by a sequence of tiles containing field arrays (AoSoA). The semantic row identity is independent of these choices. An implementation must preserve field types, initialization, logical length, ownership and required effects. It cannot make padding, inactive lanes or unused capacity observable as additional records.

For an illustrative fixed-width record containing four 32-bit fields, assume no padding, a 64-byte cache line, contiguous aligned arrays and a cold sequential scan of only one field over 1,024 records. An AoS representation occupies 16,384 bytes, and accessing the selected field touches 256 distinct cache lines. A contiguous SoA field occupies 4,096 bytes and touches 64 lines. This is a count of distinct lines under the assumptions, not a prediction of measured traffic, bandwidth or speedup. Prefetch, cache residency, vectorization, write allocation and other concurrent streams affect actual behavior. A full-record scan may require all four SoA streams; for random lookup, AoS can reduce the number of independently addressed lines.

For AoSoA with tile width W, map logical index i to tile floor(i/W) and lane i modulo W. Each tile contains W slots per field. The final tile can contain fewer than W logical rows. For N = 19 and W = 8, the three tiles contain 8, 8 and 3 valid lanes; the remaining five lanes cannot be treated as logical values. A masked vector operation or scalar remainder loop must avoid invalid reads, stores and destructor execution. Computing a tile offset requires checked size and alignment calculations before allocation.

| Workload | Candidate layout | Important caveat |
|---|---|---|
| Random whole-record lookup | AoS | Padding and cold fields may inflate footprint |
| Dense single-field reduction | SoA | Other field accesses may require additional streams |
| Vectorized multi-field kernel | AoSoA | Tile width, tail masking and alignment matter |
| Sparse mutation and deletion | Indexed dense or segmented storage | Compaction invalidates physical row indices |
| Actor-owned partition processing | Disjoint contiguous tiles | Partitioning must respect mutable ownership |

## Transactional row changes

Consider a collection with four field arrays and a logical length of ten. Appending a row might grow two arrays before a third allocation fails. Exposing length eleven before every field initializes makes a nonexistent row accessible. A candidate protocol reserves sufficient storage in every array, initializes each field under a partial-initialization ledger, then publishes the new logical length exactly once. Failure rolls back initialized fields and unpublished storage according to their ownership contract. Reallocation must not invalidate live borrows; a successful reserve can change internal capacity without changing the logical rows.

Removal by swapping the last row into a hole changes every participating field and the logical-ID mapping coherently. A cached physical row index is not a stable entity identity. Use a stable key or an explicitly versioned handle, with a defined exhaustion or reuse policy. Mutable field views may be disjoint by field or by range, but the proof must cover actual referents and any overlapping row view. Concurrent resizing requires a separate synchronization contract.

## Vector kernels and partition equivalence

A parallel partition of N logical rows across P workers can use adjacent half-open ranges determined by floor(kN/P) for k from zero through P. Checked arithmetic or an overflow-safe formulation is needed for intermediate multiplication. For N = 11 and P = 3, the boundaries are 0, 3, 7 and 11: every row appears exactly once. Partition ownership includes writable fields, any shared metadata, and the reduction result. Independent rows do not imply independent updates to a shared index or aggregate.

Vector lowering must respect the declared numeric profile. Floating-point reassociation can change rounding and signed-zero behavior; checked integer lanes must preserve the specified failure and effect ordering, not just produce equivalent successful values. A scalar reference with identical semantic inputs is the starting oracle. See [Paper 34](34-safe-arithmetic.html) and [Paper 35](35-translation-validation.html).

## Proposed verification and measurement

Exhaustively model a tiny collection with three rows, two fields and two competing views. Explore append, partial failure, removal, compaction, view release and resize. Assert equal logical field lengths, stable key mapping, no invalid live view and exact cleanup. Mutate publication before the final field initializes, omit one field during compaction, and allow overlapping mutable ranges. Require a witness for each defect.

Benchmark equivalent guest kernels across layouts, sweeping sizes below and above the measured cache working-set thresholds, random versus sequential access, mutation rate, vector tails and partition counts. Include conversion, allocation and reclamation in total cost. Record useful bytes, actual storage, instructions, available cache counters and latency distributions. The [pinned runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) motivates backend-independent semantics; layout control and vectorization need separately qualified target evidence. See [Paper 51](51-avoid-cpu-cache-thrashing.html) for cache-specific methodology.

## Research acceptance boundary

The experiments above are proposed rather than executed results. A report must identify workload, target, toolchain, source revision, expected observable outcomes and actual execution receipts. A successful experiment on one backend does not establish parity.

## What would establish the claim?

Compare scan and random access, vectorization, memory footprint and identical logical results.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 03](03-memory-ownership-and-zero-gc.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
