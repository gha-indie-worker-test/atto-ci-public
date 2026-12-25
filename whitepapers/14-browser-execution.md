---
layout: whitepaper
title: "AttoLang in the Browser"
permalink: /whitepapers/14-browser-execution.html
description: "The browser is a useful constrained target, not a proof of the entire language. WebAssembly and Web Workers offer distinct execution and communication boundaries."
---

# AttoLang in the Browser

**Technical Papers · Paper 14 · Version 0.4 · 11 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

The browser is a useful constrained target, not a proof of the entire language. WebAssembly and Web Workers offer distinct execution and communication boundaries.

## The AttoLang direction

Use a documented guest ABI, bounded message transport and explicit host capabilities. Workers are not an operating-system security sandbox.

<figure class="wp-figure">
  <img src="/whitepapers/assets/14-browser-execution.svg" alt="Browser compiler and isolated guest execution: Source editor; Browser-hosted compiler; Guest Wasm and capabilities. Compiler execution is distinct; Guest support is subset-specific." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/14-browser-execution.svg" aria-label="Open full-size SVG diagram for paper 14">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

In a browser playground, a user supplies source text to a browser-hosted compiler. The compiler may emit a separate WebAssembly guest module for supported programs. A successful compiler invocation is not itself guest execution; the emitted module must be instantiated and its observable output checked. Browser services such as fetch and storage require explicitly mediated capabilities.

## Execution layers

A browser-hosted compiler and its emitted guest module are different artifacts.

- **Design obligation:** Track compiler identity, guest identity and ABI separately.
- **Failure mode:** A compiler demo may display success without actually running the guest.
- **Proposed evaluation:** Instantiate emitted modules and compare return or stdout with an oracle.


## Language subset

A browser compiler may intentionally support only part of the language.

- **Design obligation:** Document accepted constructs and diagnostics for unsupported forms.
- **Failure mode:** A syntax preview can be mistaken for executable support.
- **Proposed evaluation:** Run explicit positive and negative source fixtures.


## Worker lifecycle

Browser workers can keep expensive compilation or execution off the UI thread.

- **Design obligation:** Define initialization, message protocol, cancellation and termination.
- **Failure mode:** An unresponsive worker can leave a stale job marked running.
- **Proposed evaluation:** Cancel and replace a worker during a bounded test.


## Memory model

WebAssembly memory has explicit bounds and target-specific growth behavior.

- **Design obligation:** Validate shared views and resource limits; distinguish allocation from reclamation.
- **Failure mode:** A growable memory view may become stale after growth.
- **Proposed evaluation:** Test memory growth, invalid ranges and exhaustion.


## Actor semantics

Worker-based actors are one possible target implementation.

- **Design obligation:** Specify message encoding, admission, completion and lifecycle for the supported subset.
- **Failure mode:** A worker-per-actor design does not imply native runtime parity.
- **Proposed evaluation:** Run multiple actors with positive and negative communication fixtures.


## Capabilities

Browser networking and storage are mediated by host APIs and origin policy.

- **Design obligation:** Expose only the approved capability contract to guests and handle denial explicitly.
- **Failure mode:** A guest may assume a native filesystem or unrestricted socket exists.
- **Proposed evaluation:** Test permitted, denied and unavailable browser services.


## Isolation boundary

WebAssembly and worker separation have defined limits.

- **Design obligation:** Do not treat a worker as an independent OS sandbox or complete tenant-security boundary.
- **Failure mode:** A host integration can expose excessive authority despite guest memory isolation.
- **Proposed evaluation:** Audit capability interfaces and run denial fixtures.


## Resource limits

Compilation and guest execution consume memory, time and browser resources.

- **Design obligation:** Bound input, output, workers and operation duration as appropriate.
- **Failure mode:** A long-running guest can degrade page responsiveness.
- **Proposed evaluation:** Exercise resource limits and confirm clean cancellation.


## I/O and async

Browser operations often complete asynchronously and can fail due to policy or connectivity.

- **Design obligation:** Model request lifetime, cancellation and terminal error distinctly.
- **Failure mode:** A cancelled operation may still produce a late callback.
- **Proposed evaluation:** Test delayed completion after cancellation.


## Portability

Browser, Node and native targets can have different available facilities.

- **Design obligation:** Keep portable language semantics distinct from target-specific adapters.
- **Failure mode:** An executable browser subset may be advertised as full language support.
- **Proposed evaluation:** Compare shared fixtures while recording unsupported capabilities.


## Artifact provenance

A public compiler binary is part of a release with specific source and toolchain identity.

- **Design obligation:** Record digest, ABI, supported subset and guest test results.
- **Failure mode:** A changed compiler artifact may invalidate earlier execution receipts.
- **Proposed evaluation:** Verify exact artifact identity before reproducing tests.


