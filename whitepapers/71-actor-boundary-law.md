---
layout: whitepaper
title: "The Actor Boundary Law: Isolation as the Build System"
permalink: /whitepapers/71-actor-boundary-law.html
description: "A design thesis for AttoLang: actor isolation as the single unit of ownership, compilation, compositional verification and live upgrade."
---

# The Actor Boundary Law: Isolation as the Build System

**Technical Papers · Paper 71 · Version 0.1 · 28 December 2026**  
**Status:** Research and design thesis. The law, artifact identities, proof-composition rules and upgrade transaction are proposals. No compiler, proof cache, benchmark or hot-upgrade result described here is implemented or qualified as a whole.

## Abstract

AttoLang's public case is usually presented as a list: actors, ownership, explicit effects, ahead-of-time compilation, verification, multiple backends and hot upgrade. Each item is defensible, but a list describes a category rather than a law that explains why the language must exist.

This paper proposes one organizing principle:

> **No mutable reference crosses an actor boundary. Therefore the actor is the unit of ownership, compilation, verification and live upgrade.**

The stronger product statement is *isolation is the build system*: changing one actor should recompile, re-verify and deploy one actor. That claim is generative. It constrains the memory model, gives the compiler a dependency graph, defines what an interface fingerprint must contain, determines how proofs compose and makes deployment the last stage of the same build rather than a separate operational ritual.

This paper develops that thesis, defines the artifact identities and invalidation rules needed to make it precise, separates the properties that compose from those that do not, and records the failure cases that would limit it. It closes with a falsifiable evaluation plan. No benchmark is reported here; the purpose is to state a thesis that can be tested and, if necessary, refuted.

## 1. The missing organizing law

Atto has a coherent set of design ambitions, but they currently compete for attention. Actor heaps, ownership, effects, durable state and hot upgrade are developed in separate proposals. Incremental compilation is treated as a build-cache problem, with files and namespaces as its smallest proposed units. Verification is discussed as contracts, models or solver inputs. Deployment is discussed as a runtime lifecycle.

That is an additive architecture. It produces a feature matrix, not a reason for the pieces to belong together.

This paper argues that Atto already has a principle capable of organizing the stack. The memory model says that mutable state belongs to one actor and cannot be aliased across its boundary. If that rule is enforced consistently, the same boundary can serve four roles:

| Guarantee | Conventional unit | What the actor boundary changes |
|---|---|---|
| Ownership and memory safety | Module, crate, heap or whole program with a global borrow/type system | An actor owns one heap; alias and drop checking stop at the actor boundary instead of spanning the program |
| Compilation | File, crate or project, often with whole-program monomorphization and link-time analysis | The actor implementation, or a protocol strongly connected component, is a separately compiled unit with a stable interface |
| Verification | Whole-program analysis, or per-module proofs that are not composed | Each actor carries a contract and a certificate; proof reuse is keyed to the same identity that drives compilation |
| Deployment | Process, container or package; a code change usually means rebuilding or restarting the unit | One content-addressed actor image is the artifact that is staged, canaried, migrated and retired |

In conventional stacks these are four boundaries with four different units, version numbers and lifecycles. Under the law they are one boundary with one artifact identity. That is the strongest version of Atto's thesis, and it is not merely a claim about memory safety.

The public formulation can be shorter:

> **Isolation is the build system.**  
> *One actor. One boundary. Compile it, prove it, deploy it.*

### Why this requires a language, not a library

An actor library can provide message passing, mailboxes and supervision. It cannot make the compiler partition the borrow graph along actor boundaries, because ordinary references still cross the library's abstractions. It cannot derive a complete dependency graph from untyped send and receive calls. It cannot attach a stable proof identity to a runtime object after the fact.

A language can do all three if `ActorRef` and typed protocols are the only way one actor names or calls another. That is the defensible reason for Atto to be a language rather than a framework: **the memory model is the build graph, and the build graph is the deployment graph.**

### Scope of the term "actor"

The units in this paper need to be stated precisely:

- **Actor implementation or actor type:** the compiled code shared by all live instances of that actor. It is the unit of compilation, proof and code deployment. All instances of the same actor type usually share one actor image.
- **Actor incarnation:** one running instance with its own heap, mailbox, identity and generation. An upgrade preserves its logical identity and mailbox; a restart creates a new incarnation. Incarnations do not each get a separate build.
- **Package:** a distribution and versioning unit. A package may contain many actor types and helpers. Packages can be built incrementally, but a package is not an isolation or upgrade boundary.
- **Namespace:** a name-resolution scope. It is not a memory boundary and should not be treated as the natural build unit for actor-scoped compilation.

