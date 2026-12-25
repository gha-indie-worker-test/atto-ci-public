---
layout: whitepaper
title: "Cross-Language Proxy Actors and Polyglot Computing"
permalink: /whitepapers/46-polyglot-proxy-actors.html
description: "An actor boundary can be a stable integration contract across languages without requiring shared memory."
---

# Cross-Language Proxy Actors and Polyglot Computing

**Technical Papers · Paper 46 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

An actor boundary can be a stable integration contract across languages without requiring shared memory.

## The AttoLang direction

Use typed versioned messages, explicit encoding, capability checks, deadlines and bounded in-flight requests. External processes retain their own memory and failure domains.

<figure class="wp-figure">
  <img src="/whitepapers/assets/46-polyglot-proxy-actors.svg" alt="Explicit foreign-language actor boundaries: AttoLang protocol; Proxy and ABI adapter; Foreign runtime or service. Validate representations; Reconcile errors and lifetimes." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/46-polyglot-proxy-actors.svg" aria-label="Open full-size SVG diagram for paper 46">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

An actor requests a calculation from a foreign-language library. A proxy converts the typed request into the library's accepted representation and maps the result back into the actor protocol. If the foreign library retains a callback, the proxy must keep its context alive until release. If the foreign call blocks, scheduling isolation may be necessary.

## Boundary definition

A proxy represents a foreign capability behind an actor protocol.

- **Design obligation:** Specify permitted operations, payload types and outcomes.
- **Failure mode:** A generic foreign handle may expose more authority than intended.
- **Proposed evaluation:** Test allowed and denied operations.


## Representation

Foreign types may differ in size, alignment, ownership and error conventions.

- **Design obligation:** Use a documented ABI or serialized protocol with validated conversions.
- **Failure mode:** Blind pointer or integer conversion can lose meaning or safety.
- **Proposed evaluation:** Round-trip boundary values and malformed inputs.


## Lifetime

Foreign code can retain memory or callbacks after the initiating call returns.

- **Design obligation:** Specify retention, release and ownership transfer explicitly.
- **Failure mode:** A proxy can free context while a callback remains live.
- **Proposed evaluation:** Exercise delayed callbacks and cancellation.


## Concurrency

Foreign runtimes and libraries may impose threading rules.

- **Design obligation:** Dispatch through the required execution context and serialize calls where necessary.
- **Failure mode:** Calling a thread-affine API from an arbitrary actor worker can fail.
- **Proposed evaluation:** Test parallel calls and required thread policy.


## Blocking work

A foreign call may block even if the proxy interface is asynchronous.

- **Design obligation:** Isolate blocking work or use supported nonblocking integration with bounded resources.
- **Failure mode:** A blocking call may monopolize the actor scheduler.
- **Proposed evaluation:** Run slow foreign work alongside unrelated actor requests.


## Error mapping

Foreign exceptions, status codes and failures need a precise mapping.

- **Design obligation:** Preserve meaningful errors and distinguish transport failure from business rejection.
- **Failure mode:** A generic success or failure can erase important outcomes.
- **Proposed evaluation:** Trigger representative foreign error paths.


## Cancellation

A caller may cancel before foreign work actually stops.

- **Design obligation:** Define whether cancellation is supported and reconcile late completion.
- **Failure mode:** Releasing resources immediately can race with continued foreign execution.
- **Proposed evaluation:** Cancel at initiation, execution and completion points.


## Process isolation

In-process FFI and external service proxies have different trust and failure domains.

- **Design obligation:** Use separate processes where stronger isolation is required.
- **Failure mode:** Native corruption can affect every co-located actor.
- **Proposed evaluation:** Compare process crash with recoverable foreign errors.


## Data transfer

Local adapters may move or copy buffers; remote adapters require portable encoding.

- **Design obligation:** Check domain compatibility, size and lifetime before claiming zero-copy.
- **Failure mode:** A process pointer is not valid in another address space.
- **Proposed evaluation:** Test large and small payload paths and inspect copied bytes.


## Versioning

Foreign libraries may change ABI, behavior and required capabilities.

- **Design obligation:** Pin compatible versions and verify adapter contracts on upgrade.
- **Failure mode:** An unchanged function name may conceal incompatible behavior.
- **Proposed evaluation:** Run historical contract cases with new library versions.


## Resource accounting

Foreign execution still consumes memory, CPU and external resources.

- **Design obligation:** Attribute usage and apply finite concurrency and queue limits.
- **Failure mode:** An unbounded proxy can overwhelm its foreign dependency.
- **Proposed evaluation:** Saturate calls and inspect resource and rejection outcomes.


## Evidence

Interop support requires actual foreign-runtime integration tests.

