---
layout: whitepaper
title: "Incremental Compilation and Intelligent Build Systems"
permalink: /whitepapers/48-incremental-compilation.html
description: "Recompiling everything wastes work; reusing stale semantic state is worse."
---

# Incremental Compilation and Intelligent Build Systems

**Technical Papers · Paper 48 · Version 0.5 · 12 December 2026**  
**Status:** Expanded research paper (design and proposed evaluation; no new implementation or benchmark claim).

## The thesis

Recompiling everything wastes work; reusing stale semantic state is worse.

## The AttoLang direction

Fingerprint source, configuration, interfaces and analysis dependencies; invalidate reverse dependents and reanalyze to a fixed point. Keep cache keys versioned and publish updates atomically.

<figure class="wp-figure">
  <img src="/whitepapers/assets/48-incremental-compilation.svg" alt="Dependency-aware compilation and reproducible caching: Source and configuration; Dependency graph / cache; Validated build artifacts. Invalidate semantic changes; Compare clean and incremental results." width="1200" height="420" loading="lazy" decoding="async">
  <figcaption>Conceptual relationship, not evidence of implementation. <a href="/whitepapers/assets/48-incremental-compilation.svg" aria-label="Open full-size SVG diagram for paper 48">Open full-size diagram (SVG)</a></figcaption>
</figure>

## Design extension and worked example

A module changes the default type argument of a public generic declaration. Its callers may require recompilation even though their source files are unchanged. An incremental compiler must detect semantic dependencies rather than relying only on timestamps. The resulting artifacts and diagnostics should match a clean build under the same documented inputs.

## How incremental builds work in practice

- **Content-addressed build systems.** Bazel and Buck2 key every action by the hashes of its inputs and command line, so a result can be reused from a local or remote cache and shared between developers and CI. Buck2 (Meta, open-sourced in 2023, written in Rust) keeps a single incremental dependency graph in memory between builds.
- **Incremental compilers.** rustc's incremental mode records a dependency graph of compiler queries and, after an edit, re-checks only the queries whose inputs changed (the "red-green" algorithm). rust-analyzer uses the Salsa framework for the same purpose. The Go toolchain caches compiled packages by content hash, so an unchanged package is never recompiled.
- **Compiler caches.** ccache and sccache wrap a compiler and reuse object files when the preprocessed input and flags are unchanged. sccache can share a cache across machines.
- **The limit is the unit of compilation.** A change to a widely imported definition still invalidates everything that depends on it. Languages with stable interfaces per module, where dependents see only the interface and not the body, recompile less.

Atto's goal is incremental compilation by namespace and package, with interfaces that let a body change avoid recompiling dependents. The Rust compiler already reuses the front-end work of unchanged units when linking (rs #2326).

## Design requirements

| Area | Requirement | Failure it prevents | How to test |
|---|---|---|---|
| Build graph | Represent source, imports, compiler configuration and relevant generated artifacts. | A missing edge may reuse a stale result. | Modify each input category and inspect affected stages. |
| Content identity | Use content identity and relevant semantic configuration in cache keys. | A changed file with preserved timestamp may evade invalidation. | Change bytes while retaining timestamps in a fixture. |
| Module interfaces | Track exported interface and dependency identity separately from implementation details. | Changing a generic default may leave downstream specialization stale. | Change a public default and compare clean builds. |
| Type checking | Invalidate dependent queries when their inputs change. | A cached type may survive a changed declaration. | Change type constraints and verify refreshed diagnostics. |
| Code generation | Include target features and compiler identity in cache keys. | A binary built for one target may be reused incorrectly on another. | Vary target flags and inspect artifact selection. |
| Compile-time evaluation | Track those dependencies and enforce deterministic input policy. | An ambient environment change can produce inconsistent cached results. | Repeat builds with controlled environment differences. |
| Parallelism | Publish results atomically and use dependency-aware scheduling. | A reader may consume partially written cache data. | Interrupt writers and test concurrent cache reads. |
| Remote caching | Validate artifact identity, configuration and authorization before use. | A stale or incompatible cache entry can contaminate a build. | Attempt to load incorrect target and digest entries in tests. |
| Diagnostics | Invalidate stale errors and retain source mapping. | A fixed error may remain displayed or a new error may be hidden. | Edit invalid code into valid code and reverse the change. |
| Reproducibility | Compare semantic outputs and reproducible bytes where required. | An undocumented timestamp may defeat byte reproducibility. | Run independent clean builds and explain permitted differences. |
| Performance | Measure clean build, no-change build, local edit and interface change separately. | A fast no-change build says little about realistic edits. | Use a representative edit distribution and record memory and cache size. |
| Evidence | Compare clean and incremental diagnostics, artifacts and executed guest behavior. | A cache hit rate does not demonstrate correctness. | Publish input revisions, toolchains and independent result comparisons. |

## A dependency graph of semantic queries