The law says the actor boundary — not the file, namespace, package, process or object — is the primary boundary for ownership, compilation, verification and upgrade. Packages and namespaces remain useful, but they are administrative layers above or beside that boundary.

<figure class="wp-figure">
  <img src="/whitepapers/assets/71-actor-boundary-law.svg" alt="Four separate cards labelled memory, compile, verify and deploy show different conventional units. An arrow labelled isolation law applied at the actor boundary leads to one actor boundary card for actor A that unifies an actor-owned heap, actor or protocol SCC compilation, a per-actor contract and cached certificate, and one content-addressed image with a generation upgrade transaction." width="1200" height="600" loading="lazy" decoding="async">
  <figcaption>Figure 1. The law collapses four boundaries with different units into one actor boundary with one content identity and one lifecycle. The diagram is a design model, not evidence that one compiler or runtime implements it today. <a href="/whitepapers/assets/71-actor-boundary-law.svg">Open full-size diagram (SVG)</a></figcaption>
</figure>

## 2. What must be true at the boundary

The slogan "actors own heaps" is necessary but not sufficient. If anything can leak a mutable reference across the boundary, the compilation and verification consequences fail. The following conditions are part of the proposed law.

### 2.1 A strict heap boundary

Atto's chapter 27 already describes the runtime side: every actor incarnation owns a heap, addresses inside it are actor-relative rather than host pointers, and another actor or foreign thread cannot touch that heap. The compiler consequence is stronger: the borrow and drop graph for actor-local state is local to the actor, and no pointer or borrowed reference into that state may escape.

A send therefore cannot carry:

- a borrowed reference or raw pointer into the sender's heap;
- a closure that captures mutable actor-local state;
- a reference to a mutable static or shared heap object;
- a host or garbage-collected reference whose lifetime the actor cannot control.

Types that may cross the boundary are owned values moved to the receiver, explicitly frozen immutable values with a documented lifetime, and typed capability handles such as actor references or session endpoints. Frozen zero-copy data is useful, but it is an explicit shared region with versioning and lifecycle rules, not an implicit exception to isolation.

Foreign functions need the same discipline. An FFI boundary either transfers owned data, shares explicitly frozen memory under a declared lifetime contract, or pins the dependency to a process boundary. Calling a C function with a pointer into an actor heap and storing that pointer elsewhere breaks the law, so it must be rejected or quarantined in a pinned profile.

### 2.2 Typed protocols are the edges of the graph

The compiler cannot build an actor dependency graph from string-addressed sends, opaque callbacks or reflection. Cross-actor communication must be typed. At minimum, a send has a known message type and receiver capability; stronger profiles add declared request/reply/event protocols and session states.

This does not forbid dynamic actor creation. Spawning an actor can return a typed capability or `ActorRef<P>` for a declared protocol. It forbids the case where a handler accepts an arbitrary untyped registry key and discovers its collaborator only at runtime, unless that profile accepts conservative whole-program invalidation.

Typed protocols supply two things at once: type safety for the programmer and declared edges for the compiler. A public protocol or payload change is a real interface change; a private handler optimization is not.

### 2.3 Owned state stays inside the actor

Memory isolation does not imply that the actor's entire behavior is private. A public capability, exported message schema, state migration contract, effect ceiling and required proof are all part of what counterparts and the deployment system may depend on.

An actor can keep its state layout private while exposing a state schema version for migration. In that case a layout-only change need not invalidate callers, but it may still require a new migration check and a new implementation proof. Identity separation, described in Section 4, keeps these cases from collapsing into one coarse hash.

### 2.4 Heap isolation is not a sandbox

The law is a language-level memory and build property. It does not turn an actor into an OS process, a security sandbox or a distributed transaction. FFI, unsafe regions, shared frozen memory, the scheduler, the loader and the host runtime remain trusted boundaries. A tenant or security claim requires its own labels, capabilities and threat model; it is not conferred by heap isolation alone.

## 3. From actor graph to compilation unit

### 3.1 Three different graphs

A useful compiler model distinguishes at least three graphs:

1. **Name and declaration graph:** packages, imports, namespaces and declarations. This drives resolution and source ownership.
2. **Memory and ownership graph:** who owns, borrows, moves or freezes each value. Under the law, each mutable segment is confined to one actor.
3. **Actor protocol graph:** which actor types communicate, with what schemas, effects, capabilities and contracts. This is the primary dependency graph for actor-scoped compilation and upgrade.

