---
layout: whitepaper
title: "Flattened Value Types and Zero-Copy Data Structures"
permalink: /whitepapers/27-flattened-value-types.html
description: "Indirection and boxing can make small values expensive. Flat storage can reduce allocations and pointer chasing."
---

# Flattened Value Types and Zero-Copy Data Structures

**Technical Papers · Paper 27 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Indirection and boxing can make small values expensive. Flat storage can reduce allocations and pointer chasing.

## The AttoLang direction

Define target-specific alignment, padding, layout and ABI; permit inline storage only where ownership and representation constraints hold. Zero-copy transfer requires compatible lifetimes and representations.

<figure class="wp-figure">
  <img src="/whitepapers/assets/27-flattened-value-types.svg" alt="Flattened products and portable transport: Nested fields; Inline or indirect representation; Validated owned buffer. Native layout is target-specific; Wire format is semantic." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/27-flattened-value-types.svg" aria-label="Open full-size SVG diagram for paper 27">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Scope and worked example

A telemetry record containing a timestamp, sensor ID and integer reading may be represented contiguously. A batch can move by transferring ownership of its buffer when the receiving domain permits it. Adding a variable-length label changes the layout problem: it needs a separate allocation, offset or validated representation. A native pointer is not a portable wire value.

## How other languages flatten values

- **Field order and padding.** C and C++ lay fields out in declaration order with padding for alignment. Rust's default `repr(Rust)` is free to reorder fields to reduce padding, and `#[repr(C)]` fixes the C order for FFI.
- **C# structs** are value types stored inline in arrays and other objects. `Span<T>` and `ref struct` give bounds-checked views of memory without copying or allocating.
- **Java's Project Valhalla** adds value classes, which have no identity and can be flattened into arrays and fields. JEP 401 (value classes and objects) is in preview in early-access builds; flattening is a JVM optimisation, not a guaranteed layout.
- **Zero-copy formats.** FlatBuffers and Cap'n Proto let a reader access fields directly in the received bytes. Both bound the work done on untrusted input: Cap'n Proto's default reader limits are 64 MiB of traversal and a nesting depth of 64, and FlatBuffers has a verifier with depth and table limits. rkyv does the same for Rust types, with an optional validation pass (`bytecheck`).
- **Apache Arrow** fixes a columnar layout that several languages share without copying ([Paper 24](24-data-oriented-layouts.html)).

The lesson is that zero-copy access to bytes that come from outside the process must go through a validator with explicit limits.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Value semantics | Choose representation without changing field access, equality or observable effects. | Changing storage can change observable identity or destruction behavior. | Compare legal representations against a semantic reference. |
| Alignment and padding | Calculate offsets with checked arithmetic and avoid exposing padding. | Uninitialized padding can leak unrelated bytes. | Test layouts and serialization independently. |
| Tagged sums | Interpret only the active variant and validate external tags. | An invalid tag may expose a nonexistent field. | Generate every variant plus invalid discriminants. |
| Recursive values | Introduce legal indirection for recursive or dynamic portions. | Blind flattening can produce impossible size calculations. | Compile recursive examples and test bounded representation. |
| Nested ownership | A move transfers its owned fields and preserves borrowed-field restrictions. | A partial move can leave an invalid destructor path. | Test field moves, partial initialization and cleanup. |
| Views | Check bounds and keep the backing buffer valid until all views expire. | Resizing or freeing storage can invalidate a live view. | Exercise resize and release with outstanding borrows. |
| Zero-copy conditions | Require compatible storage domains, lifetime and mutation authority. | A receiving actor may access freed or concurrently mutated data. | Test sender termination after transfer and reject conflicting aliases. |
| Foreign ABI | Validate calling convention, field layout, alignment and representation. | Foreign code may interpret an offset incorrectly. | Use target-specific ABI fixtures with known values. |
| Wire representation | Version schemas and validate byte order, lengths and offsets. | Process pointers and unchecked lengths are not portable. | Round-trip across targets and reject invalid encodings. |
| Variable-length fields | Validate every offset and total byte count before constructing a view. | Integer overflow may bypass a naive bounds check. | Exercise maximum lengths and malformed offsets. |
| Trade-offs | Measure allocation count, bytes moved and cache behavior. | Flattening a large rarely read value may reduce performance. | Compare small products, large products and shared immutable values. |
| Evidence | Test every active variant, invalid input and ownership path on each backend. | A byte-identical host example is not proof of cross-backend support. | Preserve guest results and ABI receipts for exact revisions. |

## Representation is not semantics