An incremental compiler should cache results of named queries, not merely compiled files. Candidate queries include parse, resolve declaration, infer type, validate effects, compute ownership summary, instantiate generic, evaluate constant, lower typed IR, verify obligation and emit target artifact. Each result records the relevant input identity and the identities of dependencies it actually used. The graph must include negative lookups: adding a declaration can change a formerly unresolved name or alter overload selection even when no previous positive dependency existed.

A conservative cache key binds a query schema/version, compiler identity, source or semantic input digest, relevant language options, dependency identities and target configuration where applicable. Different stages need different dependencies: target CPU flags may not affect parsing, but they affect code emission. A public semantic fingerprint must include any exported fact that can change callers, including generic defaults, contracts, effects, ownership behavior and inline bodies where relevant. Hash equality establishes identity under the chosen encoding and trust assumptions; it does not establish that the dependency set is complete.

| Edit | Expected invalidation boundary |
|---|---|
| Comment or whitespace change | Source maps and formatting; semantics only if affected |
| Private body change | Local analysis/code generation and dependent summaries |
| Public generic default change | Instantiations and callers using the default |
| New competing declaration | Name resolution and overload-dependent queries |
| Retaining callback introduced | Escape summaries and dependent storage optimizations |
| Target or ABI change | Affected lowering, linking and artifact receipts |

An edit that removes an import or declaration must remove obsolete facts, not merely add new results beside them. For dependency cycles, either reject the cycle under the language rules or analyze its strongly connected component using an appropriate fixed-point algorithm. Monotonicity, convergence and termination of such a computation need explicit justification for the chosen query domain.

## Worked example: stable signature, changed semantics

Imagine a library callable that takes a generic parameter with a default type and supplies an effect summary stating that a callback does not escape. A caller omits the type argument and uses a temporary allocation that the compiler places in its frame. The library later changes the default and its callback behavior. Recompiling only the library can leave the caller using a stale specialization and a stack address that no longer satisfies the lifetime contract.

Even if exported names and arity are unchanged, the dependent instantiation, type inference, ownership/escape facts and lowered artifact may need rebuilding. The safe incremental answer matches the clean compilation outcome: either a valid representation, a conservative fallback or the required diagnostic. A proof-cache result from the earlier version is equally stale. See [Paper 29](29-escape-analysis.html) and [Paper 35](35-translation-validation.html).

## Transactional publication and cache trust

Construct a candidate build snapshot against one immutable source revision and configuration. Queries can compute concurrently but should publish a consistent result generation only after validating their dependencies. A newer source snapshot must not consume a partially published older graph as current. A generation compare-and-swap or transactional manifest can provide a publication linearization point; readers pin a snapshot until their operation completes. Crash recovery must distinguish orphaned intermediate blobs from committed manifests and garbage-collect only unreferenced, safely retired objects.

Content-addressed remote caching is useful only with authorization and artifact validation. A matching digest does not authenticate the producer, prove the query correct or authorize disclosure of private inputs. Cache identity should bind target, toolchain, build configuration and dependency closure; trust policy determines acceptable producers and whether independent reproduction is required. Reject mismatched or unsupported metadata, and never export source or derived confidential content merely to obtain a cache hit.

Proof evidence requires additional identity: canonical obligation, semantics version, checker, assumptions and relevant dependency digests. Changing a precondition, effect contract or optimization may invalidate downstream proofs without changing textual signatures. Do not reuse an unsatisfiable result from a different formula. A trusted checker must validate the actual candidate obligation, not an editable pass field in a receipt.

## A differential and mutation-driven validation plan

For each edit sequence, compare incremental compilation with a clean reference build of the identical source and configuration. Compare stable diagnostics, resolved declarations, typed facts, applicable IR equivalence and actual guest outcomes. Require byte equality only for artifacts whose reproducibility contract demands it; explain permitted differences such as nonsemantic debug metadata. Compare failures too, including a successful edit followed by a newly invalid one.

Proposed tests include renamed and removed declarations, generic defaults, negative name lookups, changed environment inputs declared by compile-time evaluation, changed optimization flags, interrupted cache publication, stale generations and concurrent readers. Deliberately delete a dependency edge for a generic default or callback summary, then require the clean-versus-incremental oracle to detect the difference. Mutate snapshot publication to expose partial results and test the reader contract. A cache hit rate is a performance metric, not evidence of correctness.

Measure clean builds, no-change builds, leaf edits, interface edits and broad toolchain changes with the same workload. Report invalidated query count, latency distributions, peak memory, cache size, remote transfer and verification overhead. The [pinned compiler/runtime draft](https://github.com/atto-lang/atto-language-specs.md/blob/17056c6719e852f1cf3be8b868bf536915c7af14/spec/compiler-runtime-contract.md) provides a portable design baseline, not a completed incremental compiler. Each actual backend requires its own exact-revision evidence.

## Evidence status

Compare incremental results with clean builds after edits, deletions, cycles and configuration changes. No tests, benchmarks or proofs are reported in this paper. A result counts only with the exact source revision, target, toolchain and execution record, and a result on one backend does not establish another.

Related: [Paper 02](02-compiler-architecture.html). See the [editorial evidence policy](README.html) and [publication status](STATUS.html).