Conventional incremental compilers tend to derive their invalidation graph from graph 1. That is why Atto's existing incremental compilation proposal stops at files and namespaces: it is a correct and careful proposal for a conventional build system, but it has not yet lifted the actor protocol graph into the primary role.

### 3.2 The compilation unit is an actor or a protocol SCC

For each actor implementation, the compiler can compile:

- the actor's own code and actor-private helpers;
- its protocol adapters, state layout and migrations;
- its local contract checks and proof certificate;
- target-specific code and image metadata.

Shared and process-pinned dependencies are separate. A native helper library, runtime subsystem or ordinary shared binding is not silently copied into an actor image; it is either resolved to an already admitted binding with a compatible contract or forces a larger process release.

When actor A calls B and B calls A, the protocol graph contains a cycle. Cycles are normal in real systems and should not be rejected merely because a build graph is easier as a DAG. Strongly connected components (SCCs) give the correct atomic closure for contract checking and protocol-level verification. A private implementation change inside one actor of the SCC may still compile and re-prove only that actor if the interface and cross-actor assumptions are unchanged. A protocol change generally requires checking the whole affected component and its interface neighbors.

This distinction matters for honesty. "One actor" is the common case for a private implementation change. It is not the universal unit for every edit.

<figure class="wp-figure">
  <img src="/whitepapers/assets/71-invalidation-boundaries.svg" alt="Left panel: a private implementation edit in actor A highlights only A while actors B, C and D remain unchanged, labelled one actor rebuilt, one proof checked and one image deployed. Right panel: an interface or schema change in A highlights A and protocol neighbours B and C, with a cycle A to B to A grouped as one protocol SCC; D is unaffected. A bottom note says packages distribute, namespaces name, actors isolate." width="1200" height="600" loading="lazy" decoding="async">
  <figcaption>Figure 2. Invalidation follows interface identity, not source proximity. A private edit cuts off at the changed actor; a protocol or schema change reaches its protocol neighbors and, where protocols cycle, the affected SCC. The counts are explanatory, not measured results. <a href="/whitepapers/assets/71-invalidation-boundaries.svg">Open full-size diagram (SVG)</a></figcaption>
</figure>

### 3.3 Early cutoff and dependency witnesses

The central build optimization is **early cutoff**: once an actor's public interface is known to be unchanged, downstream actors do not need to be re-typechecked, re-proved or recompiled because of a private edit.

That requires separate fingerprints and explicit dependency witnesses:

- High-level semantic facts (type, protocol, effect, capability, ownership summary, contract) are recorded as an **interface fingerprint**.
- Implementation details, private helpers and target code are recorded as an **implementation fingerprint**.
- If the implementation uses a body from another actor through inlining, specialization, macro expansion or compile-time evaluation, that use is an **embedding dependency** and must be declared. A private body that is not part of the interface cannot be assumed stable by a consumer.
- Negative lookups matter: adding a declaration or actor type can change overload resolution, name resolution or reachable sets even though no existing file changed. A dependency witness must include the resolution snapshot, package lock and relevant negative facts.
- Cache checks must be fail-closed. A digest match is evidence of content identity, not proof that a cache entry came from an authorized compiler. Persistent and remote caches need authenticated provenance, bounded reads, atomic publication and validation before use, as the existing compilation-unit proposal already argues.

The required correctness criterion is clean-versus-incremental equivalence: for the same source snapshot, target, flags, toolchain and policy, an incremental build must produce the same diagnostics, semantic acceptance, interface and observable guest behavior as a clean build. Performance is secondary to that equivalence.

### 3.4 Generics without cross-actor monomorphization

Monomorphization can silently destroy actor granularity. If a downstream actor instantiates a generic body owned by an upstream actor, the upstream body's private implementation affects the downstream code. Changing any upstream private detail then invalidates downstream compiled artifacts.

The default rule should therefore be:

- Actor-boundary generics use separate compilation: dictionaries, type-erased representations or a uniform ABI, with specialization retained inside one actor image where it cannot affect other actors.
- If a consumer requires an embedded specialization or inlined body, the compiler records that body identity as an embedding dependency. Changing it invalidates the consumer; this is honest rather than magical.
- Whole-program optimization, profile-guided optimization or cross-actor link-time inlining can remain available as an explicit larger compilation unit. Choosing it trades early cutoff for whole-program optimization and should be reported as such.

This is a design choice with performance costs. It should be measured, not hidden. A fast actor-granular build that creates unexpectedly slow actor boundaries is not a win.

### 3.5 Linking is not recompilation

