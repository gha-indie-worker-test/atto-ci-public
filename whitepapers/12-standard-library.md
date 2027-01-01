---
layout: whitepaper
title: "The AttoLang Standard Library"
permalink: /whitepapers/12-standard-library.html
description: "Portable contracts should precede platform adapters. A canonical library can expose collections, I/O, time and synchronization with explicit effects, ownership and typed failures."
---

# The AttoLang Standard Library

**Technical Papers · Paper 12 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Portable contracts should precede platform adapters. A canonical library can expose collections, I/O, time and synchronization with explicit effects, ownership and typed failures.

## The AttoLang direction

Separate pure algorithms from host capabilities; require bounded resource semantics and identical observable results on supporting targets.

<figure class="wp-figure">
  <img src="/whitepapers/assets/12-standard-library.svg" alt="Portable library contracts and target capabilities: Portable core APIs; Explicit capability interfaces; Target adapters. Common semantics; Per-backend availability." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/12-standard-library.svg" aria-label="Open full-size SVG diagram for paper 12">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A portable application parses a configuration value, transforms a collection and sends the result to an actor. These operations should use documented portable core contracts. Reading a file, creating a socket or accessing browser storage instead depends on target capabilities. The proposed library should make the difference visible in types, error contracts and capability requirements.

## How other languages structure their standard libraries

- **Rust** splits its library into `core` (no allocation, no OS), `alloc` (heap collections) and `std` (threads, files, networking). A `#![no_std]` crate can run on bare metal with only `core`. That layering is the clearest precedent for separating pure algorithms from host capabilities.
- **Go** ships a large standard library with everything included (an HTTP server, TLS, JSON) and a strong compatibility promise (Go 1 compatibility). Portability comes from build tags and `GOOS`/`GOARCH` files, not from capability types.
- **WASI** (WebAssembly System Interface) makes host access capability-based. A component gets only the handles it is given, such as a pre-opened directory or a socket, and interfaces are described in WIT. WASI 0.2 (January 2024) introduced the component-model interfaces. Atto's Wasm targets would map library capabilities onto these.
- **Swift** treats `String` as a sequence of extended grapheme clusters, so `"é".count` is 1 whether it is stored precomposed (U+00E9) or decomposed (`e` + U+0301). Rust and Go index strings by byte. The choice changes observable results, which is why Atto must specify it per API.
- **Java** collections throw on misuse at runtime (`ConcurrentModificationException`, or `UnsupportedOperationException` for immutable views). Atto aims to reject the equivalent cases at compile time where the type system allows.

Atto's plan is a shared standard library, written in Atto itself in atto-common-source and organised as `core`, `alloc` and `std`. Every backend compiles it, and host adapters are kept separate. The deployment modules are an early example: `stdlib/core/deploy_route.atto`, `canary_control.atto` and `deploy_receipt.atto` run as compiled guest code and are checked against the same test vectors on several backends ([Paper 69](69-rapid-actor-deployment.html)). Each shared unit is meant to have a guest program that real compilers build and run (atto-common-source #582); many units have one so far, but not all.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Core scope | Separate portable data types and algorithms from platform-specific adapters. | A familiar API name may conceal different target semantics. | Run the same value-level fixtures on each backend. |
| Collections | Specify indexing, equality, key semantics, iteration and ownership for each type. | A map iteration order may be accidentally treated as guaranteed. | Test empty collections, duplicates, boundary indices and ordering. |
| Option and result | Document constructors, transformations and error propagation with their exact contracts. | Implicit null or exception conversions can erase meaningful outcomes. | Test mapping, chaining, early exit and invalid payload types. |
| Text and bytes | Specify encoding conversion, length units and invalid-input behavior. | Treating bytes as characters can corrupt indexing or decoding. | Test multibyte sequences, invalid input and boundary lengths. |
| Numeric operations | Expose checked or other explicitly specified operations and avoid hidden widening assumptions. | Different backends may inherit conflicting host overflow behavior. | Run boundary arithmetic and conversion fixtures independently. |
| I/O contracts | Distinguish synchronous and asynchronous APIs, cancellation and resource lifetime. | A nominally asynchronous API can block a scheduler worker. | Exercise delayed I/O, cancellation, denial and cleanup. |
| Time | Use monotonic clocks for elapsed time and specify timer behavior across suspension. | Clock adjustments can produce invalid durations. | Inject wall-clock changes and compare monotonic timing. |
| Concurrency | Specify ownership, bounded capacity, cancellation and terminal results. | A library adapter may drop a rejected owned value. | Test send, close and cancellation interleavings. |
| Capabilities | Separate capability admission from service failure and document unsupported targets. | An unavailable browser API could be mistaken for a successful no-op. | Run denied, unavailable and granted paths. |
| Interoperability | Use explicit adapters with validated types and ownership contracts. | A host pointer or handle may outlive its valid domain. | Test invalid handles, lengths and callback lifetime. |
| Versioning | Specify semantic changes, version constraints and migration guidance. | A source-compatible change may alter ordering or error behavior. | Run historical fixtures against new library revisions. |
| Conformance | Maintain a per-target matrix with compile, guest-execution and negative-case receipts. | Host-only tests may be incorrectly counted as language support. | Publish exact revisions, toolchains and observable outputs. |