A logical product containing a timestamp, sensor identifier and reading can use an inline native layout, a managed representation, separate field arrays or a portable byte encoding. These representations need not have identical offsets or alignment. The semantic contract governs which fields exist, their values, equality, ownership and destruction; a target ABI governs machine-level interaction. A wire schema governs transport independently of both.

Assume an illustrative native ABI with 8-byte alignment for a 64-bit field and 4-byte alignment for 32-bit fields. A record containing a 64-bit timestamp followed by two 32-bit fields can occupy 16 bytes with offsets 0, 8 and 12. If the same ABI lays out a 32-bit field, then the timestamp, then another 32-bit field in declaration order, it can occupy 24 bytes because of internal and trailing padding. These are hypothetical layouts, not asserted AttoLang ABI rules. A compiler can reorder fields only where the source and interoperability contract permit it. Serializing native padding can disclose uninitialized bytes; transmitting pointers exposes process-specific addresses rather than values.

For a tagged sum, compute sufficient alignment and size for the tag and all permitted active payloads using checked arithmetic. The destructor and field access must dispatch only on a valid active variant. An optimization such as niche encoding needs a proof that the chosen invalid representation cannot be a valid payload and that foreign or wire inputs are validated. Recursive products require finite representation through indirection or another bounded encoding.

## A zero-copy eligibility contract

Zero-copy is meaningful only relative to a stated boundary. Passing an owned buffer between in-process actors without copying its bytes is different from avoiding copies in the network stack, a browser boundary, or storage. Validation can still traverse the entire buffer. An implementation that cannot satisfy the conditions may use a safe copy or reject an unsupported transfer as specified.

| Condition | Required witness or policy |
|---|---|
| Compatible backing storage | Both domains can access the representation and release it correctly |
| Valid lifetime | Receiver or shared owner outlives every access |
| Mutation authority | Exclusive handoff or immutable/synchronized sharing |
| Valid representation | Alignment, bounds, tags, schema and byte order checked |
| Resource accounting | Destination accepts the charge; failure disposition is explicit |
| External access | Outstanding host/device leases remain valid through transfer |

A successful exclusive handoff must revoke sender authority; it does not necessarily relocate physical pages. A rejected transfer must preserve the contractually designated owner. A receiver cannot infer ownership merely from possession of an address. A buffer containing borrowed references to a sender's frame cannot become independently owned by transferring its outer handle. See [Paper 25](25-deterministic-reclamation.html) and [Paper 52](52-custom-heap-allocations.html).

## Worked example: validated offset-based views

Consider a hypothetical byte schema with a fixed 16-byte header and a variable-length label in a buffer of length B. Decode the header only after establishing B is at least 16. Suppose it contains an unsigned offset O and length L. Require O at least 16, O no greater than B, and L no greater than B minus O. The subtraction form avoids overflowing O + L before the comparison. If the label represents text, validate the required encoding; byte bounds alone do not establish valid text. Typed views also require the declared alignment or legal unaligned decoding.

If B = 64, O = 60 and L = 4, the range is valid under this simplified schema. O = 60 and L = 8 is invalid. A maximum-width offset designed to wrap when added to L must be rejected before any pointer arithmetic. A view carries the buffer's lifetime and range authority; resizing, freeing or moving the backing storage is not legal while an incompatible live view survives. Validation at one instant is insufficient if an untrusted producer can subsequently modify the header or payload. Use immutable backing, an exclusive transfer, synchronization or a defensive copy.

## Translation and ABI verification

A backend-independent oracle should compare logical field values, active variants, errors, destruction order and ownership transitions. Separate tests inspect the actual target ABI when native interoperability is claimed. A managed reference and a native pointer can represent the same logical value without being interchangeable bytes. An FFI adapter needs explicit calling convention, representation, lifetime and deallocator requirements.

Propose a bounded model of two domains, one buffer, two views and one transfer operation. Explore admission, rejection, sender termination, resize, external lease completion and disposal. Assert no stale read, no duplicate cleanup and no unauthorized write. Negative controls remove a range check, allow sender mutation after exclusive handoff, accept an invalid sum tag and free storage while a view remains live. Require independent detection rather than merely checking that well-formed buffers work.

Measure actual bytes copied at each named boundary, validation time, allocations, retained bytes, locality and end-to-end guest latency. A no-copy path may be slower than copying into a local compact representation. The [compiler/runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md#5-ownership-and-allocation-across-managed-and-native-runtimes) provides the semantic design context; neither this paper nor an ABI sketch qualifies a particular backend.

## Evidence status

Check size, alignment, aliasing, moves and native loads/stores across qualified targets. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 03](03-memory-ownership-and-zero-gc.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