Actor images need not be dynamically loaded. Two dimensions must stay separate:

- **Compilation and verification granularity:** always per actor or protocol SCC under the law.
- **Linkage and loading:** static, dynamic or hybrid, depending on target.

On a static or embedded target, building may still cache a compiled actor image and relink it into a new executable without recompiling unrelated actors. Live replacement may be unavailable; a prelinked slot or process replacement is the honest deployment option. On a qualified native or managed target, a position-independent actor image or approved module mechanism may allow staging beside the current version. A capability to compile one actor at a time does not by itself guarantee that every backend can load one actor at a time.

## 4. One logical identity, four content identities

A content-addressed artifact is only useful if it separates the things that must change independently. The following model is proposed; exact serialization and hash encoding remain a specification task.

| Identity | What it covers | When it changes | What can still be reused |
|---|---|---|---|
| **Logical actor ID and incarnation** | Actor type, stable logical identity, activation generation | Incarnation changes on restart; ID stays stable across upgrade | Runtime routing and durable state survive a compatible same-incarnation upgrade |
| **Interface fingerprint** | Exported messages and payload schemas, protocol states, exposed state schema and migration contract, effects, capability ceiling, public contracts and proof obligations | Any public protocol, schema, effect, capability or contract change | Private code, local proofs and unrelated actors survive |
| **ABI fingerprint** | Target, data layout, calling convention, runtime ABI, image format and target profile | Target, compiler ABI or layout policy changes | Interfaces may be identical while images become incompatible; deployment must reject the mismatch |
| **Implementation fingerprint** | Actor body, private helpers, compiler/toolchain identity, optimization options, embedding and macro witnesses | Any private code or toolchain change that can alter the image | Interface identity, but not the actor's own proof, may survive |
| **Proof identity** | Canonical obligations, assumptions, checker identity, trusted-base version, certificate digests and bound implementation/interface identities | An obligation, assumption, checker, trusted base or relevant code changes | Proofs whose assumptions and bound identities are unchanged |
| **Actor image ID** | Content digest of the signed manifest closure: the identities above, actor-private dependencies, migration entries, compatible prior images and provenance | Any change to the manifest or its closure | Nothing inside the closure can be silently substituted; loaders verify exact bytes |

The runtime's generation, deployment epoch and routing epoch are not content identities. They are authority and ordering state whose monotonicity must be enforced independently; otherwise a stale deployment could resurrect old code while claiming a valid digest.

Separating these identities produces early cutoff:

- A comment or private handler edit changes the implementation and the actor's proof. The interface fingerprint is unchanged, so protocol neighbors keep their type checks and composed proof assumptions.
- A message schema or protocol change changes the interface, propagates to protocol neighbors and likely requires a migration or compatibility plan.
- A compiler or ABI upgrade changes implementation and ABI identities broadly; it cannot reuse old native code merely because source text is unchanged.
- A new actor type, overload or declaration can change resolution even when no existing actor body changed, so the resolver snapshot and negative facts belong in the dependency evidence.

A digest authenticates bytes only when paired with a trusted signature, ledger or loader receipt. A self-described manifest in an untrusted cache is not authorization to execute code or reuse a proof. Generated semantic interfaces should come from compiler-resolved facts, not editable headers or a textual scan.

## 5. Proofs that survive an edit

The verification story fails if the compiler can rebuild one actor quickly but must re-verify the whole system to trust it. The law therefore has to reach the proof system.

### 5.1 Local proof, composed guarantee

Each actor implementation is checked against its contract:

- its local ownership, initialization, drop and state invariants;
- its message and protocol obligations at each boundary;
- its effect and capability ceiling;
- its functional or temporal contract, if one is declared;
- its state migration and schema obligations where applicable.

The certificate is valid only relative to stated assumptions about neighbors: messages are well-formed, capabilities are granted according to the declared ceiling, another actor cannot mutate this heap, and the runtime preserves the specified scheduling and isolation invariants.

Composition then has a standard assume-guarantee shape:

1. Each actor's proof establishes its guarantees from its assumptions.
2. Every protocol edge checks that the sender's guaranteed message shape matches the receiver's assumption and vice versa.
3. The system's trusted base provides the runtime, loader, scheduler and allocator assumptions not discharged by actor proofs.
4. A global property is added only when a separate global argument proves it; it is not inferred merely from a pile of local certificates.

A private edit requires a new proof that the changed actor meets the same contract. If the contract and interface are unchanged, neighbors whose proofs assumed that contract should not need re-proving — but deployment must still wait for the fresh local certificate. If the contract changes, its identity changes and every proof that relied on it is invalidated.