## A portable contract with explicit capability profiles

A standard library can be divided into a deterministic semantic core, resource-owning abstractions, and adapters for external facilities. The core specifies values, algorithms, equality, iteration and typed failures. The adapter layer specifies which operations require authority or platform support. A target can implement a core operation using a different physical representation without changing its observable contract. Conversely, a familiar API name does not justify substituting a different failure or ordering policy.

| Library domain | Portable obligation | Target-dependent dimension |
|---|---|---|
| Collections | Value semantics, index and key rules, ownership | Allocation and layout |
| Text and bytes | Encoding and length units, validation | Vectorized or scalar implementation |
| Numeric operations | Defined overflow, rounding and conversion | Instruction selection |
| Tasks and channels | Admission, completion and cleanup outcomes | Scheduler and host integration |
| Time | Clock kind, duration arithmetic and timer contract | Resolution and availability |
| External I/O | Authority, errors and resource disposition | OS, browser or embedded adapter |

Define an explicit supported profile for every target. A missing host capability must not silently become an empty result or successful no-op. Permission denied, unsupported operation and transient service failure can require different recovery. The contract should specify whether unsupported use is rejected during compilation, adapter construction or operation execution; the appropriate boundary depends on the feature.

## Worked example: parse, transform, send

Suppose a configuration contains an optional limit and a list of numeric values. A pure decoder distinguishes malformed input from a well-formed missing field. A default is applied only to absence where the schema permits it, not to an invalid number. A checked transformation computes a new list and fails without exposing partially initialized values. Sending the resulting owned payload to another actor then introduces a separate admission contract.

This example illustrates the difference between Option-style absence and Result-style recoverable error. A combinator must preserve the relevant error and evaluation behavior rather than discard failure or execute a later stage after an early exit. Exact syntax and API names belong to the versioned language and library specifications, not this pseudocode. Suspension and external effects must remain visible under the selected language contract. A pure transformation cannot implicitly perform filesystem or network access to resolve a missing value.

A rejected send must leave ownership or disposal in the state prescribed by its contract. A successful admission does not establish completion of the receiving handler. If a library wrapper changes either condition, it changes the observable protocol even when its return value appears convenient.

## Resource and representation contracts

For a text operation, distinguish byte length, Unicode scalar count and user-visible grapheme boundaries. As an example, the UTF-8 encoding of U+00E9 occupies two bytes but represents one scalar value; a decomposed sequence may have a different scalar count while appearing similar. Specify normalization and equality only where the API promises them. A byte-buffer operation should not implicitly reinterpret arbitrary bytes as valid text.

A bounded collection must validate requested capacity using checked size and alignment calculations. Insertion failure must preserve the stated logical state and settle partially initialized elements. A library operation that retains an asynchronous host resource needs a lifetime and settlement contract independent of logical cancellation. See [Paper 25](25-deterministic-reclamation.html) and [Paper 27](27-flattened-value-types.html).

## Qualification by observable contract

Build a shared fixture registry with stable case identities, language and library revisions, target profile, expected output or diagnostic, failure class and resource obligations. Include empty and boundary collections, invalid UTF-8, arithmetic overflow, permission denial, unsupported adapters, cancellation and queue closure. Test successful and rejected ownership transfers; a negative case should verify that prohibited behavior is rejected without a usable artifact where compile-time rejection is required.

For example, deliberately weaken a bounds guard, replace a malformed-input error with absence, omit cleanup after partial initialization or make a denied capability return success. Independent tests should detect each mutation. Compare actual guest outcomes rather than host-language implementations alone. Keep performance measurements separate: throughput gains cannot excuse changed error semantics.

The [browser compiler contract](https://github.com/atto-lang/atto-lang.github.io/blob/5bd4713ab7aa209f5ae35f9a56ace239164c10d2/play/docs/COMPILER_CONTRACT.md) is a concrete example of why the library profile and executable feature subset must be recorded independently. A shared library name does not establish support on all compilers. See [Paper 30](30-correct-by-construction.html) and [Paper 35](35-translation-validation.html).

## Evidence status

Compare output, errors, resource cleanup and unsupported-operation diagnostics across targets. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 01](01-language-design.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