## Evidence

A browser release needs real guest execution and browser integration checks.

- **Design obligation:** Separate compilation, module validation, execution and UI behavior in reports.
- **Failure mode:** Simulated output or a host-only test cannot establish guest semantics.
- **Proposed evaluation:** Use exact-revision Node and real-browser guest receipts where applicable.

## Source-inspected browser compiler baseline

The [playground compiler contract at the pinned site revision](https://github.com/atto-lang/atto-lang.github.io/blob/5bd4713ab7aa209f5ae35f9a56ace239164c10d2/play/docs/COMPILER_CONTRACT.md) describes a Rust compiler built for Wasm32 and executed inside a browser Worker. It emits a separate guest WebAssembly module that another disposable Worker executes. Compiler execution, guest module validation, guest execution and UI rendering are distinct steps. This is not a browser-hosted LLVM process or a server compiling the user's source.

The contract names compiler ABI 2 and guest ABI atto.browser.guest.v2, and identifies the candidate compiler source commit 619d450ab10077a85c9123cfb0b3564e2a967603. It records a reproducible candidate size of 2,078,928 bytes and a pinned digest. These are source-reported historical artifact receipts, not fresh builds or live deployment checks performed for this paper.

The same document records 25 executable examples out of 62 language previews for that pin, with exact stdout and return oracles. The other examples are not thereby executable. In particular, the documented pin does not establish general actor-to-actor source messages or resumable suspensions. The historical trap example returns Option, while the newer canonical Result contract is preview-only in that baseline. A UI label or changed receipt cannot make the older binary conform to a new semantic contract.

| Boundary | Evidence required |
|---|---|
| Compiler artifact | Exact bytes, approved digest and source/toolchain identity |
| Compile result | Accepted source or specified diagnostic; emitted guest identity |
| Guest execution | Actual instantiation and expected return/output/failure |
| Host adapter | Authorized imports, bounded resources and cancellation contract |
| Publication | Protected release and live postflight for the actual served bytes |

## Isolation and resource lifetime

The pinned document describes a tenant Worker with separate WebAssembly instances and linear memories for actor instances. Separate memories provide a different boundary from allocating several arenas inside one instance. Neither design alone provides complete OS-grade isolation between mutually hostile tenants. Host imports, shared browser-origin capabilities, scheduler behavior and the Worker termination boundary remain relevant.

A synchronous runaway invocation can force termination of its Worker, affecting other actors sharing that Worker. Compiler-managed suspended continuations would need separately qualified lifetime, stack bounds and resumption behavior. A Worker boundary does not automatically implement an actor mailbox, and an asynchronous JavaScript wrapper cannot make unsupported guest suspension semantics correct.

Consider an adapter retaining a typed view of Wasm linear memory across an operation that can grow memory. The old view may be detached or otherwise cease to represent the intended current range depending on memory type and host behavior. Reacquire and validate the view under the actual memory contract; never use a stale range as proof of validity. For offset O, length L and current memory size B, establish O ≤ B and L ≤ B − O before access. Also validate encoding, schema and resource budget where appropriate.

## Cancellation and transport qualification

A compile or execute request should carry a unique job identity and generation. If a Worker is terminated and replaced, delayed messages from its prior generation must not overwrite the new job's output. A timeout is an observation, not proof that a host-side external effect did not occur. For APIs with external work, reconcile completion and cancellation independently of guest Worker lifetime.

Propose a test corpus that forces compile rejection, malformed guest imports, invalid buffer ranges, stale job results, oversized payloads, memory exhaustion and Worker replacement. Require exact-output guest oracles on successful programs and no usable artifact for the specified compile-rejection cases. Mutate the artifact digest, omit the generation check or label a syntax-only example executable to test the admission gates.

Measure compiler download, initialization, compile latency, guest startup, execution, peak memory and message transfer separately. Compare actual browser engines and target profiles rather than inferring all-browser support from a Node-only fixture. Keep source-inspected historical receipts distinct from current guest execution and live publication. See [Paper 05](05-portable-aot-and-backends.html), [Paper 20](20-location-transparent-actors.html) and [Paper 46](46-polyglot-proxy-actors.html).

## Research acceptance boundary

These are proposed design and evaluation requirements, not executed results. A report must identify workload, target, toolchain, source revision, expected outcomes and actual execution receipts. A result on one backend does not establish parity.

## What would establish the claim?

Run real browser guests against the published compiler contract; measure startup, memory and message costs.

**Evidence boundary:** No new tests, benchmarks or formal proofs are reported here. Backend support and production readiness require separate exact-revision receipts.

Related foundation: [Paper 04](04-actor-runtime-and-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).