### 5.2 What a proof cache keys on

A proof cache entry should be keyed by at least:

- the canonical obligation or contract identity;
- the interface, implementation and ABI identities to which the certificate is bound;
- the checker identity, semantics version and trusted-base manifest;
- the assumption set, including neighbor interface identities;
- any translation-validation or backend-correctness receipt used to connect source semantics to generated code.

A checker must validate the actual certificate or derivation against the actual candidate code. It must not trust an editable "passed" field. Cache hits are clues; the published build needs an independently checkable receipt tying the proof to the exact image. Changing the checker, model or target invalidates reuse even if the source digest is unchanged.

### 5.3 What composes and what does not

| Property | Composes at the actor boundary? | Caveat |
|---|---|---|
| Local memory and ownership safety | Yes, given a strict sendable boundary | Shared frozen regions, FFI and unsafe code need their own contracts |
| Message schema and protocol conformance | Yes, per typed edge; SCC for cycles | Untyped sends or reflection break the edge model |
| Actor contract refinement | Yes, in an assume-guarantee system | Requires a trusted composition rule and explicit assumptions |
| Capability confinement | Yes, if capabilities are typed and ceiling checks are local | Tenant and OS isolation are separate security properties |
| Deadlock freedom | Not in general | Needs restricted topology, fairness and queue assumptions; see Paper 70 |
| Termination and latency bounds | Not in general | Local bounds do not imply global scheduler bounds |
| Information-flow noninterference | Not from heap isolation alone | Requires labels, declassification policy and a separate proof |
| Whole-program binary correctness | Only by composition plus target validation | Checker, compiler, runtime, OS and hardware remain trusted |

This boundary is what separates a credible proof claim from a proof aesthetic. A small trusted checker, a published trusted-base manifest, explicit assumptions and reproducible artifacts are more valuable than a large pile of unconnected obligations. Recent verification-first projects such as Pia and Rattle make a similar point in different ways: a proof claim is only as strong as the threat model and artifact discipline around it.

## 6. Deployment is the last stage of the build

If the actor image is the compilation artifact, it can also be the proof bundle and the deployment artifact. The build system already knows which actor changed, which protocol neighbors are affected and which proof assumptions remain valid; a deployment planner can consume the same graph instead of reconstructing intent from a Git diff.

Atto's existing design drafts point in this direction. Chapter 27 restricts live hot upgrade to actor implementations and gives actors one heap per incarnation. The actor deployment API describes an actor implementation as an independently deployable, content-addressed unit with a manifest, canary, migration and rollback rules. Package-linkage profiles keep actor-private helpers in the actor image and shared bindings pinned. What is missing is the joint identity and compiler pipeline that make those documents one mechanism.

Three deployment cases should be distinguished.

| Change | Build and proof scope | Deployment behavior |
|---|---|---|
| Private implementation change under an unchanged compatible contract | One actor rebuilt and re-proved; no protocol neighbor re-typechecked | Stage one actor image, verify it, canary by actor identity where stateful, drain old turns, publish a new generation, retire the old image after quiescence |
| Message schema, protocol, state schema or effect change | Affected actor plus protocol neighbors and affected SCCs; migration and compatibility obligations rechecked | Expand/contract bridge or coordinated quiescent cutover; old and new versions may coexist; multiple images or an explicit availability window; cannot be sold as "one actor only" |
| Shared binding, FFI, non-actor dependency, runtime ABI or compiler change | Broad requalification of consumers or the process | Process release or explicitly qualified prelinked slot; not an independent actor hot upgrade |

In the first case, the testable claim is:

> One actor was rebuilt, one actor proof was rechecked, one actor image was deployed, no process restarted, and no compatible message was dropped or duplicated under the stated admission and drain contract.

Every qualifier matters. "No messages dropped" is not a theorem about arbitrary distributed systems. It depends on bounded queues, a defined quiescence point, compatible message schemas, explicit handling of incompatible messages, generation fencing and a runtime that keeps old frames alive until they finish. An incompatible or unclassifiable change must fail explicitly or require a process release, not silently discard work.

Rollback is also not a time machine. Returning to an old image after state was migrated and external effects occurred is a new upgrade that needs a compatible reverse migration and a fresh generation. A content-addressed image makes rollback auditable; it does not make every rollback semantically safe.

## 7. Limits and failure modes

The law is a design discipline, not a universal performance claim. The following cases constrain it.

