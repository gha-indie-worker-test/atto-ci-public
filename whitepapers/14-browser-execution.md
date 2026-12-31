---
layout: whitepaper
title: "AttoLang in the Browser"
permalink: /whitepapers/14-browser-execution.html
description: "The browser is a useful constrained target, not a proof of the entire language. WebAssembly and Web Workers offer distinct execution and communication boundaries."
---

# AttoLang in the Browser

**Technical Papers · Paper 14 · Version 0.5 · 12 December 2026**  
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

## Browser platform facts this design depends on

- **WebAssembly 3.0** (announced September 2025) standardised several features: 64-bit memories (memory64), multiple memories, garbage-collected structs and arrays (WasmGC), typed function references, tail calls and exception handling (`exnref`). Wasm32 linear memory is limited to 4 GiB. Kotlin/Wasm and Dart already compile to WasmGC. Atto's linear-memory actor heaps need none of these features, but suspension and exceptions could use them.
- **Suspension.** Plain Wasm cannot pause a call stack. *JavaScript Promise Integration* (JSPI) lets a Wasm export suspend on a JavaScript promise and resume later. It shipped in Chrome 137 (May 2025), and Mozilla announced the intent to ship it in Firefox. Without JSPI, or a compiler transformation such as Binaryen's Asyncify, resumable guest suspension is not available.
- **Workers and transfer.** `postMessage` copies data with the structured-clone algorithm, unless an `ArrayBuffer` is listed as *transferable*. Transferring detaches the sender's buffer (its length becomes 0), which is the platform's own move semantics. `SharedArrayBuffer` requires a cross-origin-isolated page (COOP/COEP headers).
- **Memory growth.** When a non-shared `WebAssembly.Memory` grows, its old `ArrayBuffer` is detached and every typed-array view over it becomes zero-length. For a shared memory the old buffer is not detached, but it keeps its old length. Either way, a host adapter must re-read `memory.buffer` after any call that may grow memory.
- **Isolation.** A Worker is a separate event loop and global scope in the same browser process and the same origin. It is not an OS process, and it is not a security boundary against code from the same origin. Terminating a Worker is the only way to stop a synchronous runaway loop.

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Execution layers | Track compiler identity, guest identity and ABI separately. | A compiler demo may display success without actually running the guest. | Instantiate emitted modules and compare return or stdout with an oracle. |
| Language subset | Document accepted constructs and diagnostics for unsupported forms. | A syntax preview can be mistaken for executable support. | Run explicit positive and negative source fixtures. |
| Worker lifecycle | Define initialization, message protocol, cancellation and termination. | An unresponsive worker can leave a stale job marked running. | Cancel and replace a worker during a bounded test. |
| Memory model | Validate shared views and resource limits; distinguish allocation from reclamation. | A growable memory view may become stale after growth. | Test memory growth, invalid ranges and exhaustion. |
| Actor semantics | Specify message encoding, admission, completion and lifecycle for the supported subset. | A worker-per-actor design does not imply native runtime parity. | Run multiple actors with positive and negative communication fixtures. |
| Capabilities | Expose only the approved capability contract to guests and handle denial explicitly. | A guest may assume a native filesystem or unrestricted socket exists. | Test permitted, denied and unavailable browser services. |
| Isolation boundary | Do not treat a worker as an independent OS sandbox or complete tenant-security boundary. | A host integration can expose excessive authority despite guest memory isolation. | Audit capability interfaces and run denial fixtures. |
| Resource limits | Bound input, output, workers and operation duration as appropriate. | A long-running guest can degrade page responsiveness. | Exercise resource limits and confirm clean cancellation. |
| I/O and async | Model request lifetime, cancellation and terminal error distinctly. | A cancelled operation may still produce a late callback. | Test delayed completion after cancellation. |
| Portability | Keep portable language semantics distinct from target-specific adapters. | An executable browser subset may be advertised as full language support. | Compare shared fixtures while recording unsupported capabilities. |
| Artifact provenance | Record digest, ABI, supported subset and guest test results. | A changed compiler artifact may invalidate earlier execution receipts. | Verify exact artifact identity before reproducing tests. |
| Evidence | Separate compilation, module validation, execution and UI behavior in reports. | Simulated output or a host-only test cannot establish guest semantics. | Use exact-revision Node and real-browser guest receipts where applicable. |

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

Consider an adapter retaining a typed view of Wasm linear memory across an operation that can grow memory. If the memory is not shared, growth detaches the old `ArrayBuffer` and the view becomes zero-length. If it is shared, the old buffer stays attached but keeps its old length, so it no longer covers the whole memory. Reacquire and validate the view under the actual memory contract; never use a stale range as proof of validity. For offset O, length L and current memory size B, establish O ≤ B and L ≤ B − O before access. Also validate encoding, schema and resource budget where appropriate.

## Cancellation and transport qualification

A compile or execute request should carry a unique job identity and generation. If a Worker is terminated and replaced, delayed messages from its prior generation must not overwrite the new job's output. A timeout is an observation, not proof that a host-side external effect did not occur. For APIs with external work, reconcile completion and cancellation independently of guest Worker lifetime.

Propose a test corpus that forces compile rejection, malformed guest imports, invalid buffer ranges, stale job results, oversized payloads, memory exhaustion and Worker replacement. Require exact-output guest oracles on successful programs and no usable artifact for the specified compile-rejection cases. Mutate the artifact digest, omit the generation check or label a syntax-only example executable to test the admission gates.

Measure compiler download, initialization, compile latency, guest startup, execution, peak memory and message transfer separately. Compare actual browser engines and target profiles rather than inferring all-browser support from a Node-only fixture. Keep source-inspected historical receipts distinct from current guest execution and live publication. See [Paper 05](05-portable-aot-and-backends.html), [Paper 20](20-location-transparent-actors.html) and [Paper 46](46-polyglot-proxy-actors.html).

## Evidence status

Run real browser guests against the published compiler contract; measure startup, memory and message costs. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 04](04-actor-runtime-and-concurrency.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