- **Design obligation:** Record foreign version, ABI, platform and executed positive and negative cases.
- **Failure mode:** A stub proxy test cannot demonstrate real FFI behavior.
- **Proposed evaluation:** Run end-to-end guest and foreign adapter tests for each target.

## Select an interoperability boundary explicitly

A proxy actor translates a defined protocol into a foreign runtime's operations. It need not imply shared memory or dynamic language loading. Choose the adapter boundary according to the required representation, trust, failure containment and latency.

| Boundary | Candidate integration | Principal obligations |
|---|---|---|
| Native in-process ABI | C-compatible or separately specified calling convention | Layout, lifetime, thread policy and unsafe code trust |
| Managed runtime integration | Host-language reference or qualified interop bridge | Reachability, ownership authority and runtime-specific exceptions |
| WebAssembly host interface | Validated linear-memory buffers or typed host imports | Bounds, capabilities and lifetime across calls |
| Separate process | Framed IPC with versioned encoding | Authentication, resource limits, disconnect and restart |
| Remote service | Typed transport protocol | Partial failure, authorization, deadline and settlement |

A native callback may run on a foreign thread. A managed object can remain reachable even after the guest's exclusive capability is revoked. A Wasm offset is not an unrestricted host pointer. The same logical actor protocol can be mapped to each environment only if the adapter preserves its semantics. The [compiler/runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) explicitly distinguishes guest-language semantics from backend representation.

A candidate proxy interface should name supported operations, request/response schema, allowed capabilities, concurrency and thread-affinity rules, ownership transfer policy, cancellation behavior and outcome mapping. Do not pass unrestricted foreign objects through a typed message simply because a host bridge can represent them. A trusted in-process library can still invalidate memory-safety assumptions; isolate untrusted native code in a stronger boundary where required.

## Worked example: a retained foreign callback

Suppose a guest actor allocates a request buffer and invokes a foreign library that returns immediately but retains a pointer and completion callback. The proxy must acquire a lifetime lease before submission, and record the operation identity and callback context. If submission fails, the lease is settled through the specified failure path. If it succeeds, returning from the initiating call does not end the foreign access.

When the caller cancels, the proxy may return a cancellation or uncertain outcome according to the contract, but it cannot free the buffer until the foreign API guarantees that no retained access remains. A delayed callback must validate its operation and generation, publish the result or reconcile cancellation through the proper execution context, and settle the lease exactly once. If the callback's executable code belongs to a retired generation, that generation must also remain alive. See [Paper 25](25-deterministic-reclamation.html) and [Paper 43](43-rolling-upgrades.html).

Exceptions and panics require explicitly supported boundary handling. Do not allow a foreign unwinding convention to cross an ABI that does not support it. Map documented status codes and exceptions into meaningful guest outcomes without inventing a successful business result for a transport failure. Process loss can be contained by an out-of-process proxy but leaves external effects potentially uncertain.

## Capacity, schema and numeric conversions

A hypothetical foreign lane allows 16 in-flight operations, each retaining at most 64 KiB of request storage. The request payload charge is at most 1 MiB under those assumptions, excluding responses, callback metadata and queues. If the upstream actor also buffers 128 requests of the same size, another 8 MiB may be retained. Bound both stages and blocked producers, rather than reporting only the active foreign-call limit. A caller's timeout must not automatically refund resources still retained by foreign work.

Conversions must preserve the intended meaning, not merely machine bits. A signed 64-bit integer cannot be blindly narrowed into a 32-bit result; reject or apply only the explicitly specified conversion. Validate variable-length fields and tags before constructing foreign views. A length-limited frame is insufficient if nested structures can trigger unbounded decoding or allocation. Version evolution must specify unknown-field handling, defaults, required fields and behavior of incompatible peers. A round trip through one implementation is weaker evidence than independently implemented encoder/decoder interoperability.

## Proposed cross-language qualification

Define a protocol corpus containing boundary numeric values, malformed encodings, valid and invalid capability scopes, thread-affine operations, retained callbacks and ambiguous completion. Exercise cancellation before submit, during execution and after foreign completion. Verify ownership on success and rejection, callback settlement, absence of duplicate cleanup, bounded outstanding work and consistent error categories. Deliberately free on logical cancellation, omit narrowing validation and invoke a thread-affine operation from an ineligible context as negative controls.

Use an independently built foreign adapter and actual compiled guest on each target that claims support. Record the ABI/schema and library revisions, execution context, sanitizer or race-tool coverage where applicable, copied bytes, error results and resource usage. A mock library can test a reference protocol but cannot establish real foreign-runtime behavior. See [Paper 20](20-location-transparent-actors.html) and [Paper 27](27-flattened-value-types.html).

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Test schema evolution, malformed input rejection, cancellation and delivery behavior across independently built SDKs.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 04](04-actor-runtime-and-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