- **Cold builds do not become magically fast.** Compiling a large program for the first time still requires full parsing, resolution, type checking, code generation and linking. The distinctive claim is about time to rebuild, re-prove and deploy one changed actor in a large system.
- **A giant actor defeats granularity.** If most of the program sits in one actor, only that actor can be rebuilt. Splitting actors changes communication and performance, so architecture matters. The law gives a reason to decompose; it does not decompose the program automatically.
- **Protocol changes have a real blast radius.** A widely used message schema, effect ceiling or core protocol may touch many actors and SCCs. Reporting that closure honestly is better than pretending every edit is local.
- **Frozen shared data is an explicit shared region.** Zero-copy immutable data across actors can be valuable, but its lifetime, version, accounting and invalidation must be specified. A mutable buffer shared "only for reading" is a bug waiting for an upgrade.
- **FFI and host references cannot be checked by the actor model.** Native libraries, JVM/CLR references, GC-managed objects and OS handles must be copied, moved, pinned or excluded by profile. Unsafe native code is not isolated by being called from an actor.
- **Dynamic registries can hide edges.** Service discovery, reflection, untyped message dispatch and runtime plugin loading defeat ahead-of-time dependency graphs. A profile may reject them, require typed capability descriptors, or conservatively invalidate a much larger set.
- **Cross-actor optimization trades away early cutoff.** Inlining across actor boundaries, whole-program monomorphization, LTO and PGO can produce better code, but then the optimized unit is larger and changes propagate further. The choice must be visible.
- **Proofs are relative.** A specification can be wrong, a solver or checker can be unsound, and the runtime, scheduler, allocator, loader, operating system and hardware remain trusted. A proof certificate is a reviewable artifact with assumptions, not a substitute for a threat model.
- **Distributed deployment is not atomic by default.** Network partitions, duplicate delivery, lost acknowledgements and cross-host routing add failure modes that local actor images do not solve. Exactly-once external effects still require idempotence or transactional coordination beyond a type signature.
- **Some targets cannot hot-load.** Static binaries, embedded images, sealed profiles and hard-real-time systems may reject dynamic images. They can still use actor-scoped compilation and verification, with prelinked slots or process releases for deployment.

None of these objections refutes the law. They define the conditions under which its claims are true, which is what a technical thesis needs to do.

## 8. Prior art and the specific claim

The ingredients are not new. The proposed contribution is the combination and the elevation of the actor boundary into one build, proof and deployment identity.

| System or project | Primary unit or idea | What it contributes | What the actor boundary law adds |
|---|---|---|---|
| Erlang/OTP and BEAM | Process-isolated heap, lightweight process, module code loading, supervision | Decades of evidence that per-process isolation and hot code replacement work in production | The unit of hot loading remains a module, not an actor type; static ownership, typed protocols and compositional proof obligations are absent |
| Pony | Actor heaps, reference capabilities, causal messaging | Shows that actor-safe aliasing can be checked statically without shared mutable state | The boundary is treated as the identity for compilation, proof reuse and deployment as well as safety |
| Rust | Ownership and borrowing, query-based incremental compilation, monomorphization and whole-program linking | Demonstrates strong static ownership and serious incremental compiler infrastructure | The borrow graph and dependency unit are still crate/program-wide, not an isolated actor heap; actor libraries do not create the compilation boundary |
| Unison | Content-addressed definitions and dependency-by-hash code management | Closest prior art for identity-driven incremental compilation and dependency addressing | Extends content identity to a heap-isolated actor image, protocol closure, proof bundle and upgrade lifecycle |
| Par | Linear sessions, duality and protocol-typed communication | Supplies a rigorous way to describe legal conversations and protocol edges | Provides the communication contract discipline, not an actor memory model, build system or deployment unit |
| Proof-carrying build research (for example Pia and Rattle) | A built or verified artifact with explicit certificates and a threat model | Demonstrates the credibility of publishing what a proof actually guarantees | Makes proofs incremental and compositional per actor and binds them to the same image that is deployed |

There is an older systems argument behind this table. Erlang showed that isolated heaps and message passing make robust long-lived services practical. Rust showed that ownership and borrowing can make memory safety a compile-time property. Unison showed that content addressing can make build identity semantic rather than timestamp-based. Par showed that communication protocols can be first-class types. The actor boundary law says that in an actor-native language these should not be four separate subsystems: they should be four views of one boundary.

As far as this thesis identifies, no mainstream actor language currently makes the actor boundary simultaneously the compiler's isolation unit, its incremental invalidation unit, its proof-composition unit and its deployment unit. That is a design claim about the combination, not a priority claim about every ingredient.

