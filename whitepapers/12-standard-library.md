---
layout: whitepaper
title: "The AttoLang Standard Library"
permalink: /whitepapers/12-standard-library.html
description: "Portable contracts should precede platform adapters. A canonical library can expose collections, I/O, time and synchronization with explicit effects, ownership and typed failures."
---

# The AttoLang Standard Library

**Technical Papers · Paper 12 · Version 0.4 · 11 December 2026**  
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

## Core scope

A standard library establishes reusable contracts, not identical implementation machinery.

- **Design obligation:** Separate portable data types and algorithms from platform-specific adapters.
- **Failure mode:** A familiar API name may conceal different target semantics.
- **Proposed evaluation:** Run the same value-level fixtures on each backend.


## Collections

Arrays, lists, maps and sets have different ordering, mutability and performance properties.

- **Design obligation:** Specify indexing, equality, key semantics, iteration and ownership for each type.
- **Failure mode:** A map iteration order may be accidentally treated as guaranteed.
- **Proposed evaluation:** Test empty collections, duplicates, boundary indices and ordering.


## Option and result

Absence and recoverable failure should have explicit representations.

- **Design obligation:** Document constructors, transformations and error propagation with their exact contracts.
- **Failure mode:** Implicit null or exception conversions can erase meaningful outcomes.
- **Proposed evaluation:** Test mapping, chaining, early exit and invalid payload types.


## Text and bytes

Unicode text and arbitrary bytes are different domains.

- **Design obligation:** Specify encoding conversion, length units and invalid-input behavior.
- **Failure mode:** Treating bytes as characters can corrupt indexing or decoding.
- **Proposed evaluation:** Test multibyte sequences, invalid input and boundary lengths.


## Numeric operations

Arithmetic types need defined overflow, conversion and rounding behavior.

- **Design obligation:** Expose checked or other explicitly specified operations and avoid hidden widening assumptions.
- **Failure mode:** Different backends may inherit conflicting host overflow behavior.
- **Proposed evaluation:** Run boundary arithmetic and conversion fixtures independently.


## I/O contracts

File, console and network operations depend on platform facilities and permission policy.

- **Design obligation:** Distinguish synchronous and asynchronous APIs, cancellation and resource lifetime.
- **Failure mode:** A nominally asynchronous API can block a scheduler worker.
- **Proposed evaluation:** Exercise delayed I/O, cancellation, denial and cleanup.


## Time

Wall time, monotonic duration and timers have different meanings.

- **Design obligation:** Use monotonic clocks for elapsed time and specify timer behavior across suspension.
- **Failure mode:** Clock adjustments can produce invalid durations.
- **Proposed evaluation:** Inject wall-clock changes and compare monotonic timing.


## Concurrency

Channels, tasks and actors require precise admission and closure semantics.

- **Design obligation:** Specify ownership, bounded capacity, cancellation and terminal results.
- **Failure mode:** A library adapter may drop a rejected owned value.
- **Proposed evaluation:** Test send, close and cancellation interleavings.


## Capabilities

Platform-dependent services should require explicit authorization where applicable.

- **Design obligation:** Separate capability admission from service failure and document unsupported targets.
- **Failure mode:** An unavailable browser API could be mistaken for a successful no-op.
- **Proposed evaluation:** Run denied, unavailable and granted paths.


## Interoperability

Foreign libraries may impose different ABI and resource conventions.

- **Design obligation:** Use explicit adapters with validated types and ownership contracts.
- **Failure mode:** A host pointer or handle may outlive its valid domain.
- **Proposed evaluation:** Test invalid handles, lengths and callback lifetime.


## Versioning

Portable APIs need a compatibility and deprecation policy.

- **Design obligation:** Specify semantic changes, version constraints and migration guidance.
- **Failure mode:** A source-compatible change may alter ordering or error behavior.
- **Proposed evaluation:** Run historical fixtures against new library revisions.


## Conformance

A standard-library name is not evidence that every operation exists on every compiler.

- **Design obligation:** Maintain a per-target matrix with compile, guest-execution and negative-case receipts.
- **Failure mode:** Host-only tests may be incorrectly counted as language support.
- **Proposed evaluation:** Publish exact revisions, toolchains and observable outputs.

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

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Compare output, errors, resource cleanup and unsupported-operation diagnostics across targets.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 01](01-language-design.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