## 9. A falsifiable evaluation plan

A thesis of this kind should be easy to refute. The following experiment would test it without requiring a whole new compiler ecosystem first.

**Scenario.** Build a system with 1,000–10,000 actor types (or a smaller but representative system if the tooling cannot yet scale), typed protocols, several protocol cycles, durable state and one supported deployment target. Record the source and package snapshot, compiler and toolchain identities, target ABI, queue policy and test scripts.

**Edit classes.** Measure separately:

1. A private handler or helper edit inside one actor, with no interface or schema change.
2. A message payload or protocol change affecting a bounded neighborhood.
3. A state schema migration.
4. A change to a shared frozen library or FFI binding.
5. A compiler, target or runtime ABI change.
6. A newly added declaration that changes name or overload resolution.

**Measurements.** For each class report cold build, no-change build, incremental build, actors actually recompiled, queries invalidated, dependents re-typechecked, proofs rechecked and reused, link time, deploy time, peak memory and cache size. For deployment report process ID, incarnation continuity, routing/canary behavior, messages dropped or duplicated, and failure injection at each handover step.

| Claim to test | Evidence that would support it | Evidence that would refute it |
|---|---|---|
| A private edit recompiles only the changed actor | Compiler counters and artifact diffs show 1 actor image rebuilt; no neighbor code generation | Any unaffected actor is recompiled or re-proved without a declared embedding or interface dependency |
| Interface cutoff stops downstream work | Zero neighbor type checks for unchanged interface; affected neighbors listed exactly for changed interfaces | Neighbor rechecks occur for a private edit, or a changed protocol leaves a stale neighbor |
| Proof reuse is sound | Proof receipts show reuse only under unchanged contract, assumptions, checker and implementation binding | A stale proof is accepted after changing code, contract, checker or assumption |
| Incremental equals clean | Differential fixtures match diagnostics, guest behavior and rejection cases | Any observable mismatch or a mutation that removes an edge is not detected |
| One actor can deploy live | Canary, drain and rollback tests show one image changed with zero compatible messages lost | Unrelated actor or process restarts, or compatible messages are dropped |
| The cost is honestly reported | Cold builds, binary size and actor-boundary overhead are published alongside incremental gains | Only best-case warm-cache numbers are reported |

Correctness tests should include deliberate mutations: delete the dependency edge for an embedding witness, omit a protocol neighbor, reuse a proof after changing a checker or trusted base, misclassify a shared native helper as actor-private, and remove a fence during migration. A green happy-path benchmark is not enough; the failure cases must fail closed.

The acceptance threshold is not "faster than Rust" or "faster than BEAM." It is a reproducible demonstration that, for a large system, a private edit affects one actor image and that the compiler, prover and deployer agree on exactly which image, proof and generation changed.

## 10. What Atto should do next

The pieces already exist in Atto's public drafts; they need to be elevated, named and joined.

1. **Make the law the organizing thesis.** Put the actor boundary law at the front of the architecture and specification material. Explain that it derives the memory rules, compilation model, proof composition and deployment lifecycle, and state its non-goals explicitly.
2. **Give the incremental compiler an actor unit.** The current compilation-unit proposal treats a file or explicit namespace as the minimum optimizable unit. Add the actor implementation and protocol SCC as first-class units, with separate interface, implementation and proof fingerprints. The proposal's clean-equivalence, cache-trust and invalidation rules can then apply to that unit.
3. **Unify the actor image across compilation, proof and deployment.** Extend the generated semantic-interface work to include actor protocol, state schema, effect, capability and proof identities. Make the manifest described by the deployment API the same manifest a build and a proof cache produce. Chapter 27 and the linkage profiles already restrict hot upgrade to actor implementations; the compiler should emit the artifact those rules assume.
4. **Build one vertical slice before broadening.** Choose one backend that can load a new actor image without a process restart, implement the actor interface fingerprint and early cutoff, emit build and proof receipts, and add a build-planner report that lists recompiled units, rechecked dependents, reused proofs and deployable images.
5. **Replace the demo.** Make the flagship demonstration a large actor system in which a private edit causes one actor image to be rebuilt, re-proved and deployed, with no compatible message dropped, followed by an interface change that shows the honest affected neighborhood and compatibility plan. Publish the threat model and negative results.
6. **Keep the claims scoped.** Do not claim that actors make cold builds fast, that any edit affects one actor, that heap isolation is a security sandbox, or that a proof certificate is true without its trusted base and assumptions.

Today the public status is candid: the Rust incremental compiler draft is a whole-build in-memory cache, the compilation-unit proposal stops at files and namespaces, actor images are described in architecture drafts rather than emitted by a compiler, and proof composition and per-actor proof caching are not implemented. That is a gap, but it is a well-defined one. The missing work is not another collection of proposals; it is one coherent artifact identity and one reproducible demonstration.

## 11. Conclusion

Atto does not need a longer feature list. It needs a law that tells the compiler, the verifier and the deployer what an actor is.

The actor boundary is already the right memory-safety boundary. If Atto makes it also the boundary of compilation, proof composition and live upgrade, then isolation stops being only a safety argument and becomes the architecture of the language. A private edit rebuilds one actor; an interface change reports its protocol closure; a proof is reused only when its contract and checker identity survive; a deployment changes the same image the compiler and prover produced.

That is a vision with a measurable consequence: **one actor, one boundary, one artifact, one lifecycle.** The work ahead is to make that sentence true on one backend, with receipts, and then let every other backend qualify against it.

## Related Atto papers and design sources

- [Paper 08 — Durable Actors, Supervision, and Hot Upgrades](08-durable-actors-and-hot-upgrades.html)
- [Paper 48 — Incremental Compilation and Intelligent Build Systems](48-incremental-compilation.html)
- [Paper 69 — Rapid Deployment Through Hot-Swappable Actors](69-rapid-actor-deployment.html)
- [Paper 70 — What AttoLang Can Learn from Par: Linear Sessions and Protocol-Typed Actors](70-par-inspired-actor-protocols.html)
- Atto specification, [Chapter 27 — Actor heaps, stacks and hot upgrade](https://github.com/atto-lang/atto-spec/blob/main/spec/27-actor-heaps-stacks-and-hot-upgrade.md)
- Atto specification, [First-class actor hot upgrades and deployment API v1](https://github.com/atto-lang/atto-spec/blob/main/architecture/actor-deployment-api-v1.md)
- Atto specification, [Compilation unit boundaries and incremental build equivalence v1](https://github.com/atto-lang/atto-spec/blob/main/proposals/incremental-compilation-unit-boundaries-v1.md)
- Atto specification, [Generated semantic interfaces v1](https://github.com/atto-lang/atto-spec/blob/main/proposals/generated-semantic-interfaces-v1.md)
- Atto specification, [Package linkage profiles v1](https://github.com/atto-lang/atto-spec/blob/main/language/package-linkage-profiles-v1.md)
- Atto Rust compiler draft, [Incremental compilation v1](https://github.com/atto-lang/atto-source.rs/blob/main/docs/incremental-compilation-v1.md)

## References

1. Joe Armstrong, *Making reliable distributed systems in the presence of software errors*, PhD thesis, KTH Royal Institute of Technology, 2003. [PDF](https://erlang.org/download/armstrong_thesis_2003.pdf).
2. Erlang/OTP documentation, [Code Loading](https://www.erlang.org/doc/system/code_loading.html), [Release Handling](https://www.erlang.org/doc/system/release_handling.html) and [Erlang Runtime System: Garbage Collection](https://www.erlang.org/doc/apps/erts/GarbageCollection.html).
3. Sylvan Clebsch, Sophia Drossopoulou, Sebastian Blessing and Andy McNeil, "Deny capabilities for safe, fast actors", *Proceedings of the 5th International Workshop on Programming Based on Actors, Agents, and Decentralized Control* (AGERE 2015). [DOI](https://doi.org/10.1145/2824815.2824816).
4. Pony documentation, [Runtime FAQ](https://www.ponylang.io/faq/runtime/) and [Reference Capabilities](https://tutorial.ponylang.io/reference-capabilities/).
5. Rust compiler development guide, [Incremental Compilation](https://rustc-dev-guide.rust-lang.org/queries/incremental-compilation.html), [Incremental compilation in detail](https://rustc-dev-guide.rust-lang.org/queries/incremental-compilation-in-detail.html) and [Monomorphization](https://rustc-dev-guide.rust-lang.org/backend/monomorph.html).
6. Unison, [The Big Idea](https://www.unison-lang.org/docs/the-big-idea/).
7. Par language, [project home](https://www.par.run/) and [book introduction](https://par.run/book/introduction).

## Evidence and limitations

This article is an original Atto design thesis informed by the cited work. It is not an implementation report. No compiler support, proof-cache result, benchmark, backend parity, security certification or live deployment is claimed. The references to Pia and Rattle describe their public emphasis on proof-carrying artifacts and threat models at a high level; they are comparator context, not technical dependencies of the proposed mechanism.
